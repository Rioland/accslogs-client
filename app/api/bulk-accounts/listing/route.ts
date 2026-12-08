import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getBulkSettings, getListing, htmlToText, toPublicListing } from "@/lib/accszone";
import { catalogueError } from "../_shared";
import { htmlToBlocks } from "@/lib/descriptionBlocks";

export const runtime = "nodejs";

/** GET /api/bulk-accounts/listing?slug=... — one product with its description. */
export async function GET(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  const slug = String(new URL(req.url).searchParams.get("slug") || "").trim();
  if (!slug || !/^[a-z0-9-]{1,200}$/i.test(slug)) {
    return NextResponse.json({ message: "Invalid product" }, { status: 400 });
  }

  try {
    const settings = await getBulkSettings();
    if (!settings.enabled) return NextResponse.json({ message: "Bulk accounts are paused." }, { status: 503 });

    const l = await getListing(slug);
    if (l.category && settings.hidden_category_ids.includes(l.category.id)) {
      return NextResponse.json({ message: "Not found" }, { status: 404 });
    }

    return NextResponse.json({
      listing: {
        ...toPublicListing(l, settings),
        description: htmlToText(l.description),
        // Structured, sanitised version for the product page to render nicely.
        blocks: htmlToBlocks(l.description, { title: l.title }),
      },
      flat_fee_ngn: Math.ceil(settings.flat_fee_ngn),
    });
  } catch (err) {
    return catalogueError(err, "listing");
  }
}
