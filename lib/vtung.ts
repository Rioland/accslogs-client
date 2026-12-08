/**
 * VTU.ng API client (server-only). Replaces the retired eBills Africa API.
 *
 * Docs: https://developer.vtu.ng/docs · https://vtu.ng/api
 * Live: https://api.vtu.ng/v1 · Sandbox: https://sandbox.vtu.ng/v1
 *
 * Env:
 *   VTUNG_API_KEY         secret key, vtu_sk_live_… (or vtu_sk_test_… for sandbox)
 *   VTUNG_WEBHOOK_SECRET  webhook signing secret from VTU.ng → Profile → Developer
 *   VTUNG_BASE_URL        optional override; otherwise picked from the key prefix
 *
 * Every purchase carries an Idempotency-Key (we use the bill_payments
 * request_id, a UUID). Retrying with the same key replays the original
 * transaction instead of charging twice, and the key can be looked up later.
 */

import { createHmac, timingSafeEqual } from "crypto";

const LIVE_BASE = "https://api.vtu.ng/v1";
const SANDBOX_BASE = "https://sandbox.vtu.ng/v1";
const DEFAULT_TIMEOUT_MS = 8000;

export type VtuStatus = "processing" | "completed" | "failed" | "refunded" | "cancelled";

export class VtungError extends Error {
  status: number;
  code?: string;
  payload?: unknown;
  /** True when VTU.ng rejected the request before creating a transaction. */
  notCreated: boolean;

  constructor(message: string, status: number, code?: string, payload?: unknown, notCreated = false) {
    super(message);
    this.name = "VtungError";
    this.status = status;
    this.code = code;
    this.payload = payload;
    this.notCreated = notCreated;
  }
}

function apiKey(): string | null {
  return process.env.VTUNG_API_KEY?.trim() || null;
}

export function vtungConfigured(): boolean {
  return !!apiKey();
}

export function vtungBaseUrl(): string {
  const override = process.env.VTUNG_BASE_URL?.trim().replace(/\/$/, "");
  if (override) return override;
  return apiKey()?.startsWith("vtu_sk_test_") ? SANDBOX_BASE : LIVE_BASE;
}

/* ------------------------------------------------------------------ */
/*  Transport                                                          */
/* ------------------------------------------------------------------ */

// These are refused before any transaction exists, so the wallet can be refunded
// at once. Anything else (timeouts, 5xx without our error envelope, 409 "in
// progress") might have gone through and must be looked up first.
const NOT_CREATED_CODES = new Set([
  "authentication_required",
  "authentication_failed",
  "https_required",
  "environment_mismatch",
  "ip_not_whitelisted",
  "invalid_scope",
  "secret_key_required",
  "kyc_tier_insufficient",
  "kyb_verification_required",
  "agent_tier_required",
  "account_suspended",
  "account_deactivated",
  "idempotency_key_required",
  "validation_failed",
  "insufficient_funds",
  "verification_failed",
  "meter_cannot_vend",
  "rate_limit_exceeded",
  "too_many_failed_requests",
  "key_restricted",
  "service_unavailable",
  "api_disabled",
  "sandbox_disabled",
]);

type FetchOpts = {
  method?: "GET" | "POST";
  body?: unknown;
  idempotencyKey?: string;
  timeoutMs?: number;
};

async function vtuFetch<T = unknown>(path: string, opts: FetchOpts = {}): Promise<T> {
  const key = apiKey();
  if (!key) {
    throw new VtungError("Bill payments are not configured (VTUNG_API_KEY is missing).", 503, "not_configured", null, true);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    Accept: "application/json",
  };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`${vtungBaseUrl()}${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new VtungError(
      timedOut ? "VTU.ng took too long to respond" : "Could not reach VTU.ng",
      504,
      timedOut ? "timeout" : "network_error",
    );
  }

  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 500) };
  }

  if (!res.ok) {
    const env = (data as { error?: { code?: string; message?: string } })?.error;
    const code = env?.code;
    const message =
      env?.message ||
      (data as { message?: string })?.message ||
      `VTU.ng request failed (${res.status})`;
    const notCreated = !!code && NOT_CREATED_CODES.has(code);
    throw new VtungError(message, res.status, code, data, notCreated);
  }
  return data as T;
}

/* ------------------------------------------------------------------ */
/*  Normalising responses                                              */
/* ------------------------------------------------------------------ */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Money comes as a number, a string, or { raw, formatted, currency }. */
export function moneyValue(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.-]/g, ""));
    return v.trim() && Number.isFinite(n) ? n : null;
  }
  if (isObj(v)) return moneyValue(v.raw ?? v.value ?? v.amount);
  return null;
}

/** Status comes as "completed" or { value: "completed", is_final: true }. */
function statusValue(v: unknown): VtuStatus | null {
  const s = String(isObj(v) ? (v.value ?? "") : (v ?? "")).toLowerCase();
  return s === "processing" || s === "completed" || s === "failed" || s === "refunded" || s === "cancelled"
    ? s
    : s === "pending" || s === "queued" || s === "initiated"
      ? "processing"
      : s === "successful" || s === "success" || s === "delivered"
        ? "completed"
        : s === "reversed"
          ? "refunded"
          : null;
}

export type VtuTransaction = {
  id: string | null;
  reference: string | null;
  idempotencyKey: string | null;
  status: VtuStatus | null;
  amount: number | null;
  netAmount: number | null;
  fee: number | null;
  description: string | null;
  metadata: Obj;
  /** The transaction object exactly as VTU.ng sent it, for the audit trail. */
  raw: Obj;
};

/** Find the transaction object in a purchase, lookup or webhook response. */
export function pickTransaction(payload: unknown): Obj | null {
  if (!isObj(payload)) return null;
  if (isObj(payload.transaction)) return payload.transaction;
  const data = payload.data;
  if (isObj(data)) {
    if (isObj(data.transaction)) return data.transaction;
    if (isObj(data.object)) return data.object;
    if (data.reference || data.status) return data;
  }
  if (payload.reference && payload.status) return payload;
  return null;
}

export function normalizeTransaction(payload: unknown): VtuTransaction | null {
  const tx = pickTransaction(payload);
  if (!tx) return null;
  const metadata = isObj(tx.metadata) ? tx.metadata : {};
  return {
    id: tx.id != null ? String(tx.id) : null,
    reference: tx.reference != null ? String(tx.reference) : null,
    idempotencyKey: tx.idempotency_key != null ? String(tx.idempotency_key) : null,
    status: statusValue(tx.status),
    amount: moneyValue(tx.amount),
    netAmount: moneyValue(tx.net_amount),
    fee: moneyValue(tx.fee),
    description: tx.description != null ? String(tx.description) : null,
    metadata,
    raw: tx,
  };
}

/** A short reason for a failed order, if VTU.ng gave one. */
export function failureReason(tx: VtuTransaction): string {
  const m = tx.metadata;
  const r = m.failure_reason ?? m.reason ?? m.error ?? m.message ?? tx.raw.failure_reason ?? tx.raw.reason;
  const label = tx.status === "cancelled" ? "cancelled" : tx.status === "refunded" ? "refunded" : "failed";
  return r ? String(r).slice(0, 300) : `The provider ${label} this order`;
}

/* ------------------------------------------------------------------ */
/*  Deliverables: electricity tokens and recharge PINs                 */
/* ------------------------------------------------------------------ */

export type Epin = { amount?: string | null; pin?: string | null; serial?: string | null; instruction?: string | null };

export type EpinPack = {
  id: string | null;
  network: string | null;
  denomination: number | null;
  pieces: number | null;
  /** Inline image of the printable card sheet (data: URI), when sent. */
  image: string | null;
  hasDownload: boolean;
};

export function extractElectricity(tx: VtuTransaction | null): { token: string | null; units: string | null } {
  if (!tx) return { token: null, units: null };
  const m = tx.metadata;
  const token = m.electricity_token ?? m.token ?? tx.raw.token ?? null;
  const units = m.electricity_units ?? m.units ?? tx.raw.units ?? null;
  return {
    token: token != null && String(token).trim() ? String(token) : null,
    units: units != null && String(units).trim() ? String(units) : null,
  };
}

function epinCards(source: unknown): Obj[] {
  if (!isObj(source)) return [];
  const meta = isObj(source.metadata) ? source.metadata : {};
  const cards = source.epin_cards ?? meta.epin_cards;
  return Array.isArray(cards) ? cards.filter(isObj) : [];
}

const PIN_KEYS = ["pin", "pin_code", "pin_number", "code", "voucher", "voucher_code"];
const SERIAL_KEYS = ["serial", "serial_number", "sn", "serial_no"];
const firstKey = (o: Obj, keys: string[]) => {
  for (const k of keys) if (o[k] != null && String(o[k]).trim()) return String(o[k]).trim();
  return null;
};

/** Individual PINs inside each card, wherever VTU.ng nests them. */
function pinsFromCard(card: Obj): Epin[] {
  const out: Epin[] = [];
  const denom = card.denomination != null ? String(card.denomination) : null;
  const visit = (v: unknown, depth: number) => {
    if (depth > 3) return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
    if (!isObj(v)) return;
    const pin = firstKey(v, PIN_KEYS);
    if (pin && v !== card) {
      out.push({
        pin,
        serial: firstKey(v, SERIAL_KEYS),
        amount: v.denomination != null ? String(v.denomination) : v.amount != null ? String(v.amount) : denom,
        instruction: v.instruction != null ? String(v.instruction) : null,
      });
      return;
    }
    for (const [k, child] of Object.entries(v)) {
      if (k === "image_url" || k === "download_url") continue;
      if (Array.isArray(child) || isObj(child)) visit(child, depth + 1);
    }
  };
  visit(card, 0);
  return out;
}

/**
 * Recharge PINs from a stored provider response. Handles VTU.ng transactions
 * and orders bought through eBills before the move (data.epins).
 */
export function extractEpins(stored: unknown): Epin[] {
  const legacy = isObj(stored) && isObj(stored.data) ? stored.data.epins : null;
  if (Array.isArray(legacy)) {
    return legacy.filter(isObj).map((p) => ({
      amount: p.amount != null ? String(p.amount) : null,
      pin: p.pin != null ? String(p.pin) : null,
      serial: p.serial != null ? String(p.serial) : null,
      instruction: p.instruction != null ? String(p.instruction) : null,
    }));
  }
  return epinCards(stored).flatMap(pinsFromCard);
}

/** The printable ePIN packs VTU.ng returns (image and download per pack). */
export function extractEpinPacks(stored: unknown): EpinPack[] {
  return epinCards(stored).map((c) => {
    const image = typeof c.image_url === "string" && c.image_url.startsWith("data:image/") ? c.image_url : null;
    return {
      id: c.id != null ? String(c.id) : null,
      network: c.network != null ? String(c.network) : null,
      denomination: moneyValue(c.denomination),
      pieces: moneyValue(c.pieces_count),
      image,
      hasDownload: typeof c.download_url === "string" && !!c.download_url,
    };
  });
}

/** download_url of one ePIN pack, only when it points at VTU.ng itself. */
export function epinPackDownloadUrl(stored: unknown, packId: string): string | null {
  const card = epinCards(stored).find((c) => String(c.id) === packId);
  const url = typeof card?.download_url === "string" ? card.download_url : null;
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "vtu.ng" || u.hostname.endsWith(".vtu.ng")) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Fetch a pack's file with our key (never exposed to the browser). */
export async function downloadEpinPack(url: string): Promise<Response> {
  const key = apiKey();
  if (!key) throw new VtungError("Bill payments are not configured.", 503, "not_configured");
  return fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    cache: "no-store",
  });
}

/* ------------------------------------------------------------------ */
/*  Catalogue: data plans and cable packages                           */
/* ------------------------------------------------------------------ */

export type VtuPlan = { code: string; name: string; amount: number; fixedPrice: boolean };

const PLAN_TTL_MS = 10 * 60 * 1000;
const planCache = new Map<string, { at: number; plans: VtuPlan[] }>();

function listFrom(payload: unknown): Obj[] {
  if (Array.isArray(payload)) return payload.filter(isObj);
  if (!isObj(payload)) return [];
  for (const k of ["data", "plans", "packages", "variations", "items"]) {
    const v = payload[k];
    if (Array.isArray(v)) return v.filter(isObj);
    if (isObj(v)) {
      const inner = listFrom(v);
      if (inner.length) return inner;
    }
  }
  return [];
}

function toPlans(payload: unknown): VtuPlan[] {
  return listFrom(payload)
    .map((p) => ({
      code: String(p.variation_code ?? p.code ?? ""),
      name: String(p.name ?? p.plan ?? p.variation_code ?? ""),
      amount: moneyValue(p.amount ?? p.price) ?? NaN,
      fixedPrice: p.fixed_price !== false,
      available: p.available !== false && p.is_available !== false && p.status !== "unavailable",
    }))
    .filter((p) => p.code && p.available && Number.isFinite(p.amount) && p.amount > 0)
    .map((p) => ({ code: p.code, name: p.name, amount: p.amount, fixedPrice: p.fixedPrice }));
}

async function cachedPlans(cacheKey: string, path: string): Promise<VtuPlan[]> {
  const hit = planCache.get(cacheKey);
  if (hit && Date.now() - hit.at < PLAN_TTL_MS) return hit.plans;
  const plans = toPlans(await vtuFetch(path));
  planCache.set(cacheKey, { at: Date.now(), plans });
  return plans;
}

export function getDataPlans(network: string): Promise<VtuPlan[]> {
  return cachedPlans(`data:${network}`, `/bills/data-plans?network=${encodeURIComponent(network)}`);
}

export function getCablePackages(provider: string): Promise<VtuPlan[]> {
  return cachedPlans(`tv:${provider}`, `/bills/cable-packages?provider=${encodeURIComponent(provider)}`);
}

/** Look a plan up by code; refreshes the cache once if it is not there. */
export async function findPlan(kind: "data" | "tv", slug: string, code: string): Promise<VtuPlan | null> {
  const load = kind === "data" ? getDataPlans : getCablePackages;
  let plan = (await load(slug)).find((p) => p.code === code) ?? null;
  if (!plan) {
    planCache.delete(`${kind}:${slug}`);
    plan = (await load(slug)).find((p) => p.code === code) ?? null;
  }
  return plan;
}

/* ------------------------------------------------------------------ */
/*  Verification                                                       */
/* ------------------------------------------------------------------ */

export type Verified = {
  customer_name: string | null;
  address?: string | null;
  minimum_amount?: number | null;
  current_bouquet?: string | null;
  renewal_amount?: number | null;
  due_date?: string | null;
};

function verifiedFrom(payload: unknown): Verified {
  const p = isObj(payload) ? payload : {};
  const v = [p.verification, p.validation, p.data, p.customer].find(isObj) ?? p;
  const name = v.customer_name ?? v.name ?? v.account_name ?? v.customerName ?? v.full_name ?? null;
  return {
    customer_name: name != null && String(name).trim() ? String(name).trim() : null,
    address: v.address != null ? String(v.address) : null,
    minimum_amount: moneyValue(v.minimum_purchase_amount),
    current_bouquet: v.current_bouquet != null ? String(v.current_bouquet) : null,
    renewal_amount: moneyValue(v.renewal_amount),
    due_date: v.due_date != null ? String(v.due_date) : null,
  };
}

export async function verifyMeter(input: { disco_slug: string; meter_number: string; meter_type: string }) {
  return verifiedFrom(await vtuFetch("/bills/electricity/verify-meter", { method: "POST", body: input }));
}

export async function verifySmartcard(input: { provider: string; smartcard_number: string }) {
  return verifiedFrom(await vtuFetch("/bills/cable-tv/verify-smartcard", { method: "POST", body: input }));
}

export async function verifyBetAccount(input: { provider: string; account_id: string }) {
  return verifiedFrom(await vtuFetch("/bills/bet-funding/verify-account", { method: "POST", body: input }));
}

/* ------------------------------------------------------------------ */
/*  Purchases (Idempotency-Key required)                               */
/* ------------------------------------------------------------------ */

export type PurchaseRequest =
  | { kind: "airtime"; network: string; phone: string; amount: number }
  | { kind: "data"; network: string; phone: string; variation_code: string }
  | { kind: "electricity"; disco_slug: string; meter_number: string; meter_type: string; amount: number }
  | { kind: "tv"; provider: string; smartcard_number: string; variation_code: string; amount: number; quantity: number }
  | { kind: "betting"; provider: string; account_id: string; amount: number }
  | { kind: "epins"; network: string; denomination: number; quantity: number };

const PURCHASE_PATHS: Record<PurchaseRequest["kind"], string> = {
  airtime: "/bills/airtime",
  data: "/bills/data",
  electricity: "/bills/electricity",
  tv: "/bills/cable-tv",
  betting: "/bills/bet-funding",
  epins: "/bills/epin",
};

export async function purchase(
  req: PurchaseRequest,
  idempotencyKey: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<VtuTransaction> {
  const { kind, ...body } = req;
  const payload = await vtuFetch(PURCHASE_PATHS[kind], {
    method: "POST",
    body: kind === "tv" ? { ...body, subscription_type: "change" } : body,
    idempotencyKey,
    timeoutMs,
  });
  const tx = normalizeTransaction(payload);
  if (!tx) {
    // 2xx without a transaction: it may still exist, so this is not a refund.
    throw new VtungError("VTU.ng returned an unexpected response", 502, "bad_response", payload, false);
  }
  return tx;
}

/* ------------------------------------------------------------------ */
/*  Transaction lookup                                                 */
/* ------------------------------------------------------------------ */

/**
 * Look a transaction up by its VTU.ng reference, or by our Idempotency-Key.
 * Returns null on 404, which for a key means VTU.ng never created it.
 */
export async function getTransaction(
  id: { reference?: string | null; idempotencyKey?: string | null },
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<VtuTransaction | null> {
  const path = id.reference
    ? `/transactions/${encodeURIComponent(id.reference)}`
    : id.idempotencyKey
      ? `/transactions/${encodeURIComponent(id.idempotencyKey)}?type=bill_payment`
      : null;
  if (!path) return null;
  try {
    const tx = normalizeTransaction(await vtuFetch(path, { timeoutMs }));
    if (!tx) throw new VtungError("VTU.ng returned an unexpected response", 502, "bad_response");
    return tx;
  } catch (err) {
    if (err instanceof VtungError && err.status === 404) return null;
    throw err;
  }
}

export async function getWalletBalance(): Promise<{ balance: number | null; withdrawable: number | null }> {
  const p = await vtuFetch<Obj>("/wallet");
  const w = [p.wallet, p.data].find(isObj) ?? p;
  return { balance: moneyValue(w.balance), withdrawable: moneyValue(w.withdrawable_balance) };
}

/* ------------------------------------------------------------------ */
/*  Webhooks                                                           */
/* ------------------------------------------------------------------ */

/**
 * Check X-VTU-Signature-256 ("sha256=<hex HMAC-SHA256 of the raw body>").
 * Must be given the exact bytes received.
 */
export function verifyVtungWebhookSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.VTUNG_WEBHOOK_SECRET?.trim();
  if (!secret || !header) return false;
  const provided = header.trim().replace(/^sha256=/i, "");
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(provided.toLowerCase());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Customer-safe message for an error that happened while talking to VTU.ng. */
export function customerMessage(err: VtungError): string {
  switch (err.code) {
    case "validation_failed":
    case "verification_failed":
    case "meter_cannot_vend":
      return err.message;
    case "rate_limit_exceeded":
    case "too_many_failed_requests":
    case "key_restricted":
    case "polling_too_frequent":
      return "Too many requests right now. Please try again in a minute.";
    case "timeout":
    case "network_error":
      return "The provider is not responding right now. Please try again shortly.";
    default:
      // Our float, key, KYC tier or the provider being down: not the customer's problem.
      return "This service is temporarily unavailable. Please try again later.";
  }
}

/** Codes that mean something on our side needs fixing (logged loudly). */
export function isOperatorProblem(err: VtungError): boolean {
  return [
    "not_configured",
    "insufficient_funds",
    "authentication_required",
    "authentication_failed",
    "environment_mismatch",
    "ip_not_whitelisted",
    "invalid_scope",
    "secret_key_required",
    "kyc_tier_insufficient",
    "kyb_verification_required",
    "agent_tier_required",
    "account_suspended",
    "account_deactivated",
    "api_disabled",
  ].includes(err.code || "");
}
