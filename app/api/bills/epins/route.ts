import { NextResponse } from "next/server";
import { getAuthedUser } from "@/lib/billsAuth";
import { getSupabaseAdminClient } from "@/lib/supabaseServer";
import { downloadEpinPack, epinPackDownloadUrl, extractEpinPacks, extractEpins } from "@/lib/vtung";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller's recharge PINs for one order.
 *   GET ?request_id=…               → { epins, epin_packs } (pack images included)
 *   GET ?request_id=…&download=ID   → the printable file for one pack
 *
 * Downloads go through here because VTU.ng's file links need our API key,
 * which must never reach the browser.
 */
export async function GET(req: Request) {
  const { user, error } = await getAuthedUser(req);
  if (error || !user) return error!;

  const url = new URL(req.url);
  const requestId = (url.searchParams.get("request_id") || "").trim();
  const packId = url.searchParams.get("download");
  if (!requestId) return NextResponse.json({ message: "request_id is required" }, { status: 400 });

  const admin = getSupabaseAdminClient();
  const { data: row } = await admin
    .from("bill_payments")
    .select("id, product_type, status, provider_response")
    .eq("user_id", user.id)
    .eq("request_id", requestId)
    .maybeSingle();
  if (!row || row.product_type !== "epins") {
    return NextResponse.json({ message: "Order not found" }, { status: 404 });
  }

  if (!packId) {
    return NextResponse.json({
      epins: extractEpins(row.provider_response),
      epin_packs: extractEpinPacks(row.provider_response),
    });
  }

  if (row.status !== "completed") {
    return NextResponse.json({ message: "This order is not complete yet" }, { status: 409 });
  }
  const fileUrl = epinPackDownloadUrl(row.provider_response, packId);
  if (!fileUrl) return NextResponse.json({ message: "No download for this pack" }, { status: 404 });

  try {
    const res = await downloadEpinPack(fileUrl);
    if (!res.ok || !res.body) {
      console.error("[bills/epins] download failed", res.status, requestId, packId);
      return NextResponse.json({ message: "The provider could not supply this file right now" }, { status: 502 });
    }
    const type = res.headers.get("content-type") || "application/octet-stream";
    const ext = type.includes("pdf") ? "pdf" : type.includes("webp") ? "webp" : type.includes("png") ? "png" : type.includes("csv") ? "csv" : "bin";
    return new Response(res.body, {
      headers: {
        "Content-Type": type,
        "Content-Disposition": `attachment; filename="recharge-pins-${packId.replace(/[^\w-]/g, "")}.${ext}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("[bills/epins] download error", err);
    return NextResponse.json({ message: "The provider could not supply this file right now" }, { status: 502 });
  }
}
