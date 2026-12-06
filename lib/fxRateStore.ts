import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_RATE_REFRESH_MS, fetchUsdNgn } from "@/lib/fxRate";

export type RefreshResult =
  | { status: "skipped"; reason: string }
  | { status: "updated"; rate: number; date: string; source: string }
  | { status: "failed"; error: string };

/**
 * Refresh the live rate if the shop is in auto mode and the last attempt is
 * older than AUTO_RATE_REFRESH_MS. Never throws: the caller (the reconcile job)
 * must carry on settling orders whatever happens here.
 */
export async function refreshAutoRateIfDue(admin: SupabaseClient, now = Date.now()): Promise<RefreshResult> {
  try {
    const { data, error } = await admin.from("bulk_account_settings").select("*").eq("id", 1).maybeSingle();
    if (error || !data) return { status: "skipped", reason: error?.message || "no settings row" };
    if (!("rate_mode" in data)) return { status: "skipped", reason: "auto-rate migration not applied" };
    if (data.rate_mode !== "auto") return { status: "skipped", reason: "manual mode" };

    const checked = data.auto_rate_checked_at ? Date.parse(data.auto_rate_checked_at) : NaN;
    if (Number.isFinite(checked) && now - checked < AUTO_RATE_REFRESH_MS) {
      return { status: "skipped", reason: "refreshed recently" };
    }

    const stamp = new Date(now).toISOString();
    try {
      const live = await fetchUsdNgn({ previous: data.auto_rate ? Number(data.auto_rate) : null, now });
      await admin
        .from("bulk_account_settings")
        .update({
          auto_rate: live.rate,
          auto_rate_date: live.date,
          auto_rate_source: live.source,
          auto_rate_fetched_at: stamp,
          auto_rate_checked_at: stamp,
          auto_rate_error: null,
        })
        .eq("id", 1);
      return { status: "updated", ...live };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await admin
        .from("bulk_account_settings")
        .update({ auto_rate_checked_at: stamp, auto_rate_error: message.slice(0, 500) })
        .eq("id", 1);
      console.error("[bulk-accounts] live rate refresh failed:", message);
      return { status: "failed", error: message };
    }
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}
