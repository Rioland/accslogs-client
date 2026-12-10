import { NextResponse } from "next/server";
import { getKorapayCheckoutConfig } from "@/lib/korapayServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Korapay public key for the Add Funds checkout, read from the environment
 * on every request. Serving it from here (instead of baking it into the page
 * at build time) means a key changed in Netlify takes effect without a
 * rebuild, and a missing or wrong key fails loudly instead of the page
 * silently falling back to an old hard-coded key.
 *
 * The public key is not a secret — it ships to every visitor's browser by
 * design — so this route needs no login.
 */
export async function GET() {
  const config = getKorapayCheckoutConfig();
  const headers = { "Cache-Control": "no-store" };

  if (!config.ok) {
    console.error(`[korapay/config] checkout disabled: ${config.reason}`);
    return NextResponse.json(
      {
        status: "error",
        code: config.code,
        message:
          "Card and transfer payments are temporarily unavailable. Please try again later.",
      },
      { status: 503, headers },
    );
  }

  return NextResponse.json(
    { status: "success", publicKey: config.publicKey, mode: config.mode },
    { headers },
  );
}
