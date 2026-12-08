import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import { VtungError, customerMessage, extractEpinPacks, extractEpins } from "@/lib/vtung";
import { BILL_ROW_COLUMNS, isVtungOrder, refreshVtuOrder, type BillRow } from "@/lib/billSettle";

export const runtime = "nodejs";

/**
 * Ask VTU.ng about one of the caller's orders and store whatever it now says:
 * a final status, an electricity token or recharge PINs that came later.
 */
export async function POST(req: Request) {
  try {
    const { user, error } = await getAuthedUser(req);
    if (error || !user) return error!;

    const body = (await req.json()) as { request_id?: string };
    const requestId = String(body.request_id || "").trim();
    if (!requestId) {
      return NextResponse.json({ message: "request_id is required" }, { status: 400 });
    }

    const admin = getSupabaseAdminClient();
    // Scoped to the caller so one user cannot requery another's order.
    const { data } = await admin
      .from("bill_payments")
      .select(BILL_ROW_COLUMNS)
      .eq("user_id", user.id)
      .eq("request_id", requestId)
      .maybeSingle();
    const row = data as BillRow | null;
    if (!row) return NextResponse.json({ message: "Payment not found" }, { status: 404 });

    const reply = (r: BillRow, status: string, extra: Record<string, unknown> = {}) =>
      NextResponse.json({
        success: true,
        status,
        completed: status === "completed",
        token: r.provider_token,
        units: r.provider_units,
        epins: extractEpins(r.provider_response),
        epin_packs: extractEpinPacks(r.provider_response),
        ...extra,
      });

    // Orders from before the move to VTU.ng are all final; eBills can't be asked any more.
    if (!isVtungOrder(requestId)) return reply(row, row.status);

    const { outcome } = await refreshVtuOrder(admin, row, { timeoutMs: 7000 });

    const { data: fresh } = await admin.from("bill_payments").select(BILL_ROW_COLUMNS).eq("id", row.id).maybeSingle();
    const now = (fresh as BillRow | null) ?? row;
    return reply(now, now.status, { outcome });
  } catch (err) {
    if (err instanceof VtungError) {
      return NextResponse.json(
        { message: err.status === 429 ? "Please wait a few seconds and try again." : customerMessage(err), code: err.code },
        { status: err.status === 429 ? 429 : 503 },
      );
    }
    console.error("[bills/requery]", err);
    return NextResponse.json({ message: "Could not refresh order" }, { status: 500 });
  }
}
