import { NextResponse } from "next/server";
import { toVtuSlug } from "@/lib/billCatalog";
import { VtungError, customerMessage, getCablePackages, getDataPlans } from "@/lib/vtung";

export const runtime = "nodejs";

/**
 * Data plans and cable packages from VTU.ng, in the shape the Pay Bills page
 * already reads ({ data: [{ variation_id, data_plan | package_bouquet, price }] }).
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type") || "data";
    const serviceId = searchParams.get("service_id") || "";

    if (type !== "data" && type !== "tv") {
      return NextResponse.json({ message: "type must be data or tv" }, { status: 400 });
    }
    const slug = toVtuSlug(type, serviceId);
    if (!slug) {
      return NextResponse.json({ message: `Unsupported provider: ${serviceId || "(none)"}` }, { status: 400 });
    }

    const plans = type === "data" ? await getDataPlans(slug) : await getCablePackages(slug);
    const data = plans
      .slice()
      .sort((a, b) => a.amount - b.amount)
      .map((p) => ({
        variation_id: p.code,
        service_id: serviceId,
        ...(type === "data" ? { data_plan: p.name } : { package_bouquet: p.name }),
        price: p.amount,
        availability: "Available",
      }));

    return NextResponse.json(
      { data },
      { headers: { "Cache-Control": "private, max-age=120" } },
    );
  } catch (err) {
    if (err instanceof VtungError) {
      console.error("[bills/variations]", err.code, err.message);
      return NextResponse.json({ message: customerMessage(err), code: err.code }, { status: 503 });
    }
    console.error("[bills/variations]", err);
    return NextResponse.json({ message: "Failed to load plans" }, { status: 500 });
  }
}
