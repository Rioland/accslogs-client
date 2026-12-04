import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient, isMissingTableError } from "@/lib/supabaseServer";
import { settleStuckBulkOrders } from "@/lib/bulkOrderSettle";

export const runtime = "nodejs";

/** GET /api/bulk-accounts/orders — the caller's bulk orders, newest first, with credentials. */
export async function GET(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  const admin = getSupabaseAdminClient();

  // Finish any of this customer's orders whose upstream call timed out, so
  // they see their accounts (or refund) instead of a stuck "processing".
  try {
    // Small budget: this runs before the list is returned, so keep the page fast.
    await settleStuckBulkOrders(admin, { userId: user.id, limit: 2, budgetMs: 8000 });
  } catch (settleErr) {
    if (!isMissingTableError(settleErr as { code?: string; message?: string })) {
      console.warn("[bulk-accounts/orders] settling stuck orders failed", settleErr);
    }
  }

  const { data, error: qError } = await admin
    .from("bulk_orders")
    .select(
      "id, listing_title, category_title, subcategory_title, quantity, amount_ngn, status, accounts, error_message, created_at",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (qError) {
    if (isMissingTableError(qError)) return NextResponse.json({ orders: [], setupRequired: true });
    return NextResponse.json({ message: qError.message }, { status: 500 });
  }

  // Internal provider error text is for staff; customers get a plain status.
  const orders = (data || []).map((o) => ({
    ...o,
    error_message: o.status === "refunded" ? "Order failed — refunded to your wallet" : null,
  }));

  return NextResponse.json({ orders });
}
