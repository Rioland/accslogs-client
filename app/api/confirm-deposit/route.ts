import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import { KorapayApiError, verifyKorapayCharge } from "@/lib/korapayServer";

export const runtime = "nodejs";

/**
 * Fallback for when the Korapay webhook is slow or doesn't arrive: the Add
 * Funds page calls this from the checkout's onSuccess.
 *
 * The wallet is credited only with what Korapay itself says was paid. The
 * amount and status in the request body are ignored — previously they were
 * trusted, which let any logged-in user credit their own wallet with any
 * amount by calling this route directly, without paying.
 */
export async function POST(req: Request) {
  const { user, error: authError } = await getAuthedUser(req);
  if (authError || !user) return authError!;

  try {
    const body = (await req.json().catch(() => ({}))) as { reference?: string };
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";

    if (!reference) {
      return NextResponse.json(
        { status: "error", message: "Missing reference" },
        { status: 400 },
      );
    }

    // References are created as `<user id>-<timestamp>`; only the owner may
    // confirm one.
    const uuidMatch = reference.match(
      /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-\d+)?$/i,
    );
    if (!uuidMatch || uuidMatch[1].toLowerCase() !== user.id.toLowerCase()) {
      return NextResponse.json(
        { status: "error", message: "Reference does not match user" },
        { status: 403 },
      );
    }

    let charge;
    try {
      charge = await verifyKorapayCharge(reference);
    } catch (err) {
      if (err instanceof KorapayApiError && err.status === 401) {
        console.error(
          "[confirm-deposit] Korapay rejected KORAPAY_SECRET_KEY — check the key and its mode (live/test). Deposits can't be confirmed until this is fixed.",
          err.message,
        );
      } else {
        console.error("[confirm-deposit] could not verify charge", reference, err);
      }
      // Not a failure of the payment: the webhook will still credit it.
      return NextResponse.json(
        {
          status: "pending",
          message:
            "We couldn't confirm this payment with Korapay yet. Your balance will update automatically once Korapay confirms it.",
        },
        { status: 202 },
      );
    }

    if (!charge) {
      return NextResponse.json(
        { status: "error", message: "Payment not found" },
        { status: 404 },
      );
    }

    if (charge.reference && charge.reference !== reference) {
      console.error(
        `[confirm-deposit] Korapay returned reference ${charge.reference} for ${reference}`,
      );
      return NextResponse.json(
        { status: "error", message: "Payment does not match" },
        { status: 409 },
      );
    }

    if (charge.status !== "success") {
      return NextResponse.json(
        {
          status: charge.status === "failed" ? "failed" : "pending",
          message:
            charge.status === "failed"
              ? "Korapay reports this payment as failed."
              : "Korapay hasn't completed this payment yet. Your balance will update once it does.",
        },
        { status: 200 },
      );
    }

    if (charge.currency && charge.currency !== "NGN") {
      console.error(
        `[confirm-deposit] unexpected currency ${charge.currency} on ${reference}`,
      );
      return NextResponse.json(
        { status: "error", message: "Unsupported currency" },
        { status: 400 },
      );
    }

    if (!Number.isFinite(charge.amount) || charge.amount <= 0) {
      console.error(`[confirm-deposit] invalid amount from Korapay on ${reference}`, charge.raw);
      return NextResponse.json(
        { status: "error", message: "Invalid payment amount" },
        { status: 400 },
      );
    }

    // Inserts the deposit and credits the wallet in one transaction; a
    // reference that was already credited (e.g. by the webhook) is a no-op.
    const supabase = getSupabaseAdminClient();
    const { data: result, error: rpcError } = await supabase.rpc(
      "webhook_process_deposit",
      {
        p_user_id: user.id,
        p_amount: charge.amount,
        p_reference: reference,
        p_status: "success",
        p_korapay_data: { ...charge.raw, source: "confirm_deposit_verified" },
      },
    );

    if (rpcError || !result?.success) {
      console.error(
        "[confirm-deposit] crediting failed",
        reference,
        rpcError?.message || result?.error,
      );
      return NextResponse.json(
        { status: "error", message: "Failed to record deposit" },
        { status: 500 },
      );
    }

    const alreadyProcessed = result.message === "Already processed";
    return NextResponse.json({
      status: "success",
      amount: charge.amount,
      message: alreadyProcessed
        ? "Already processed"
        : "Deposit confirmed and balance updated",
    });
  } catch (err) {
    console.error("[confirm-deposit]", err);
    return NextResponse.json(
      { status: "error", message: "Internal error" },
      { status: 500 },
    );
  }
}
