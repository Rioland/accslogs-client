/**
 * Bill products, provider slugs and limits for VTU.ng.
 *
 * Pure data, no server imports, so the API routes and tests share one source.
 *
 * The site still stores the provider ids it used before the move to VTU.ng
 * ("ikeja-electric", "Bet9ja", "9mobile") in past orders and saved
 * beneficiaries. Those ids keep working: `toVtuSlug` maps them to VTU.ng's
 * slugs, and it accepts VTU.ng's own slugs too.
 */

export type BillProduct = "airtime" | "data" | "electricity" | "tv" | "betting" | "epins";

export const BILL_PRODUCTS: BillProduct[] = ["airtime", "data", "electricity", "tv", "betting", "epins"];

/** Phone networks. 9mobile is now T2, which VTU.ng calls "t2mobile". */
const NETWORK_SLUGS: Record<string, string> = {
  mtn: "mtn",
  glo: "glo",
  airtel: "airtel",
  "9mobile": "t2mobile",
  etisalat: "t2mobile",
  t2: "t2mobile",
  t2mobile: "t2mobile",
};

/** Old disco id → VTU.ng disco_slug. */
const DISCO_SLUGS: Record<string, string> = {
  "ikeja-electric": "ikedc",
  "eko-electric": "ekedc",
  "abuja-electric": "aedc",
  "ibadan-electric": "ibedc",
  "enugu-electric": "eedc",
  "portharcourt-electric": "phed",
  "kaduna-electric": "kaedco",
  "kano-electric": "kedco",
  "jos-electric": "jed",
  "benin-electric": "bedc",
  "aba-electric": "abedc",
  "yola-electric": "yedc",
};
const DISCO_VTU = new Set(Object.values(DISCO_SLUGS));

export const TV_PROVIDERS = ["dstv", "gotv", "startimes"] as const;

export const BETTING_PROVIDERS = [
  "1xbet",
  "bangbet",
  "bet9ja",
  "betking",
  "betland",
  "betlion",
  "betway",
  "cloudbet",
  "livescorebet",
  "merrybet",
  "naijabet",
  "nairabet",
  "sportybet",
  "supabet",
] as const;

export const AIRTIME_MIN = 50;
export const AIRTIME_MAX = 50_000;
export const ELECTRICITY_MIN = 500;
export const BETTING_MIN_AMOUNT = 100;
export const BETTING_MAX_AMOUNT = 100_000;

/** ePINs come in packs of 10 cards; VTU.ng allows 1–5 packs per order. */
export const EPIN_NETWORKS = ["mtn", "glo", "airtel", "9mobile"] as const;
export const EPIN_DENOMINATIONS = [100, 200, 500, 1000] as const;
export const EPIN_PACK_SIZE = 10;
export const EPIN_MAX_PACKS = 5;

/** Cable TV months per order (VTU.ng quantity). */
export const TV_MAX_MONTHS = 3;

/**
 * Map a provider id from the site (old or new spelling) to VTU.ng's slug for
 * that product, or null when VTU.ng does not sell it.
 */
export function toVtuSlug(product: BillProduct, serviceId: string): string | null {
  const id = String(serviceId || "").trim().toLowerCase();
  if (!id) return null;
  switch (product) {
    case "airtime":
    case "epins":
      return NETWORK_SLUGS[id] ?? null;
    case "data":
      return id === "smile" ? "smile" : (NETWORK_SLUGS[id] ?? null);
    case "electricity":
      return DISCO_SLUGS[id] ?? (DISCO_VTU.has(id) ? id : null);
    case "tv":
      return (TV_PROVIDERS as readonly string[]).includes(id) ? id : null;
    case "betting":
      return (BETTING_PROVIDERS as readonly string[]).includes(id) ? id : null;
  }
}

/** Which product a provider id belongs to, for verify calls that do not say. */
export function guessVerifyProduct(serviceId: string): "electricity" | "tv" | "betting" | null {
  if (toVtuSlug("electricity", serviceId)) return "electricity";
  if (toVtuSlug("tv", serviceId)) return "tv";
  if (toVtuSlug("betting", serviceId)) return "betting";
  return null;
}

/** Nigerian mobile number as VTU.ng accepts it: 080… (11 digits) or +234…. */
export function normalizePhone(input: string): string | null {
  const digits = String(input || "").replace(/[\s-]/g, "");
  if (/^0[789][01]\d{8}$/.test(digits)) return digits;
  if (/^\+?234[789][01]\d{8}$/.test(digits)) return `0${digits.replace(/^\+?234/, "")}`;
  return null;
}
