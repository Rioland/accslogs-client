import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getBulkSettings, getCategories, getSubcategories } from "@/lib/accszone";
import { catalogueError } from "../_shared";

export const runtime = "nodejs";

/**
 * GET /api/bulk-accounts/categories            -> all visible categories
 * GET /api/bulk-accounts/categories?id=22      -> that category's subcategories
 */
export async function GET(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  try {
    const settings = await getBulkSettings();
    if (!settings.enabled) {
      return NextResponse.json({ enabled: false, categories: [] });
    }

    const id = Number(new URL(req.url).searchParams.get("id"));
    if (id) {
      if (settings.hidden_category_ids.includes(id)) {
        return NextResponse.json({ message: "Not found" }, { status: 404 });
      }
      const subcategories = await getSubcategories(id);
      return NextResponse.json({ enabled: true, subcategories });
    }

    const categories = (await getCategories()).filter(
      (c) => !settings.hidden_category_ids.includes(c.id),
    );
    return NextResponse.json({ enabled: true, categories });
  } catch (err) {
    return catalogueError(err, "categories");
  }
}
