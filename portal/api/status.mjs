export default async function handler(req, res) {
  const base = "https://vls-agent-quality-api.vls-agent-tools.workers.dev";
  const [health, metrics, provider] = await Promise.all(
    [
      base + "/healthz",
      base + "/metrics",
      "https://platform-backend.prod.agent.family/api/v1/x402/providers/cmwyqd34r0i8zrl1lzbmlux71",
    ].map(async (url) => {
      try {
        const r = await fetch(url, {
          signal: AbortSignal.timeout(5500),
          redirect: "error",
        });
        if (r.ok) return await r.json();
      } catch {}
      return null;
    }),
  );
  // Only display manually checked, dated TermiX results. Never infer placement from revenue.
  let result;
  try {
    const row = JSON.parse(process.env.TERMIX_OFFICIAL_RESULT);
    if (
      row.provider === "cmwyqd34r0i8zrl1lzbmlux71" &&
      new URL(row.source).origin === "https://www.agent.family" &&
      Number.isFinite(Date.parse(row.asOf)) &&
      Date.parse(row.asOf) <= Date.now()
    )
      result = row;
  } catch {}
  res.setHeader("Cache-Control", "public,s-maxage=45");
  res.status(200).json({
    at: new Date().toISOString(),
    health: health?.status ?? null,
    version: health?.version,
    metrics,
    stats: provider?.stats7d,
    uptime: provider?.uptime7d,
    online: provider?.online,
    listed: provider?.services,
    rank:
      Number.isSafeInteger(result?.rank) && result.rank > 0
        ? result.rank
        : null,
    resultSource: result?.source,
    resultDate: result?.asOf,
    eligible:
      Number.isSafeInteger(result?.eligible) && result.eligible >= 0
        ? result.eligible
        : null,
  });
}
