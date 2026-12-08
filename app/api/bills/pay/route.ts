import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import {
  AIRTIME_MAX,
  AIRTIME_MIN,
  BETTING_MAX_AMOUNT,
  BETTING_MIN_AMOUNT,
  BILL_PRODUCTS,
  ELECTRICITY_MIN,
  EPIN_DENOMINATIONS,
  EPIN_MAX_PACKS,
  EPIN_PACK_SIZE,
  TV_MAX_MONTHS,
  normalizePhone,
  toVtuSlug,
  type BillProduct,
} from "@/lib/billCatalog";
import {
  VtungError,
  customerMessage,
  extractElectricity,
  extractEpinPacks,
  extractEpins,
  findPlan,
  getTransaction,
  isOperatorProblem,
  purchase,
  vtungConfigured,
  type PurchaseRequest,
  type VtuTransaction,
} from "@/lib/vtung";
import { applyVtuTransaction, type BillRow } from "@/lib/billSettle";

export const runtime = "nodejs";

type PayBody = {
  product_type?: BillProduct;
  service_id?: string;
  customer_id?: string;
  phone?: string;
  variation_id?: string;
  amount?: number | string;
  /** ePINs: denomination per card and number of 10-card packs. */
  value?: number | string;
  quantity?: number | string;
  /** Cable TV: months (1–3). */
  months?: number | string;
};

const bad = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ message, ...extra }, { status });

export async function POST(req: Request) {
  // Netlify stops the function at 10s; everything is budgeted from here.
  const started = Date.now();
  const left = () => 9000 - (Date.now() - started);
  let debited = false;

  try {
    const { user, error } = await getAuthedUser(req);
    if (error || !user) return error!;

    if (!vtungConfigured()) {
      console.error("[bills/pay] VTUNG_API_KEY is not set");
      return bad("Bill payments are temporarily unavailable. Please try again later.", 503);
    }

    const body = (await req.json()) as PayBody;
    const product = body.product_type;
    if (!product || !BILL_PRODUCTS.includes(product)) {
      return bad(`product_type must be one of: ${BILL_PRODUCTS.join(", ")}`);
    }

    const serviceId = String(body.service_id || "").trim();
    const slug = toVtuSlug(product, serviceId);
    if (!slug) return bad(`Unsupported provider: ${serviceId || "(none)"}`);

    const customer = String(body.customer_id || body.phone || "").trim();
    const variation = body.variation_id ? String(body.variation_id).trim() : "";
    const clientAmount = Number(body.amount);

    /* ---------------- validate and price, server-side ---------------- */
    let request: PurchaseRequest;
    let amount: number;
    let customerId: string | null = customer;
    let variationId: string | null = variation || null;

    switch (product) {
      case "airtime": {
        const phone = normalizePhone(customer);
        if (!phone) return bad("Enter a valid Nigerian phone number");
        amount = Math.floor(clientAmount);
        if (!Number.isFinite(amount) || amount < AIRTIME_MIN || amount > AIRTIME_MAX) {
          return bad(`Amount must be between ₦${AIRTIME_MIN} and ₦${AIRTIME_MAX.toLocaleString()}`);
        }
        customerId = phone;
        request = { kind: "airtime", network: slug, phone, amount };
        break;
      }
      case "data": {
        const phone = slug === "smile" ? customer.replace(/\s/g, "") : normalizePhone(customer);
        if (!phone || (slug === "smile" && !/^\+?\d{6,15}$/.test(phone))) {
          return bad(slug === "smile" ? "Enter a valid Smile number" : "Enter a valid Nigerian phone number");
        }
        if (!variation) return bad("Select a data plan");
        const plan = await findPlan("data", slug, variation);
        if (!plan) return bad("That data plan is no longer available. Please pick another.", 409, { code: "plan_unavailable" });
        amount = plan.amount;
        if (Number.isFinite(clientAmount) && clientAmount > 0 && Math.abs(clientAmount - amount) > 0.009) {
          return bad(`The price of this plan is now ₦${amount.toLocaleString()}. Please confirm and try again.`, 409, {
            code: "price_changed",
            price: amount,
          });
        }
        customerId = phone;
        request = { kind: "data", network: slug, phone, variation_code: plan.code };
        break;
      }
      case "electricity": {
        if (!/^\d{6,20}$/.test(customer)) return bad("Enter a valid meter number");
        if (variation !== "prepaid" && variation !== "postpaid") return bad("Choose prepaid or postpaid");
        amount = Math.floor(clientAmount);
        if (!Number.isFinite(amount) || amount < ELECTRICITY_MIN) {
          return bad(`The minimum electricity purchase is ₦${ELECTRICITY_MIN.toLocaleString()}`);
        }
        request = { kind: "electricity", disco_slug: slug, meter_number: customer, meter_type: variation, amount };
        break;
      }
      case "tv": {
        if (!/^\d{6,20}$/.test(customer)) return bad("Enter a valid smartcard / IUC number");
        if (!variation) return bad("Select a package");
        const months = Math.max(1, Math.min(TV_MAX_MONTHS, Math.floor(Number(body.months) || 1)));
        const plan = await findPlan("tv", slug, variation);
        if (!plan) return bad("That package is no longer available. Please pick another.", 409, { code: "plan_unavailable" });
        amount = plan.amount * months;
        if (Number.isFinite(clientAmount) && clientAmount > 0 && Math.abs(clientAmount - amount) > 0.009) {
          return bad(`The price of this package is now ₦${plan.amount.toLocaleString()}. Please confirm and try again.`, 409, {
            code: "price_changed",
            price: plan.amount,
          });
        }
        request = {
          kind: "tv",
          provider: slug,
          smartcard_number: customer,
          variation_code: plan.code,
          amount,
          quantity: months,
        };
        break;
      }
      case "betting": {
        if (!customer) return bad("Enter your betting account ID");
        amount = Math.floor(clientAmount);
        if (!Number.isFinite(amount) || amount < BETTING_MIN_AMOUNT || amount > BETTING_MAX_AMOUNT) {
          return bad(
            `Amount must be between ₦${BETTING_MIN_AMOUNT.toLocaleString()} and ₦${BETTING_MAX_AMOUNT.toLocaleString()}`,
          );
        }
        request = { kind: "betting", provider: slug, account_id: customer, amount };
        break;
      }
      case "epins": {
        const denomination = Number(body.value);
        const packs = Number(body.quantity);
        if (!(EPIN_DENOMINATIONS as readonly number[]).includes(denomination)) {
          return bad(`Denomination must be one of: ${EPIN_DENOMINATIONS.join(", ")}`);
        }
        if (!Number.isInteger(packs) || packs < 1 || packs > EPIN_MAX_PACKS) {
          return bad(`Choose between 1 and ${EPIN_MAX_PACKS} packs`);
        }
        amount = denomination * EPIN_PACK_SIZE * packs;
        customerId = null; // ePINs are not bought for an account
        variationId = `${denomination}x${packs}`;
        request = { kind: "epins", network: slug, denomination, quantity: packs };
        break;
      }
    }

    /* ---------------- debit the wallet ---------------- */
    // The request_id doubles as VTU.ng's Idempotency-Key, so the order can always
    // be found again even if the purchase call never answers.
    const requestId = randomUUID();
    const admin = getSupabaseAdminClient();

    const { data: debit, error: debitError } = await admin.rpc("bill_payment_debit", {
      p_user_id: user.id,
      p_request_id: requestId,
      p_product_type: product,
      // Stored as the site sent it, so saved beneficiaries keep matching.
      p_service_id: product === "betting" ? serviceId : serviceId.toLowerCase(),
      p_customer_id: customerId,
      p_variation_id: variationId,
      p_amount: amount,
    });

    if (debitError) {
      console.error("[bills/pay] debit rpc", debitError);
      return bad(debitError.message || "Failed to debit wallet", 500);
    }
    if (!debit?.success) {
      return bad(debit?.error || "Failed to debit wallet", debit?.error === "Insufficient balance" ? 402 : 400);
    }

    debited = true;
    const row: BillRow = {
      id: debit.id,
      request_id: requestId,
      status: "processing",
      product_type: product,
      variation_id: variationId,
      provider_order_id: null,
      provider_token: null,
      provider_units: null,
      created_at: new Date().toISOString(),
    };

    const refund = async (message: string, payload: unknown) => {
      const { error: rErr } = await admin.rpc("bill_payment_fail_and_refund", {
        p_request_id: requestId,
        p_error_message: message,
        p_provider_response: (payload as Record<string, unknown>) ?? null,
      });
      if (rErr) console.error("[bills/pay] refund failed", requestId, rErr);
    };

    /* ---------------- buy ---------------- */
    let tx: VtuTransaction | null = null;
    try {
      tx = await purchase(request, requestId, Math.max(2000, left() - 1500));
    } catch (err) {
      if (!(err instanceof VtungError)) throw err;

      if (isOperatorProblem(err)) {
        console.error(`[bills/pay] VTU.ng needs attention: ${err.code} ${err.message}`);
      }

      if (err.notCreated) {
        await refund(err.message, err.payload);
        const status = isOperatorProblem(err) || err.status >= 500 ? 503 : err.status === 429 ? 429 : 422;
        return bad(`${customerMessage(err)} You have not been charged.`, status, { code: err.code });
      }

      // Unknown outcome (timeout, gateway error, "already in progress"). Never
      // refund on a guess: ask VTU.ng by our key if there is time, else leave it
      // processing for requery, the webhook or the scheduled sweep.
      console.warn(`[bills/pay] unclear outcome for ${requestId}: ${err.code || err.status} ${err.message}`);
      if (left() > 2500) {
        try {
          tx = await getTransaction({ idempotencyKey: requestId }, left() - 1000);
          if (!tx && err.code !== "idempotency_request_in_progress") {
            await refund("The order never reached the provider", err.payload);
            return bad(`${customerMessage(err)} You have not been charged.`, 503, { code: err.code });
          }
        } catch (lookupErr) {
          console.warn("[bills/pay] lookup after unclear outcome failed", requestId, lookupErr);
        }
      }
      if (!tx) {
        return NextResponse.json(
          {
            success: true,
            pending: true,
            status: "processing",
            request_id: requestId,
            bill_payment_id: debit.id,
            new_balance: debit.new_balance,
            message: "Your order is processing. Check Transaction History in a few minutes.",
          },
          { status: 202 },
        );
      }
    }

    /* ---------------- apply the result ---------------- */
    const outcome = await applyVtuTransaction(admin, row, tx);

    if (outcome === "refunded") {
      return bad(`${tx.status === "cancelled" ? "The order was cancelled" : "The provider could not complete this order"}. You have not been charged.`, 502, {
        code: tx.status,
        refunded: true,
      });
    }

    const { token, units } = extractElectricity(tx);
    const epins = product === "epins" ? extractEpins(tx.raw) : [];
    const epinPacks = product === "epins" ? extractEpinPacks(tx.raw) : [];
    const pending = tx.status !== "completed";

    return NextResponse.json({
      success: true,
      pending,
      status: pending ? "processing" : "completed",
      request_id: requestId,
      bill_payment_id: debit.id,
      new_balance: debit.new_balance,
      token,
      units,
      epins,
      epin_packs: epinPacks,
      // PINs often come after the order completes; Transaction History collects them.
      epins_pending: product === "epins" && epins.length === 0 && epinPacks.length === 0,
      message: pending ? "Your order is processing. Check Transaction History in a few minutes." : undefined,
    });
  } catch (err) {
    console.error("[bills/pay]", err);
    if (!debited) {
      // Failed before any money moved (e.g. the plan list could not be loaded).
      if (err instanceof VtungError) {
        if (isOperatorProblem(err)) console.error(`[bills/pay] VTU.ng needs attention: ${err.code} ${err.message}`);
        return bad(customerMessage(err), 503, { code: err.code });
      }
      return bad("Payment failed. You have not been charged.", 500);
    }
    // After the debit the order stays processing; the sweep settles it with
    // VTU.ng rather than refunding blind.
    return bad("Your order is being checked. If it can't be completed, your wallet is refunded automatically.", 500);
  }
}
