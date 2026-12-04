/**
 * Every 10 minutes, retry bulk-account orders whose AccsZone purchase timed
 * out. AccsZone is idempotent on client_reference, so a retry either replays
 * the original purchase or performs it — never a double charge. The work
 * happens in /api/bulk-accounts/reconcile.
 *
 * Uses TEXTVERIFY_CRON_SECRET (shared with the SMS reconcile job).
 */
const reconcile = async (_req, context) => {
  const secret = process.env.TEXTVERIFY_CRON_SECRET;
  const base = process.env.URL || context?.site?.url;
  if (!secret || !base) {
    console.log("[bulk-orders-reconcile] skipped: TEXTVERIFY_CRON_SECRET or site URL not set");
    return new Response("skipped", { status: 200 });
  }
  const res = await fetch(`${base.replace(/\/$/, "")}/api/bulk-accounts/reconcile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await res.text();
  if (res.status !== 200 || !body.includes('"checked":0')) {
    console.log(`[bulk-orders-reconcile] ${res.status} ${body}`);
  }
  return new Response(body, { status: res.status });
};

export default reconcile;

export const config = {
  schedule: "*/10 * * * *",
};
