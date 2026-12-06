/**
 * AccsZone reseller API v1 client (server-only).
 * Docs: https://accszone.com/api-docs
 *
 * Every response is { success, data, meta? } or
 * { success: false, error_code, message, errors? }. Money is a string with two
 * decimals. Auth is a single X-API-Key header.
 *
 * Rate limits that shape this module:
 *   - catalogue (/categories, /listings...): 15/min for the WHOLE account, and
 *     calls made while throttled extend the wait. Never call these per page
 *     view — go through getCachedCatalogue().
 *   - account (/user/*, /orders*): 120/min.
 *   - /purchase: unlimited, idempotent on client_reference.
 */

import { getSupabaseAdminClient, isMissingTableError } from "@/lib/supabaseServer";
import { effectiveRate, type EffectiveRate, type RateFields } from "@/lib/fxRate";

const BASE_URL =
  process.env.ACCSZONE_BASE_URL?.replace(/\/$/, "") || "https://accszone.com/api/v1";

/**
 * Netlify kills a Next.js API route after 10s by default (26s if support raises
 * it). Every timeout here is sized so the route can still answer inside that
 * window; raise them with the env vars only if the site's limit was raised.
 */
const REQUEST_TIMEOUT_MS = Number(process.env.ACCSZONE_TIMEOUT_MS || "8000");
/**
 * A purchase timeout is "outcome unknown", not failure: the order is held as
 * processing and replayed later with the same client_reference.
 */
export const PURCHASE_TIMEOUT_MS = Number(process.env.ACCSZONE_PURCHASE_TIMEOUT_MS || "7000");

export class AccsZoneError extends Error {
  status: number;
  code?: string;
  payload?: unknown;
  retryAfter?: number;
  /** True when we cannot tell whether the request took effect (timeout, network, 502-504). */
  unknownOutcome: boolean;

  constructor(
    message: string,
    opts: {
      status?: number;
      code?: string;
      payload?: unknown;
      retryAfter?: number;
      unknownOutcome?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "AccsZoneError";
    this.status = opts.status ?? 500;
    this.code = opts.code;
    this.payload = opts.payload;
    this.retryAfter = opts.retryAfter;
    this.unknownOutcome = Boolean(opts.unknownOutcome);
  }
}

function requireKey() {
  const key = process.env.ACCSZONE_API_KEY?.trim();
  if (!key) {
    throw new AccsZoneError("Bulk accounts are not configured. Set ACCSZONE_API_KEY.", {
      status: 503,
      code: "not_configured",
    });
  }
  return key;
}

export function isAccsZoneConfigured() {
  return Boolean(process.env.ACCSZONE_API_KEY?.trim());
}

type Envelope<T> = {
  success: boolean;
  data?: T;
  meta?: PageMeta;
  message?: string;
  error_code?: string;
  errors?: Record<string, string[]>;
  [k: string]: unknown;
};

export type PageMeta = {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
};

async function request<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {},
): Promise<{ data: T; meta?: PageMeta; raw: Envelope<T>; status: number }> {
  const key = requireKey();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: init.method || "GET",
      headers: {
        "X-API-Key": key,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    const timedOut =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AccsZoneError(
      timedOut ? "AccsZone did not respond in time" : "Could not reach AccsZone",
      { status: 504, code: timedOut ? "timeout" : "network_error", unknownOutcome: true },
    );
  }

  let json: Envelope<T> | null = null;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    json = null;
  }

  if (!res.ok || !json?.success) {
    const retryAfter = Number(res.headers.get("retry-after")) || undefined;
    const requestId = res.headers.get("x-request-id");
    const code =
      json?.error_code ||
      (res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : undefined) ||
      (res.status === 429 ? "rate_limited" : undefined);
    if (requestId) {
      console.warn(`[accszone] ${path} -> ${res.status} ${code || ""} (X-Request-Id ${requestId})`);
    }
    throw new AccsZoneError(json?.message || `AccsZone request failed (${res.status})`, {
      status: res.status,
      code,
      payload: json,
      retryAfter,
      // Gateway errors may sit in front of a purchase that went through.
      unknownOutcome: res.status === 502 || res.status === 503 || res.status === 504 || !json,
    });
  }

  return { data: json.data as T, meta: json.meta, raw: json, status: res.status };
}

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */

export type AzCategory = { id: number; title: string; slug: string; image?: string | null };
export type AzSubcategory = { id: number; title: string; slug: string };
export type AzListing = {
  id: number;
  title: string;
  slug: string;
  price: string;
  available_stock: number;
  sold: number;
  sort_key: number;
  category: { id: number; title: string; slug: string } | null;
  subcategory: { id: number; title: string; slug: string } | null;
  description?: string;
  supplier?: { name: string } | null;
};
export type AzPurchase = {
  order_id: number;
  listing: string;
  quantity: number;
  amount: string;
  discount: string;
  new_balance: string;
  accounts: string[];
  purchased_at: string;
  replayed?: boolean;
};
export type AzOrder = {
  id: number;
  listing: string;
  category: string;
  subcategory: string;
  quantity: number;
  amount: string;
  discount: string;
  is_refund: boolean;
  purchased_at: string;
  accounts?: string[];
};
export type AzProfile = {
  id: number;
  name: string | null;
  lname: string | null;
  email: string;
  balance: string;
  country: string | null;
  member_since: string | null;
};

/* ------------------------------------------------------------------ */
/*  Raw endpoints                                                       */
/* ------------------------------------------------------------------ */

export async function getProviderBalance(opts: { timeoutMs?: number } = {}): Promise<number> {
  const { data } = await request<{ balance: string }>("/user/balance", { timeoutMs: opts.timeoutMs });
  return Number(data.balance);
}

export async function getProviderProfile(): Promise<AzProfile> {
  const { data } = await request<AzProfile>("/user/profile");
  return data;
}

async function fetchAllCategories(): Promise<AzCategory[]> {
  const out: AzCategory[] = [];
  for (let page = 1; page <= 10; page++) {
    const { data, meta } = await request<AzCategory[]>(`/categories?per_page=100&page=${page}`);
    out.push(...(data || []));
    if (!meta || meta.current_page >= meta.last_page) break;
  }
  return out;
}

async function fetchSubcategories(categoryId: number): Promise<AzSubcategory[]> {
  const out: AzSubcategory[] = [];
  for (let page = 1; page <= 5; page++) {
    const { data, meta } = await request<{ subcategories: AzSubcategory[] }>(
      `/categories/${categoryId}/subcategories?per_page=100&page=${page}`,
    );
    out.push(...(data?.subcategories || []));
    if (!meta || meta.current_page >= meta.last_page) break;
  }
  return out;
}

export type ListingQuery = {
  categoryId?: number;
  subcategoryId?: number;
  search?: string;
};

/** Up to `maxPages` x 100 listings. Each page is one catalogue call — keep this small. */
async function fetchListings(q: ListingQuery, maxPages = 5): Promise<AzListing[]> {
  const out: AzListing[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({ per_page: "100", page: String(page) });
    if (q.categoryId) params.set("category_id", String(q.categoryId));
    if (q.subcategoryId) params.set("subcategory_id", String(q.subcategoryId));
    if (q.search) params.set("search", q.search);
    const { data, meta } = await request<AzListing[]>(`/listings?${params}`);
    out.push(...(data || []));
    if (!meta || meta.current_page >= meta.last_page) break;
  }
  return out;
}

async function fetchListing(slug: string): Promise<AzListing> {
  const { data } = await request<AzListing>(`/listings/${encodeURIComponent(slug)}`);
  return data;
}

export async function purchase(input: {
  adId: number;
  quantity: number;
  clientReference: string;
}): Promise<AzPurchase & { httpStatus: number }> {
  const { data, raw, status } = await request<AzPurchase>("/purchase", {
    method: "POST",
    body: {
      ad_id: input.adId,
      quantity: input.quantity,
      client_reference: input.clientReference,
    },
    timeoutMs: PURCHASE_TIMEOUT_MS,
  });
  return { ...data, replayed: Boolean(data?.replayed ?? raw.replayed), httpStatus: status };
}

export async function getProviderOrders(page = 1, perPage = 50) {
  return request<AzOrder[]>(`/orders?page=${page}&per_page=${Math.min(perPage, 50)}`);
}

/* ------------------------------------------------------------------ */
/*  Catalogue cache (shared across serverless instances via Supabase)  */
/* ------------------------------------------------------------------ */

const CATEGORY_TTL_MS = 30 * 60_000;
const LISTING_TTL_MS = 5 * 60_000;

/** Short-lived per-instance layer in front of the table, to skip the DB round trip on bursts. */
const memo = new Map<string, { at: number; payload: unknown }>();
const MEMO_MS = 30_000;

async function getCachedCatalogue<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < Math.min(MEMO_MS, ttlMs)) return hit.payload as T;

  const admin = getSupabaseAdminClient();
  let stale: T | null = null;
  try {
    const { data, error } = await admin
      .from("bulk_catalogue_cache")
      .select("payload, fetched_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (error && !isMissingTableError(error)) {
      console.warn("[accszone] cache read failed", error.message);
    }
    if (data) {
      const age = Date.now() - new Date(data.fetched_at).getTime();
      if (age < ttlMs) {
        memo.set(key, { at: Date.now(), payload: data.payload });
        return data.payload as T;
      }
      stale = data.payload as T;
    }
  } catch (err) {
    console.warn("[accszone] cache read threw", err);
  }

  try {
    const fresh = await fetcher();
    memo.set(key, { at: Date.now(), payload: fresh });
    const { error } = await admin
      .from("bulk_catalogue_cache")
      .upsert({ cache_key: key, payload: fresh as unknown as object, fetched_at: new Date().toISOString() });
    if (error && !isMissingTableError(error)) {
      console.warn("[accszone] cache write failed", error.message);
    }
    return fresh;
  } catch (err) {
    // Rate limited or AccsZone down: an old catalogue beats an empty page.
    if (stale !== null) {
      console.warn(`[accszone] serving stale ${key}:`, (err as Error).message);
      return stale;
    }
    throw err;
  }
}

export function getCategories() {
  return getCachedCatalogue("categories", CATEGORY_TTL_MS, fetchAllCategories);
}

export function getSubcategories(categoryId: number) {
  return getCachedCatalogue(`subcategories:${categoryId}`, CATEGORY_TTL_MS, () =>
    fetchSubcategories(categoryId),
  );
}

export function normalizeSearch(raw: string | null | undefined) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .slice(0, 60);
}

export function getListings(q: ListingQuery) {
  const search = normalizeSearch(q.search);
  const key = `listings:c${q.categoryId || 0}:s${q.subcategoryId || 0}:q${search}`;
  return getCachedCatalogue(key, LISTING_TTL_MS, () =>
    fetchListings({ ...q, search: search || undefined }, search ? 2 : 5),
  );
}

export function getListing(slug: string) {
  return getCachedCatalogue(`listing:${slug}`, LISTING_TTL_MS, () => fetchListing(slug));
}

/* ------------------------------------------------------------------ */
/*  Settings + pricing                                                  */
/* ------------------------------------------------------------------ */

export type BulkSettings = {
  enabled: boolean;
  /** The rate prices actually use: the live rate in auto mode, else the manual one. */
  usd_ngn_rate: number;
  rate_source: EffectiveRate["source"];
  markup_percent: number;
  flat_fee_ngn: number;
  min_price_ngn: number;
  hidden_category_ids: number[];
};

function envDefaults(): BulkSettings {
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };
  return {
    enabled: true,
    usd_ngn_rate: num(process.env.ACCSZONE_USD_NGN_RATE, 1600) || 1600,
    rate_source: "manual",
    markup_percent: num(process.env.ACCSZONE_MARKUP_PERCENT, 40),
    flat_fee_ngn: num(process.env.ACCSZONE_FLAT_FEE_NGN, 0),
    min_price_ngn: 0,
    hidden_category_ids: [],
  };
}

let settingsMemo: { at: number; value: BulkSettings } | null = null;

export async function getBulkSettings(opts: { fresh?: boolean } = {}): Promise<BulkSettings> {
  if (!opts.fresh && settingsMemo && Date.now() - settingsMemo.at < 30_000) {
    return settingsMemo.value;
  }
  const fallback = envDefaults();
  try {
    // select("*") on purpose: a column added by a later migration that hasn't
    // been run yet must not make this fail and drop back to env defaults.
    const { data, error } = await getSupabaseAdminClient()
      .from("bulk_account_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return fallback;
    const rate = effectiveRate(data as RateFields, fallback.usd_ngn_rate);
    const value: BulkSettings = {
      enabled: Boolean(data.enabled),
      usd_ngn_rate: rate.rate,
      rate_source: rate.source,
      markup_percent: Number(data.markup_percent) || 0,
      flat_fee_ngn: Number(data.flat_fee_ngn) || 0,
      min_price_ngn: Number(data.min_price_ngn) || 0,
      hidden_category_ids: (data.hidden_category_ids as number[] | null) || [],
    };
    settingsMemo = { at: Date.now(), value };
    return value;
  } catch {
    return fallback;
  }
}

/**
 * Naira price of ONE account. The single source of truth for both what the UI
 * shows and what the wallet is charged — never compute it anywhere else.
 */
export function unitPriceNgn(usd: number | string, s: BulkSettings): number {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const raw = Math.ceil(n * s.usd_ngn_rate * (1 + s.markup_percent / 100));
  return Math.max(raw, Math.ceil(s.min_price_ngn));
}

/** Wallet charge for an order: unit price x quantity, plus the per-order flat fee. */
export function orderTotalNgn(usd: number | string, quantity: number, s: BulkSettings): number {
  return unitPriceNgn(usd, s) * quantity + Math.ceil(s.flat_fee_ngn);
}

/** Customer-safe listing: naira price only, no cost price or supplier. */
export function toPublicListing(l: AzListing, s: BulkSettings) {
  return {
    id: l.id,
    slug: l.slug,
    title: l.title,
    price_ngn: unitPriceNgn(l.price, s),
    available_stock: Number(l.available_stock) || 0,
    sold: Number(l.sold) || 0,
    category: l.category ? { id: l.category.id, title: l.category.title } : null,
    subcategory: l.subcategory ? { id: l.subcategory.id, title: l.subcategory.title } : null,
  };
}

export type PublicListing = ReturnType<typeof toPublicListing>;

/** AccsZone descriptions are HTML from a third party. Hand the browser plain text only. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
