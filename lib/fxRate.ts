/**
 * Live USD -> NGN rate for Bulk Accounts pricing.
 *
 * Source: the open currency API by Fawaz Ahmed (public domain, no key, daily
 * global market rates), served from jsDelivr with a Cloudflare Pages mirror as
 * backup. Same file is mirrored in admin_acclogs/lib/fxRate.ts — keep in step.
 */

const FEEDS = [
  { name: "currency-api (jsDelivr)", url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json" },
  { name: "currency-api (mirror)", url: "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json" },
];

/** Prices fall back to the manual rate when the last good live rate is older than this. */
export const AUTO_RATE_MAX_AGE_MS = 48 * 60 * 60_000;
/** The reconcile job refreshes the live rate when the last attempt is older than this. */
export const AUTO_RATE_REFRESH_MS = 3 * 60 * 60_000;
/** A feed whose own date is older than this is treated as broken. */
const FEED_MAX_AGE_DAYS = 3;
/** Reject a new rate that moves more than this from the last one — likely bad data. */
const MAX_JUMP = 0.25;
const SANE_MIN = 300;
const SANE_MAX = 10_000;

export type RateMode = "auto" | "manual";

export type RateFields = {
  rate_mode?: string | null;
  usd_ngn_rate?: number | string | null;
  auto_rate?: number | string | null;
  auto_rate_fetched_at?: string | null;
};

export type EffectiveRate = {
  rate: number;
  /** auto: live rate in use. fallback: auto mode, but live rate missing/stale. manual: manual mode. */
  source: "auto" | "fallback" | "manual";
};

/** The one rule for which naira rate prices use. */
export function effectiveRate(s: RateFields, defaultRate = 1600, now = Date.now()): EffectiveRate {
  const manual = Number(s.usd_ngn_rate) > 0 ? Number(s.usd_ngn_rate) : defaultRate;
  if (s.rate_mode !== "auto") return { rate: manual, source: "manual" };
  const live = Number(s.auto_rate);
  const at = s.auto_rate_fetched_at ? Date.parse(s.auto_rate_fetched_at) : NaN;
  if (live > 0 && Number.isFinite(at) && now - at <= AUTO_RATE_MAX_AGE_MS) {
    return { rate: live, source: "auto" };
  }
  return { rate: manual, source: "fallback" };
}

export type LiveRate = { rate: number; date: string; source: string };

/**
 * Fetch today's rate, trying each feed in turn. Throws with a readable reason
 * if none gives a sane, recent number. `previous` guards against bad jumps.
 */
export async function fetchUsdNgn(
  opts: { previous?: number | null; timeoutMs?: number; now?: number } = {},
): Promise<LiveRate> {
  const now = opts.now ?? Date.now();
  const problems: string[] = [];
  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 3000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { date?: string; usd?: { ngn?: number } };
      const rate = Number(body?.usd?.ngn);
      const date = String(body?.date || "");
      if (!Number.isFinite(rate) || rate < SANE_MIN || rate > SANE_MAX) {
        throw new Error(`implausible rate ${body?.usd?.ngn}`);
      }
      const dated = Date.parse(`${date}T00:00:00Z`);
      if (!Number.isFinite(dated) || now - dated > FEED_MAX_AGE_DAYS * 24 * 60 * 60_000) {
        throw new Error(`feed is out of date (${date || "no date"})`);
      }
      const prev = Number(opts.previous);
      if (prev > 0 && Math.abs(rate - prev) / prev > MAX_JUMP) {
        throw new Error(
          `rate moved from ₦${prev.toFixed(2)} to ₦${rate.toFixed(2)} (over ${MAX_JUMP * 100}%) — not applied; check and set it manually if real`,
        );
      }
      return { rate: Math.round(rate * 10_000) / 10_000, date, source: feed.name };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === "TimeoutError" ? "timed out" : err instanceof Error ? err.message : String(err);
      problems.push(`${feed.name}: ${reason}`);
      // A suspicious jump is the same data on every mirror — no point asking again.
      if (reason.includes("not applied")) break;
    }
  }
  throw new Error(problems.join("; "));
}
