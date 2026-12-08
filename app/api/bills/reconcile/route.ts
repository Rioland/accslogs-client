import crypto from "crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import { sweepVtuOrders } from "@/lib/billSettle";
import { vtungConfigured } from "@/lib/vtung";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Settles bill orders VTU.ng has not reported on yet, and collects tokens or
 * PINs that arrived after completion. Called every 10 minutes by
 * netlify/functions/bills-reconcile.mjs with TEXTVERIFY_CRON_SECRET (shared
 * with the other reconcile jobs, so no new variable is needed).
 */
function authorized(req: Request): boolean {
  const secret = process.env.TEXTVERIFY_CRON_SECRET?.trim();
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") || "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  if (!vtungConfigured()) {
    return NextResponse.json({ checked: 0, skipped: "VTUNG_API_KEY not set" });
  }
  try {
    const results = await sweepVtuOrders(getSupabaseAdminClient(), { limit: 15, budgetMs: 8000 });
    return NextResponse.json({ checked: results.length, results });
  } catch (err) {
    console.error("[bills/reconcile]", err);
    return NextResponse.json({ message: "Reconcile failed" }, { status: 500 });
  }
}
