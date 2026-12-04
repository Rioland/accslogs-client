/**
 * Drive one bulk order from "wallet debited" to a final state.
 *
 * AccsZone's /purchase is idempotent on client_reference, so calling it again
 * for an order whose first attempt timed out is safe: if the first call went
 * through, AccsZone replays it (same accounts, no second charge); if it never
 * arrived, this call performs it. Either way the customer gets what they paid
 * for, or their money back on a definitive failure.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { AccsZoneError, PURCHASE_TIMEOUT_MS, purchase } from "@/lib/accszone";

export type BulkOrderRow = {
  id: number;
  user_id: string;
  client_reference: string;
  listing_id: number;
  quantity: number;
  status: string;
  expected_cost_usd: number;
  updated_at: string;
};

export type SettleResult =
  | { outcome: "completed"; accounts: string[]; providerOrderId: number; replayed: boolean }
  | { outcome: "refunded"; message: string; code?: string; newBalance?: number | null }
  | { outcome: "processing"; message: string };

/** Customer-facing wording for AccsZone failure codes. Never leak provider balance details. */
export function customerMessage(err: AccsZoneError): string {
  switch (err.code) {
    case "insufficient_stock": {
      const available = (err.payload as { available?: number } | null)?.available;
      return typeof available === "number"
        ? `Only ${available} left in stock. Reduce the quantity and try again.`
        : "Not enough stock for that quantity.";
    }
    case "insufficient_accounts":
      return "Not enough accounts in stock for that quantity.";
    case "listing_unavailable":
      return "This product is no longer available.";
    case "insufficient_balance":
    case "unauthorized":
    case "forbidden":
    case "not_configured":
      return "Bulk accounts are temporarily unavailable. Please try again later.";
    case "validation_failed":
      return "The order could not be placed. Check the quantity and try again.";
    default:
      return "The order could not be completed. Your wallet has been refunded.";
  }
}

export async function settleBulkOrder(
  admin: SupabaseClient,
  order: Pick<BulkOrderRow, "client_reference" | "listing_id" | "quantity" | "expected_cost_usd">,
  opts: { attempts?: number } = {},
): Promise<SettleResult> {
  const attempts = Math.max(1, opts.attempts ?? 1);
  let lastUnknown: AccsZoneError | null = null;

  for (let i = 0; i < attempts; i++) {
    try {
      const result = await purchase({
        adId: order.listing_id,
        quantity: order.quantity,
        clientReference: order.client_reference,
      });

      const accounts = Array.isArray(result.accounts) ? result.accounts.map(String) : [];
      const cost = Number(result.amount) - Number(result.discount || 0);
      if (Number.isFinite(cost) && cost > Number(order.expected_cost_usd) * 1.05) {
        console.warn(
          `[bulk] ${order.client_reference} cost $${cost} > expected $${order.expected_cost_usd} — price moved upstream`,
        );
      }

      const { data: done, error } = await admin.rpc("bulk_order_complete", {
        p_client_reference: order.client_reference,
        p_provider_order_id: result.order_id,
        p_cost_usd: Number.isFinite(cost) ? cost : null,
        p_accounts: accounts,
        p_provider_response: { ...result, accounts: undefined },
      });
      if (error || (done && done.success === false)) {
        // Provider delivered but our row was already final (e.g. refunded by a
        // racing request). Log loudly — this needs a human.
        console.error(
          `[bulk] ${order.client_reference} delivered by AccsZone (order ${result.order_id}) but could not be completed locally`,
          error || done,
        );
      }

      return {
        outcome: "completed",
        accounts,
        providerOrderId: result.order_id,
        replayed: Boolean(result.replayed),
      };
    } catch (err) {
      const azErr =
        err instanceof AccsZoneError
          ? err
          : new AccsZoneError(err instanceof Error ? err.message : "Unexpected error", {
              unknownOutcome: true,
            });

      // Rate limiting does not apply to /purchase, but if it ever happens it
      // means nothing was processed — still safe to retry later rather than refund.
      if (azErr.unknownOutcome || azErr.status === 429) {
        lastUnknown = azErr;
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500));
        continue;
      }

      // Definitive failure: AccsZone states 4xx/500 means no charge, no accounts.
      const message = customerMessage(azErr);
      const { data: refund } = await admin.rpc("bulk_order_fail_and_refund", {
        p_client_reference: order.client_reference,
        p_error_message: `${azErr.code || azErr.status}: ${azErr.message}`,
        p_provider_response: (azErr.payload as object) ?? null,
      });
      return {
        outcome: "refunded",
        message,
        code: azErr.code,
        newBalance: refund?.new_balance != null ? Number(refund.new_balance) : null,
      };
    }
  }

  await admin.rpc("bulk_order_mark_processing", {
    p_client_reference: order.client_reference,
    p_error_message: lastUnknown?.message || "Outcome unknown",
  });
  return {
    outcome: "processing",
    message:
      "Your order is being processed. It will appear under My Bulk Orders shortly — you will not be charged twice.",
  };
}

/**
 * Orders left in limbo: upstream timed out, or the function died mid-purchase.
 *
 * `budgetMs` keeps the caller inside its own function time limit: a new
 * purchase is only started if a full PURCHASE_TIMEOUT_MS still fits. Whatever
 * is left over is picked up by the next run.
 */
export async function settleStuckBulkOrders(
  admin: SupabaseClient,
  opts: { userId?: string; limit?: number; budgetMs?: number } = {},
) {
  const started = Date.now();
  const budgetMs = opts.budgetMs ?? 8000;
  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  let query = admin
    .from("bulk_orders")
    .select("id, client_reference, listing_id, quantity, expected_cost_usd, status, updated_at")
    .or(`status.eq.processing,and(status.eq.pending,updated_at.lt.${cutoff})`)
    .order("created_at", { ascending: true })
    .limit(opts.limit ?? 10);
  if (opts.userId) query = query.eq("user_id", opts.userId);

  const { data, error } = await query;
  if (error) throw error;

  const results: Array<{ client_reference: string; outcome: string }> = [];
  for (const row of data || []) {
    if (Date.now() - started + PURCHASE_TIMEOUT_MS > budgetMs) break;
    const r = await settleBulkOrder(admin, row as BulkOrderRow);
    results.push({ client_reference: row.client_reference, outcome: r.outcome });
  }
  return results;
}
