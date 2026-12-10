// Korapay integration. Server-only: this module reads the merchant secret key,
// so it must never be imported from a client component. It was previously named
// KorapayServerActions.ts and imported by app/ad-funds/page.tsx ("use client"),
// which shipped the live key to the browser. Callers now go through
// app/api/korapay/virtual-account.

import { getSupabaseAdminClient } from "./supabaseServer";

/**
 * Read an env var at request time. The name is passed in as a variable on
 * purpose: Next.js inlines `process.env.NEXT_PUBLIC_*` at build time, so a key
 * changed in Netlify would otherwise keep the old value until the next build.
 * Also strips the usual copy-paste damage (spaces, wrapping quotes), which
 * Korapay rejects as "invalid authorization key".
 */
function readEnv(name: string): string | null {
  const raw = process.env[name];
  if (!raw) return null;
  const value = raw.trim().replace(/^['"]+|['"]+$/g, "").trim();
  return value || null;
}

function requireEnv(name: string): string {
  const value = readEnv(name);
  if (!value) throw new Error(`Missing env: ${name}`);
  return value;
}

/** Read lazily so a missing variable fails on request, not at build time. */
export function getKorapaySecretKey(): string {
  return requireEnv("KORAPAY_SECRET_KEY");
}

export type KorapayMode = "live" | "test";

function keyMode(key: string): KorapayMode | null {
  if (/^(pk|sk)_live_/.test(key)) return "live";
  if (/^(pk|sk)_test_/.test(key)) return "test";
  return null;
}

export type KorapayCheckoutConfig =
  | { ok: true; publicKey: string; mode: KorapayMode }
  | { ok: false; code: string; reason: string };

/**
 * The public key for Korapay Checkout, read at request time, plus the checks
 * that stop a customer paying when we could not credit them afterwards:
 *   - the checkout key must be a public key (never send anything else to a
 *     browser — a secret key pasted into the wrong variable would leak);
 *   - a secret key must exist, because confirming the payment needs it;
 *   - both keys must be from the same mode. A live payment cannot be verified
 *     with a test secret key (or vice versa), so the customer would be charged
 *     and never credited.
 */
export function getKorapayCheckoutConfig(): KorapayCheckoutConfig {
  const publicKey =
    readEnv("NEXT_PUBLIC_KORAPAY_PUBLIC_KEY") ?? readEnv("KORAPAY_PUBLIC_KEY");
  const secretKey = readEnv("KORAPAY_SECRET_KEY");

  if (!publicKey) {
    return {
      ok: false,
      code: "public_key_missing",
      reason: "NEXT_PUBLIC_KORAPAY_PUBLIC_KEY is not set",
    };
  }
  if (!publicKey.startsWith("pk_")) {
    return {
      ok: false,
      code: "public_key_invalid",
      reason:
        "NEXT_PUBLIC_KORAPAY_PUBLIC_KEY is not a public key (it must start with pk_live_ or pk_test_)",
    };
  }
  if (!secretKey) {
    return {
      ok: false,
      code: "secret_key_missing",
      reason: "KORAPAY_SECRET_KEY is not set",
    };
  }
  if (!secretKey.startsWith("sk_")) {
    return {
      ok: false,
      code: "secret_key_invalid",
      reason:
        "KORAPAY_SECRET_KEY is not a secret key (it must start with sk_live_ or sk_test_)",
    };
  }

  const publicMode = keyMode(publicKey);
  const secretMode = keyMode(secretKey);
  if (publicMode && secretMode && publicMode !== secretMode) {
    return {
      ok: false,
      code: "mode_mismatch",
      reason: `the public key is a ${publicMode} key but the secret key is a ${secretMode} key`,
    };
  }

  return { ok: true, publicKey, mode: publicMode ?? secretMode ?? "live" };
}

export class KorapayApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "KorapayApiError";
  }
}

export type KorapayCharge = {
  reference: string;
  /** success | processing | pending | failed */
  status: string;
  amount: number;
  currency: string;
  raw: Record<string, unknown>;
};

/**
 * Ask Korapay what actually happened to a charge. Returns null when Korapay
 * has no charge with this reference. Throws KorapayApiError when Korapay can't
 * be asked (bad key, IP not allowed, outage) so the caller never mistakes
 * "couldn't check" for "not paid".
 */
export async function verifyKorapayCharge(
  reference: string,
): Promise<KorapayCharge | null> {
  const response = await fetch(
    `${KORAPAY_BASE_URL}/charges/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${getKorapaySecretKey()}` },
      cache: "no-store",
    },
  );

  const json = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    error?: string;
    data?: Record<string, unknown> | null;
  } | null;

  if (response.status === 404) return null;

  if (!response.ok || !json?.status || !json.data) {
    throw new KorapayApiError(
      json?.message || `Korapay responded with HTTP ${response.status}`,
      response.status,
      json?.error ?? null,
    );
  }

  const data = json.data;
  return {
    reference: String(data.reference ?? ""),
    status: String(data.status ?? "").toLowerCase(),
    amount: Number(data.amount),
    currency: String(data.currency ?? "").toUpperCase(),
    raw: data,
  };
}

export const KORAPAY_BASE_URL =
  process.env.NEXT_PUBLIC_KORAPAY_BASE_URL ??
  "https://api.korapay.com/merchant/api/v1";

// Wema Bank; use "000" for sandbox.
const BANK_CODE = process.env.KORAPAY_BANK_CODE ?? "035";

export type KorapayDedicatedAccount = {
  accountNumber: string;
  accountBank: string;
  accountName: string;
};

interface KorapayAccountData {
  account_name: string;
  account_number: string;
  bank_code: string;
  bank_name: string;
  account_reference: string;
  unique_id: string;
  account_status: string;
  currency: string;
}

interface KorapayCreateResponse {
  status: boolean;
  message: string;
  data: KorapayAccountData;
}

/** Existing dedicated account for a user, or null if none has been created. */
export async function getVirtualAccount(
  userId: string,
): Promise<KorapayDedicatedAccount | null> {
  const supabase = getSupabaseAdminClient();
  const { data } = await supabase
    .from("user_virtual_accounts")
    .select("account_number, bank_name, account_name")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data) return null;
  return {
    accountNumber: data.account_number,
    accountBank: data.bank_name,
    accountName: data.account_name,
  };
}

/** Returns the stored dedicated account, creating one via Korapay if needed. */
export async function getOrCreateVirtualAccount(
  userId: string,
): Promise<KorapayDedicatedAccount> {
  const existing = await getVirtualAccount(userId);
  if (existing) return existing;

  const supabase = getSupabaseAdminClient();
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("account_reference, korapay_customer_id, first_name, last_name")
    .eq("id", userId)
    .single();

  if (profileError || !profile) {
    throw new Error("Profile not found");
  }

  // Legacy profiles hold a reference but no user_virtual_accounts row.
  if (profile.account_reference) {
    const fetched = await fetchAccountFromKorapay(profile.account_reference);
    if (fetched) {
      await persistAccount(userId, fetched);
      return {
        accountNumber: fetched.account_number,
        accountBank: fetched.bank_name,
        accountName: fetched.account_name,
      };
    }
  }

  const accountName = `${profile.first_name} ${profile.last_name || ""}`.trim();

  const response = await fetch(`${KORAPAY_BASE_URL}/virtual-bank-account`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getKorapaySecretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      account_reference: userId,
      account_name: accountName,
      permanent: true,
      bank_code: BANK_CODE,
      kyc: { bvn: requireEnv("KORAPAY_BVN") },
      customer: { name: accountName },
    }),
  });

  const result: KorapayCreateResponse = await response.json();

  if (!response.ok || !result.status) {
    throw new Error(result.message || "Failed to create virtual account");
  }

  const { data } = result;
  await persistAccount(userId, {
    ...data,
    account_status: data.account_status || "active",
    currency: data.currency || "NGN",
  });

  return {
    accountNumber: data.account_number,
    accountBank: data.bank_name,
    accountName: data.account_name,
  };
}

async function fetchAccountFromKorapay(
  accountReference: string,
): Promise<KorapayAccountData | null> {
  const response = await fetch(
    `${KORAPAY_BASE_URL}/virtual-bank-account/${encodeURIComponent(accountReference)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${getKorapaySecretKey()}` },
    },
  );

  const result: KorapayCreateResponse = await response.json();
  if (!response.ok || !result.status || !result.data) return null;
  return result.data;
}

async function persistAccount(
  userId: string,
  data: KorapayAccountData,
): Promise<void> {
  const supabase = getSupabaseAdminClient();

  await supabase.from("user_virtual_accounts").upsert(
    {
      user_id: userId,
      account_name: data.account_name,
      account_number: data.account_number,
      bank_code: data.bank_code,
      bank_name: data.bank_name,
      account_reference: data.account_reference,
      korapay_unique_id: data.unique_id,
      account_status: data.account_status,
      currency: data.currency,
    },
    { onConflict: "user_id" },
  );

  await supabase
    .from("profiles")
    .update({
      korapay_customer_id: data.unique_id,
      account_reference: data.account_reference,
    })
    .eq("id", userId);
}
