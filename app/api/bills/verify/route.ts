import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { guessVerifyProduct, toVtuSlug } from "@/lib/billCatalog";
import { VtungError, customerMessage, verifyBetAccount, verifyMeter, verifySmartcard } from "@/lib/vtung";

export const runtime = "nodejs";

/** Look up the customer name for a meter, smartcard or betting account. */
export async function POST(req: Request) {
  try {
    const { user, error } = await getAuthedUser(req);
    if (error || !user) return error!;

    const body = await req.json();
    const customerId = String(body.customer_id || "").trim();
    const serviceId = String(body.service_id || "").trim();
    const variation = body.variation_id ? String(body.variation_id).trim() : "";
    const product =
      body.product_type === "electricity" || body.product_type === "tv" || body.product_type === "betting"
        ? (body.product_type as "electricity" | "tv" | "betting")
        : guessVerifyProduct(serviceId);

    if (!customerId || !serviceId || !product) {
      return NextResponse.json({ message: "customer_id and service_id are required" }, { status: 400 });
    }
    const slug = toVtuSlug(product, serviceId);
    if (!slug) {
      return NextResponse.json({ message: `Unsupported provider: ${serviceId}` }, { status: 400 });
    }

    const data =
      product === "electricity"
        ? await verifyMeter({
            disco_slug: slug,
            meter_number: customerId,
            meter_type: variation === "postpaid" ? "postpaid" : "prepaid",
          })
        : product === "tv"
          ? await verifySmartcard({ provider: slug, smartcard_number: customerId })
          : await verifyBetAccount({ provider: slug, account_id: customerId });

    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof VtungError) {
      const status = err.status === 404 || err.status === 422 || err.status === 400 ? 422 : err.status === 429 ? 429 : 503;
      const message =
        status === 422 ? err.message || "We couldn't verify that number. Please check it and try again." : customerMessage(err);
      if (status === 503) console.error("[bills/verify]", err.code, err.message);
      return NextResponse.json({ message, code: err.code }, { status });
    }
    console.error("[bills/verify]", err);
    return NextResponse.json({ message: "Verification failed" }, { status: 500 });
  }
}
