import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getBulkSettings, getListings, normalizeSearch, toPublicListing } from "@/lib/accszone";
import { catalogueError } from "../_shared";

export const runtime = "nodejs";

/**
 * GET /api/bulk-accounts/listings?category_id=22&subcategory_id=129&search=usa
 *
 * A category or a search (2+ chars) is required: the unfiltered catalogue is
 * over a thousand items and each 100 costs one of AccsZone's 15 catalogue
 * calls per minute.
 */
export async function GET(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  const params = new URL(req.url).searchParams;
  const categoryId = Number(params.get("category_id")) || undefined;
  const subcategoryId = Number(params.get("subcategory_id")) || undefined;
  const search = normalizeSearch(params.get("search"));

  if (!categoryId && search.length < 2) {
    return NextResponse.json(
      { message: "Pick a category or search for at least 2 characters." },
      { status: 400 },
    );
  }

  try {
    const settings = await getBulkSettings();
    if (!settings.enabled) return NextResponse.json({ enabled: false, listings: [] });
    if (categoryId && settings.hidden_category_ids.includes(categoryId)) {
      return NextResponse.json({ enabled: true, listings: [] });
    }

    const raw = await getListings({ categoryId, subcategoryId, search });
    const listings = raw
      .filter((l) => !l.category || !settings.hidden_category_ids.includes(l.category.id))
      .map((l) => toPublicListing(l, settings))
      .filter((l) => l.price_ngn > 0);

    return NextResponse.json({
      enabled: true,
      listings,
      flat_fee_ngn: Math.ceil(settings.flat_fee_ngn),
    });
  } catch (err) {
    return catalogueError(err, "listings");
  }
}
