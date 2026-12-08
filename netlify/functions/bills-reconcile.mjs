/**
 * Every 10 minutes, settle bill payments (airtime, data, electricity, TV,
 * betting, ePINs) that VTU.ng has not reported on yet. The work happens in
 * /api/bills/reconcile.
 *
 * Uses TEXTVERIFY_CRON_SECRET (shared with the other reconcile jobs).
 */
const reconcile = async (_req, context) => {
  const secret = process.env.TEXTVERIFY_CRON_SECRET;
  const base = process.env.URL || context?.site?.url;
  if (!secret || !base) {
    console.log("[bills-reconcile] skipped: TEXTVERIFY_CRON_SECRET or site URL not set");
    return new Response("skipped", { status: 200 });
  }
  const res = await fetch(`${base.replace(/\/$/, "")}/api/bills/reconcile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await res.text();
  if (res.status !== 200 || !body.includes('"checked":0')) {
    console.log(`[bills-reconcile] ${res.status} ${body}`);
  }
  return new Response(body, { status: res.status });
};

export default reconcile;

export const config = {
  schedule: "*/10 * * * *",
};
