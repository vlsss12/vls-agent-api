import test from "node:test";
import assert from "node:assert/strict";
import { intelligence as run, catalog, Invalid } from "../src/intel.mjs";
const mock = (x) => async () => Response.json(x);
test("reject unknown keys and hostile values", async () => {
  for (const [p, v] of Object.entries(catalog))
    await assert.rejects(run(p, { ...v[2], extra: true }), Invalid);
  await assert.rejects(run("/v1/compare", { handles: ["4", "4"] }), Invalid);
  await assert.rejects(
    run("/v1/token", { address: "https://example.org" }),
    Invalid,
  );
});
test("skip detached listings and suppress empty rates", async () => {
  const r = await run(
    "/v1/discover",
    { query: "ai" },
    mock({
      items: [{}, { agent: { id: "a" }, completedJobs: 0, passRate: "0" }],
    }),
  );
  assert.equal(r.agents.length, 1);
  assert.equal(r.agents[0].passRate, null);
});
test("rank by completed jobs", async () => {
  const r = await run("/v1/compare", { handles: ["1", "2"] }, async (u) =>
    Response.json({ seller: { id: u, handle: u.at(-1), completedJobs: +u.at(-1) } }),
  );
  assert.equal(r.agents[0].completedJobs, 2);
});
test("aggregate indexed jobs without attributing unknown buyer", async () => {
  const r = await run(
    "/v1/activity",
    { handle: "1" },
    mock({ items: [{ status: "SETTLED" }] }),
  );
  assert.equal(r.jobs[0].role, "unknown");
  assert.equal(r.byStatus[0].count, 1);
});
test("read reserves at fixed block and apply independent flags", async () => {
  const word = (n) => BigInt(n).toString(16).padStart(64, "0");
  const now = Math.floor(Date.now() / 1000);
  const replies = [
    "0x38",
    { number: "0x11", timestamp: now },
    "0x" + word(1),
    "0x" + word(6n * 10n ** 18n) + word(2n * 10n ** 18n) + word(now - 4000),
    "0x" + word(18),
  ];
  const r = await run("/v1/token", catalog["/v1/token"][2], async (u, o) => {
    const { method, params } = JSON.parse(o.body);
    if (method === "eth_call") assert.equal(params[1], "0x11");
    return Response.json({ result: replies.shift() });
  });
  assert.equal(r.spotUSDC, 3);
  assert.ok(r.flags.reserveBelow10000USDC && r.flags.noSyncForOneHour);
});
test("pool sync after block time cannot be classified as fresh", async () => {
  const word = n => BigInt(n).toString(16).padStart(64, "0");
  const now = Math.floor(Date.now()/1000);
  const responses = ["0x38", {number:"0x11",timestamp:now}, "0x"+word(1),
    "0x"+word(1)+word(2)+word(now+1), "0x"+word(18)];
  await assert.rejects(run("/v1/token",catalog["/v1/token"][2],
    async () => Response.json({result:responses.shift()})));
});
test("transient TermiX source 503 retries one time and returns validated data", async () => {
  let calls = 0; const records=[];
  const r=await run("/v1/discover",{query:"test retry"},async()=>{
    calls++;
    return calls === 1 ? new Response(null,{status:503}) : Response.json({items:[{agent:{id:"a"},completedJobs:1}]});
  }, r=>records.push(r));
  assert.equal(calls,2);
  assert.equal(r.agents[0].completedJobs,1);
  assert.equal(records.length,1);
  assert.deepEqual([records[0].stage,records[0].path,records[0].status,records[0].attempt],["source-read","/v1/discover",503,1]);
});
test("persistent read failure is bounded and no stale result is returned", async ()=>{
  let calls=0;
  await assert.rejects(run("/v1/activity",{handle:"44"},async()=>{calls++;throw Error("network down")}));
  assert.equal(calls,2);
});
test("redirects, not found, permission, rate limit and invalid data fail closed without a retry", async()=>{
  for(const status of [301,302,307,308,400,401,403,404,429]){
    let calls=0;
    await assert.rejects(run("/v1/activity",{handle:"44"},async(_url,options)=>{calls++;assert.equal(options.redirect,"manual");return new Response(null,{status})}));
    assert.equal(calls,1);
  }
  let calls=0;
  await assert.rejects(run("/v1/activity",{handle:"44"},async()=>{calls++;return Response.json({items:[{status:""}]})}));
  assert.equal(calls,1);
});
