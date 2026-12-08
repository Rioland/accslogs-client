/**
 * Apply what VTU.ng says about an order to our bill_payments row.
 *
 * Shared by the pay route, requery, the webhook and the scheduled sweep, so an
 * order reaches the same end state whichever of them sees the news first. The
 * SQL functions are idempotent: completing a completed order or refunding a
 * refunded one is a no-op, so a race between them is harmless.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  VtungError,
  extractElectricity,
  extractEpinPacks,
  extractEpins,
  failureReason,
  getTransaction,
  type VtuTransaction,
} from "@/lib/vtung";

export type BillRow = {
  id: number;
  request_id: string;
  status: string;
  product_type: string;
  provider_order_id: string | null;
  provider_token: string | null;
  provider_units: string | null;
  provider_response?: unknown;
  variation_id?: string | null;
  created_at?: string;
};

export const BILL_ROW_COLUMNS =
  "id, request_id, status, product_type, variation_id, provider_order_id, provider_token, provider_units, provider_response, created_at";

export type SettleOutcome =
  | "completed"
  | "refunded"
  | "processing"
  | "updated"
  | "reconcile"
  | "unchanged";

/** Orders placed through VTU.ng use a UUID request_id (also the Idempotency-Key). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isVtungOrder(requestId: string): boolean {
  return UUID_RE.test(requestId);
}

const OPEN = new Set(["processing", "pending"]);

function charged(tx: VtuTransaction) {
  const amount = tx.amount;
  const net = tx.netAmount;
  const discount = amount != null && net != null && net < amount ? +(amount - net).toFixed(2) : null;
  return { amount_charged: net ?? amount, discount };
}

export async function applyVtuTransaction(
  admin: SupabaseClient,
  row: BillRow,
  tx: VtuTransaction,
): Promise<SettleOutcome> {
  const raw = tx.raw as Record<string, unknown>;

  if (tx.status === "completed") {
    const { token, units } = extractElectricity(tx);
    if (OPEN.has(row.status)) {
      const c = charged(tx);
      const { error } = await admin.rpc("bill_payment_complete", {
        p_request_id: row.request_id,
        p_provider_order_id: tx.reference,
        p_amount_charged: c.amount_charged,
        p_discount: c.discount,
        p_provider_token: token,
        p_provider_units: units,
        p_provider_response: raw,
      });
      if (error) throw error;
      return "completed";
    }
    if (row.status === "completed") {
      // The token or PINs often arrive after the order was marked complete.
      const newToken = token && token !== row.provider_token;
      const newPins =
        extractEpins(raw).length > extractEpins(row.provider_response).length ||
        extractEpinPacks(raw).length > extractEpinPacks(row.provider_response).length;
      if (!newToken && !newPins && units === row.provider_units) return "unchanged";
      const { error } = await admin
        .from("bill_payments")
        .update({
          provider_token: token ?? row.provider_token,
          provider_units: units ?? row.provider_units,
          provider_order_id: tx.reference ?? row.provider_order_id,
          provider_response: raw,
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      if (error) throw error;
      return "updated";
    }
    // We refunded, yet VTU.ng delivered: a person has to settle this.
    await admin.rpc("bill_payment_flag_reconciliation", {
      p_request_id: row.request_id,
      p_note: `VTU.ng reports completed (${tx.reference ?? "no ref"}) but the order was ${row.status} locally.`,
    });
    return "reconcile";
  }

  if (tx.status === "failed" || tx.status === "refunded" || tx.status === "cancelled") {
    if (OPEN.has(row.status)) {
      const { error } = await admin.rpc("bill_payment_fail_and_refund", {
        p_request_id: row.request_id,
        p_error_message: failureReason(tx),
        p_provider_response: raw,
      });
      if (error) throw error;
      return "refunded";
    }
    if (row.status === "completed") {
      await admin.rpc("bill_payment_flag_reconciliation", {
        p_request_id: row.request_id,
        p_note: `VTU.ng reports ${tx.status} (${tx.reference ?? "no ref"}) after the order was completed locally.`,
      });
      return "reconcile";
    }
    return "unchanged";
  }

  // Still processing: keep the reference so later lookups can use it.
  if (OPEN.has(row.status) && tx.reference && tx.reference !== row.provider_order_id) {
    await admin
      .from("bill_payments")
      .update({ provider_order_id: tx.reference, provider_response: raw, updated_at: new Date().toISOString() })
      .eq("id", row.id);
  }
  return "processing";
}

/** How long an order may sit unanswered before a "never created" 404 refunds it. */
const NEVER_CREATED_GRACE_MS = 3 * 60 * 1000;

/**
 * Ask VTU.ng about one order and apply the answer. A 404 for our
 * Idempotency-Key means the purchase never reached VTU.ng, so once the order is
 * a few minutes old the wallet is refunded.
 */
export async function refreshVtuOrder(
  admin: SupabaseClient,
  row: BillRow,
  opts: { timeoutMs?: number; now?: number } = {},
): Promise<{ outcome: SettleOutcome | "not_found"; tx: VtuTransaction | null }> {
  const tx = await getTransaction(
    row.provider_order_id ? { reference: row.provider_order_id } : { idempotencyKey: row.request_id },
    opts.timeoutMs,
  );
  if (tx) return { outcome: await applyVtuTransaction(admin, row, tx), tx };

  const age = (opts.now ?? Date.now()) - new Date(row.created_at || 0).getTime();
  if (!row.provider_order_id && OPEN.has(row.status) && age > NEVER_CREATED_GRACE_MS) {
    const { error } = await admin.rpc("bill_payment_fail_and_refund", {
      p_request_id: row.request_id,
      p_error_message: "The order never reached the provider",
      p_provider_response: null,
    });
    if (error) throw error;
    return { outcome: "refunded", tx: null };
  }
  return { outcome: "not_found", tx: null };
}

/**
 * Scheduled sweep: settle VTU.ng orders still processing, and collect tokens or
 * PINs for completed orders that do not have them yet.
 */
export async function sweepVtuOrders(
  admin: SupabaseClient,
  opts: { limit?: number; budgetMs?: number } = {},
): Promise<{ request_id: string; outcome: string }[]> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 8000;
  const limit = opts.limit ?? 15;
  const olderThan = new Date(Date.now() - 90 * 1000).toISOString();
  const since = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();

  const [{ data: open }, { data: noToken }, { data: noPins }] = await Promise.all([
    admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .in("status", ["processing", "pending"])
      .lt("created_at", olderThan)
      .order("updated_at", { ascending: true })
      .limit(limit),
    // Prepaid electricity owes a token (postpaid never gets one).
    admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .eq("status", "completed")
      .eq("product_type", "electricity")
      .eq("variation_id", "prepaid")
      .is("provider_token", null)
      .gt("created_at", since)
      .order("updated_at", { ascending: true })
      .limit(5),
    // Webhooks leave PINs out, so completed ePIN orders may still need them.
    admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .eq("status", "completed")
      .eq("product_type", "epins")
      .is("provider_response->epin_cards", null)
      .is("provider_response->metadata->epin_cards", null)
      .gt("created_at", since)
      .order("updated_at", { ascending: true })
      .limit(5),
  ]);

  const rows = [
    ...((open as BillRow[]) || []),
    ...((noToken as BillRow[]) || []),
    ...((noPins as BillRow[]) || []),
  ].filter((r) => isVtungOrder(r.request_id));

  const results: { request_id: string; outcome: string }[] = [];
  for (const row of rows) {
    const left = budget - (Date.now() - started);
    if (left < 1500) break;
    try {
      const { outcome } = await refreshVtuOrder(admin, row, { timeoutMs: Math.min(5000, left - 500) });
      results.push({ request_id: row.request_id, outcome });
    } catch (err) {
      const msg = err instanceof VtungError ? `${err.code || err.status}: ${err.message}` : String(err);
      results.push({ request_id: row.request_id, outcome: `error ${msg}`.slice(0, 200) });
      // Stop early on rate limiting instead of burning the rest of the budget.
      if (err instanceof VtungError && err.status === 429) break;
    }
    // Touch the row so the next sweep starts with others.
    await admin.from("bill_payments").update({ updated_at: new Date().toISOString() }).eq("id", row.id);
  }
  return results;
}
