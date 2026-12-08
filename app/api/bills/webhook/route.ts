import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import {
  getTransaction,
  normalizeTransaction,
  verifyVtungWebhookSignature,
  type VtuTransaction,
} from "@/lib/vtung";
import { BILL_ROW_COLUMNS, applyVtuTransaction, type BillRow } from "@/lib/billSettle";

export const runtime = "nodejs";
// The signature covers the raw bytes, so this must never be cached or pre-parsed.
export const dynamic = "force-dynamic";

/**
 * VTU.ng webhook: transaction.completed / failed / refunded / cancelled, ping.
 * Register https://topnotchlogs.com/api/bills/webhook in VTU.ng → Profile →
 * Developer, and put its signing secret in VTUNG_WEBHOOK_SECRET.
 *
 * VTU.ng waits 10 seconds for a 2xx, so this only does one lookup.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  if (!verifyVtungWebhookSignature(rawBody, req.headers.get("x-vtu-signature-256"))) {
    console.warn("[bills/webhook] rejected: bad or missing X-VTU-Signature-256");
    return NextResponse.json({ message: "Invalid signature" }, { status: 401 });
  }

  let event: { id?: string; event?: string; data?: unknown };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ message: "Malformed payload" }, { status: 400 });
  }

  const type = String(event.event || req.headers.get("x-vtu-event") || "");
  if (type === "ping") return NextResponse.json({ ok: true, pong: true });

  const fromPayload = normalizeTransaction(event);
  if (!fromPayload || !fromPayload.status) {
    return NextResponse.json({ ok: true, ignored: type || "unknown" });
  }

  const admin = getSupabaseAdminClient();

  // One event id is processed once; VTU.ng retries deliveries it thinks failed.
  const deliveryId = String(event.id || req.headers.get("x-vtu-delivery") || "");
  const eventKey = `vtu:${deliveryId || `${fromPayload.reference}:${fromPayload.status}`}`;
  const { error: claimError } = await admin.from("bill_webhook_events").insert({
    event_key: eventKey,
    order_id: fromPayload.reference,
    request_id: fromPayload.idempotencyKey,
    status: fromPayload.status,
    payload: event as Record<string, unknown>,
  });
  if (claimError) {
    if (claimError.code === "23505") return NextResponse.json({ ok: true, duplicate: true });
    console.error("[bills/webhook] could not record event", claimError);
    return NextResponse.json({ message: "Storage error" }, { status: 500 });
  }

  // Our request_id is the Idempotency-Key we sent; fall back to the reference.
  let row: BillRow | null = null;
  if (fromPayload.idempotencyKey) {
    const { data } = await admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .eq("request_id", fromPayload.idempotencyKey)
      .maybeSingle();
    row = data as BillRow | null;
  }
  if (!row && fromPayload.reference) {
    const { data } = await admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .eq("provider_order_id", fromPayload.reference)
      .maybeSingle();
    row = data as BillRow | null;
  }
  if (!row) {
    console.warn(`[bills/webhook] no bill_payment for ${fromPayload.idempotencyKey ?? fromPayload.reference}`);
    return NextResponse.json({ ok: true, unmatched: true });
  }

  try {
    // Webhooks leave out tokens and PINs, so fetch the full transaction; the
    // signed payload is the fallback if that lookup fails.
    let tx: VtuTransaction = fromPayload;
    if (fromPayload.reference) {
      try {
        tx = (await getTransaction({ reference: fromPayload.reference }, 6000)) ?? fromPayload;
      } catch (err) {
        console.warn("[bills/webhook] lookup failed, using payload", fromPayload.reference, err);
      }
    }
    const outcome = await applyVtuTransaction(admin, row, tx);
    return NextResponse.json({ ok: true, applied: outcome });
  } catch (err) {
    console.error("[bills/webhook] handler failed", err);
    // Let VTU.ng retry: forget the claim so the retry is not treated as a duplicate.
    await admin.from("bill_webhook_events").delete().eq("event_key", eventKey);
    return NextResponse.json({ message: "Handler error" }, { status: 500 });
  }
}
