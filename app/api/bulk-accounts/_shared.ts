import { NextResponse } from "next/server";
import { AccsZoneError } from "@/lib/accszone";

/** Map a catalogue failure to a response the dashboard can show as-is. */
export function catalogueError(err: unknown, where: string) {
  console.error(`[bulk-accounts/${where}]`, err);
  if (err instanceof AccsZoneError) {
    if (err.code === "not_configured") {
      return NextResponse.json({ message: "Bulk accounts are not available yet." }, { status: 503 });
    }
    if (err.status === 429) {
      return NextResponse.json(
        { message: "The catalogue is busy. Please try again in a minute." },
        { status: 503, headers: err.retryAfter ? { "Retry-After": String(err.retryAfter) } : undefined },
      );
    }
    if (err.code === "listing_not_found" || err.code === "category_not_found") {
      return NextResponse.json({ message: "Not found" }, { status: 404 });
    }
  }
  return NextResponse.json({ message: "Could not load the catalogue. Please try again." }, { status: 502 });
}
