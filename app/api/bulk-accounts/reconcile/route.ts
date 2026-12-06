import crypto from "crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import { settleStuckBulkOrders } from "@/lib/bulkOrderSettle";
import { refreshAutoRateIfDue } from "@/lib/fxRateStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Retries bulk orders whose AccsZone call timed out. Called on a schedule by
 * netlify/functions/bulk-orders-reconcile.mjs. Shares TEXTVERIFY_CRON_SECRET
 * with the SMS reconcile job so no new variable is needed.
 */
function authorized(req: Request): boolean {
  const secret = process.env.TEXTVERIFY_CRON_SECRET?.trim();
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") || "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  try {
    const admin = getSupabaseAdminClient();
    // Live naira rate: refreshed here every few hours (fast, never throws).
    const rate = await refreshAutoRateIfDue(admin);
    // Whatever time is left inside Netlify's 10s limit goes to stuck orders.
    const budgetMs = Math.max(0, 8000 - (Date.now() - started));
    const results = await settleStuckBulkOrders(admin, { limit: 20, budgetMs });
    return NextResponse.json({ rate, checked: results.length, results });
  } catch (err) {
    console.error("[bulk-accounts/reconcile]", err);
    return NextResponse.json({ message: "Reconcile failed" }, { status: 500 });
  }
}

export const POST = handle;
