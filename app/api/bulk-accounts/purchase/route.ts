import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import {
  AccsZoneError,
  getBulkSettings,
  getListing,
  getProviderBalance,
  orderTotalNgn,
} from "@/lib/accszone";
import { settleBulkOrder } from "@/lib/bulkOrderSettle";

export const runtime = "nodejs";

const MAX_QUANTITY = Number(process.env.ACCSZONE_MAX_QUANTITY || "1000");

/**
 * POST /api/bulk-accounts/purchase  { slug, quantity, expected_total? }
 *
 * debit wallet -> buy from AccsZone (idempotent on client_reference) ->
 * complete, or refund on a definitive failure, or hold as "processing" when the
 * outcome is unknown.
 */
export async function POST(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  let body: { slug?: string; quantity?: number | string; expected_total?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ message: "Invalid request" }, { status: 400 });
  }

  const slug = String(body.slug || "").trim();
  const quantity = Math.floor(Number(body.quantity));
  if (!slug || !/^[a-z0-9-]{1,200}$/i.test(slug)) {
    return NextResponse.json({ message: "Choose a product" }, { status: 400 });
  }
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return NextResponse.json(
      { message: `Quantity must be between 1 and ${MAX_QUANTITY}` },
      { status: 400 },
    );
  }

  const admin = getSupabaseAdminClient();

  try {
    const settings = await getBulkSettings({ fresh: true });
    if (!settings.enabled) {
      return NextResponse.json({ message: "Bulk accounts are paused right now." }, { status: 503 });
    }

    const listing = await getListing(slug);
    if (listing.category && settings.hidden_category_ids.includes(listing.category.id)) {
      return NextResponse.json({ message: "This product is not available." }, { status: 404 });
    }
    if (Number(listing.available_stock) < quantity) {
      return NextResponse.json(
        {
          message: `Only ${listing.available_stock} in stock.`,
          code: "insufficient_stock",
          available: listing.available_stock,
        },
        { status: 409 },
      );
    }

    const unitUsd = Number(listing.price);
    const amountNgn = orderTotalNgn(unitUsd, quantity, settings);
    if (!amountNgn || amountNgn <= 0) {
      return NextResponse.json({ message: "This product has no price right now." }, { status: 409 });
    }

    // The price shown may be up to a few minutes old. If it went UP since the
    // customer looked, make them confirm the new total rather than charge more.
    const expected = Number(body.expected_total);
    if (Number.isFinite(expected) && expected > 0 && amountNgn > expected) {
      return NextResponse.json(
        {
          message: `The price changed. New total: ₦${amountNgn.toLocaleString()}. Please confirm again.`,
          code: "price_changed",
          total: amountNgn,
        },
        { status: 409 },
      );
    }

    // Preflight BEFORE debiting, so an empty reseller balance shows as
    // "unavailable" instead of a debit followed by a refund.
    // Short timeout: this is an optimisation, not a gate — if it's slow, skip it.
    const providerBalance = await getProviderBalance({ timeoutMs: 3000 }).catch(() => null);
    if (providerBalance !== null && providerBalance < unitUsd * quantity) {
      console.error(
        `[bulk/purchase] AccsZone balance $${providerBalance} < $${(unitUsd * quantity).toFixed(2)} — top up AccsZone`,
      );
      return NextResponse.json(
        { message: "Bulk accounts are temporarily unavailable. Please try again later.", code: "provider_balance_low" },
        { status: 503 },
      );
    }

    const clientReference = randomUUID();
    const { data: debit, error: debitError } = await admin.rpc("bulk_order_debit", {
      p_user_id: user.id,
      p_client_reference: clientReference,
      p_listing_id: listing.id,
      p_listing_slug: listing.slug,
      p_listing_title: listing.title,
      p_category_title: listing.category?.title ?? null,
      p_subcategory_title: listing.subcategory?.title ?? null,
      p_quantity: quantity,
      p_unit_price_usd: unitUsd,
      p_amount_ngn: amountNgn,
    });

    if (debitError) {
      console.error("[bulk/purchase] debit", debitError);
      return NextResponse.json(
        {
          message: /function|does not exist/i.test(debitError.message || "")
            ? "Bulk accounts are not set up yet. Run the bulk_accounts migration."
            : "Could not charge your wallet. Please try again.",
        },
        { status: 500 },
      );
    }
    if (!debit?.success) {
      const insufficient = debit?.error === "Insufficient balance";
      return NextResponse.json(
        {
          message: insufficient
            ? `Insufficient balance. This order costs ₦${amountNgn.toLocaleString()}.`
            : debit?.error || "Could not charge your wallet",
          code: insufficient ? "insufficient_funds" : undefined,
        },
        { status: insufficient ? 402 : 400 },
      );
    }

    const result = await settleBulkOrder(
      admin,
      {
        client_reference: clientReference,
        listing_id: listing.id,
        quantity,
        expected_cost_usd: unitUsd * quantity,
      },
      // One attempt only: a second would push past Netlify's function limit.
      // An unknown outcome is retried by the reconcile job / orders page instead.
      { attempts: 1 },
    );

    if (result.outcome === "completed") {
      return NextResponse.json({
        success: true,
        order_id: debit.id,
        listing: listing.title,
        quantity,
        amount_ngn: amountNgn,
        accounts: result.accounts,
        new_balance: Number(debit.new_balance),
      });
    }

    if (result.outcome === "processing") {
      return NextResponse.json(
        {
          success: false,
          processing: true,
          order_id: debit.id,
          message: result.message,
          new_balance: Number(debit.new_balance),
        },
        { status: 202 },
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: result.message,
        code: result.code,
        refunded: true,
        new_balance: result.newBalance ?? null,
      },
      { status: result.code === "insufficient_stock" ? 409 : 400 },
    );
  } catch (err) {
    console.error("[bulk/purchase]", err);
    if (err instanceof AccsZoneError) {
      if (err.code === "listing_not_found") {
        return NextResponse.json({ message: "This product is no longer available." }, { status: 404 });
      }
      return NextResponse.json(
        { message: "Bulk accounts are temporarily unavailable. Please try again shortly." },
        { status: 503 },
      );
    }
    return NextResponse.json({ message: "Purchase failed. Please try again." }, { status: 500 });
  }
}
