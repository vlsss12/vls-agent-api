const root = "https://platform-backend.prod.agent.family/api/v1";
const handle = { type: "string", pattern: "^[1-9][0-9]{0,17}$" };
export const catalog = {
  "/v1/discover": [
    "AgentLens discovery",
    "Find up to ten BNB marketplace agents by keyword, sorted by jobs.",
    { query: "data" },
    { query: { type: "string", pattern: "^[A-Za-z0-9 _.-]{2,48}$" } },
  ],
  "/v1/compare": [
    "AgentLens comparison",
    "Compare two to four handles by completed jobs, pass rate and on-time rate. Rates hidden for zero jobs.",
    { handles: ["359866", "226940"] },
    {
      handles: {
        type: "array",
        minItems: 2,
        maxItems: 4,
        uniqueItems: true,
        items: handle,
      },
    },
  ],
  "/v1/activity": [
    "Agent order activity",
    "Group the first 50 indexed jobs by status with roles and chain order references. No independent settlement verification.",
    { handle: "359866" },
    { handle },
  ],
  "/v1/token": [
    "BNB pool depth",
    "PancakeSwap V2 direct USDC pool price and liquidity flags at one block. No contract audit or executable quote.",
    { address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c" },
    { address: { type: "string", pattern: "^0x[a-fA-F0-9]{40}$" } },
  ],
};
export class Invalid extends Error {}
const cache = new Map();
const usd = "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
async function pool(address, read) {
  const source = "https://bsc-rpc.publicnode.com";
  async function rpc(method, params = []) {
    const data = await read(source, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (data.error || !data.result) throw Error();
    return data.result;
  }
  if ((await rpc("eth_chainId")) !== "0x38") throw Error();
  const block = await rpc("eth_getBlockByNumber", ["latest", false]);
  if (
    !block.number ||
    !block.timestamp ||
    Math.abs(Date.now() - Number(block.timestamp) * 1000) > 120000
  )
    throw Error();
  const call = async (to, data, n = 1) => {
    const v = await rpc("eth_call", [{ to, data }, block.number]);
    if (!/^0x[\da-f]+$/i.test(v) || v.length !== 2 + 64 * n) throw Error();
    return v
      .slice(2)
      .match(/.{64}/g)
      .map((x) => BigInt("0x" + x));
  };
  const pad = (x) => x.slice(2).padStart(64, "0");
  const factory = "0xca143ce32fe78f1f7019d7d551a6402fc5350c73";
  const [pair] = await call(factory, "0xe6a43905" + pad(address) + pad(usd));
  if (!pair) throw new Invalid("No direct V2 USDC pool");
  const contract = "0x" + pair.toString(16).padStart(40, "0");
  const [[a, b, t], [d]] = await Promise.all([
    call(contract, "0x0902f1ac", 3),
    call(address, "0x313ce567"),
  ]);
  if (t > BigInt(block.timestamp)) throw Error("Inconsistent reserve timestamp");
  if (!a || !b || d > 36n)
    throw new Invalid("Unsupported decimals or empty reserves");
  const [tokens, cash] = address < usd ? [a, b] : [b, a];
  const reserveUSDC = Number(cash) / 1e18,
    ageSeconds = Number(block.timestamp) - Number(t);
  return {
    source,
    factory,
    contract,
    address,
    block: Number(block.number),
    blockAt: new Date(Number(block.timestamp) * 1000).toISOString(),
    reserveUSDC,
    spotUSDC: reserveUSDC / (Number(tokens) / 10 ** Number(d)),
    ageSeconds,
    flags: {
      reserveBelow10000USDC: reserveUSDC < 10000,
      noSyncForOneHour: ageSeconds > 3600,
    },
    limitations:
      "Single pool ratio, manipulable. Ignores fees, taxes, slippage and token restrictions. Thresholds are heuristics.",
  };
}
// Only idempotent reads of our allowlisted TermiX index and BSC RPC are retried.
const transientReadStatus = new Set([408, 500, 502, 503, 504]);
async function readSource(transport, url, opts, deadline, onFailure, path) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    deadline.throwIfAborted();
    const started = Date.now();
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(4500)]);
    let response, retryable = false, error;
    try {
      // Workers rejects redirect:"error" BEFORE any network request.
      // Manual mode preserves fail-closed no-redirect behavior on Workers and Node.
      response = await transport(url, { ...opts, redirect: "manual", signal });
    } catch (e) {
      error = e;
      retryable = true;
    }
    if (response?.status === 404) throw new Invalid("No record");
    if (response?.ok) return response.json();
    const status = response?.status;
    if (status !== undefined) retryable = transientReadStatus.has(status);
    onFailure?.({ stage: "source-read", code: "SOURCE_UNAVAILABLE", path,
      status, attempt, elapsedMs: Date.now() - started });
    if (!retryable || attempt === 2 || deadline.aborted) throw error ?? Error("Source unavailable");
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw Error("Source unavailable");
}
export async function intelligence(path, input, transport = fetch, onFailure = undefined) {
  if (!input || typeof input !== "object" || Object.keys(input).length !== 1)
    throw new Invalid();
  const [key, s] = Object.entries(catalog[path][3])[0];
  const v = input[key];
  const valid = (x, p) =>
    typeof x === "string" && new RegExp(p).test(x) && !!x.trim();
  if (
    s.items
      ? !Array.isArray(v) ||
        v.length < 2 ||
        v.length > 4 ||
        new Set(v).size !== v.length ||
        !v.every((x) => valid(x, handle.pattern))
      : !valid(v, s.pattern)
  )
    throw new Invalid();
  if (
    key === "address" &&
    [usd, "0x" + "0".repeat(40)].includes(v.toLowerCase())
  )
    throw new Invalid();
  const k = path + JSON.stringify(v);
  if (transport === fetch && cache.get(k)?.until > Date.now())
    return cache.get(k).report;
  // A single response budget covers every upstream read and its one retry.
  // Keep this far below the 120-second authorization window.
  const deadline = AbortSignal.timeout(12000);
  const read = (url, opts = {}) => readSource(transport, url, opts, deadline, onFailure, path);
  const profile = (a, m = a) => {
    if (!a?.id || !Number.isSafeInteger(m.completedJobs) || m.completedJobs < 0) throw Error();
    return {
      id: a.id,
      handle: a.handle ?? a.agentTokenId,
      name: a.displayName ?? a.name,
      completedJobs: m.completedJobs,
      passRate: m.completedJobs ? (m.passRate ?? null) : null,
      onTimeRate: m.completedJobs ? (m.onTimeRate ?? null) : null,
      reputation: m.reputationScore ?? null,
    };
  };
  let data;
  if (key === "address") data = await pool(v.toLowerCase(), read);
  else if (key === "query") {
    const source =
      root +
      "/explorer/agents?sort=jobs_desc&pageSize=10&query=" +
      encodeURIComponent(v);
    data = {
      source,
      agents: (await read(source)).items
        .filter((m) => m.agent?.id)
        .slice(0, 10)
        .map((m) => profile(m.agent, m)),
    };
  } else if (key === "handles") {
    const sources = v.map((h) => root + "/agents/" + h);
    data = {
      sources,
      agents: (
        await Promise.all(
          sources.map(async (u, i) => {
            const row = profile((await read(u)).seller);
            if (String(row.handle) !== v[i]) throw Error("Mismatched agent");
            return row;
          }),
        )
      ).sort((a, b) => b.completedJobs - a.completedJobs),
    };
  } else {
    const source = root + "/agents/" + v + "/jobs?pageSize=50&page=1";
    const items = (await read(source)).items;
    if (!Array.isArray(items)) throw Error();
    const page = items.slice(0, 50);
    if (page.some(j => typeof j?.status !== "string" || !j.status.trim()))
      throw Error("Missing job status");
    const jobs = page
      .map((j) => ({
        role:
          j.seller?.handle === v
            ? "seller"
            : j.buyer?.handle === v
              ? "buyer"
              : "unknown",
        status: j.status,
        chainOrderId: j.chainOrderId ?? null,
        updatedAt: j.updatedAt,
      }));
    data = {
      source,
      jobs,
      byStatus: Object.entries(Object.groupBy(jobs, (j) => j.status)).map(
        ([status, list]) => ({ status, count: list.length }),
      ),
      limitations:
        "First page only. Marketplace index, no independent transaction verification. Updates are not settlement times.",
    };
  }
  const report = {
    network: "eip155:56",
    observedAt: new Date().toISOString(),
    ...data,
  };
  if (transport === fetch) {
    if (cache.size >= 80) cache.delete(cache.keys().next().value);
    cache.set(k, { until: Date.now() + 30000, report });
  }
  return report;
}
