const $ = (s) => document.querySelector(s);
for (let i = 0; i < 68; i++) {
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute(
    "d",
    `M${12 + i * 2} ${290 + i} C210 ${440 - i * 4} 240 ${-180 + i * 5} 360 ${150 + i * 2} S${540 + i} ${390 - i * 5} 608 ${66 + i * 3}`,
  );
  p.setAttribute("stroke", `hsl(${148 + i},78%,${76 - i * 0.47}%)`);
  $("svg").append(p);
}
const base = "https://vls-agent-quality-api.vls-agent-tools.workers.dev";
const listings = {
  "/v1/discover": "https://www.agent.family/x402/cmy0cvmxp0aegsb1kjupvjhdf",
  "/v1/compare": "https://www.agent.family/x402/cmy0cvmz90aeisb1kym9sxog9",
  "/v1/activity": "https://www.agent.family/x402/cmy0cvn1w0aeksb1k49dpjm3c",
  "/v1/token": "https://www.agent.family/x402/cmy0cvn2h0aemsb1kq5xasmjf",
  "/v1/data-check": "https://www.agent.family/x402/cmwyqd2u90i8xrl1lv8l4v8sf",
  "/v1/delivery-check": "https://www.agent.family/x402/cmwyqd35x0i90rl1lr2boef0u"
};
fetch(base + "/openapi.json")
  .then((r) => r.json())
  .then(({ paths }) => {
    for (const [path, { post }] of Object.entries(paths)) {
      if (!post) continue;
      const b = document.createElement("button");
      b.textContent = post.summary;
      b.onclick = () => {
        $(".selected")?.classList.remove("selected");
        b.classList.add("selected");
        $("#route").textContent = "POST " + path;
        $("#desc").textContent = post.description;
        const listing = $("#listing");
        listing.hidden = !Object.hasOwn(listings, path);
        if (!listing.hidden) listing.href = listings[path];
        else listing.removeAttribute("href");
        $("#snippet").textContent =
          "curl -i '" +
          base +
          path +
          "' \\\n  -H 'Content-Type: application/json' \\\n  --data '" +
          JSON.stringify(
            post.requestBody.content["application/json"].example,
            null,
            2,
          ) +
          "'";
      };
      $("aside").append(b);
    }
    $("aside button").click();
  })
  .catch(() => ($("#desc").textContent = "Schema unavailable. Retry shortly."));
$("#copy").onclick = async () => {
  await navigator.clipboard.writeText($("#snippet").textContent);
  $("#copy").textContent = "Copied";
  setTimeout(() => ($("#copy").textContent = "Copy curl"), 1500);
};
async function refresh() {
  const d = await fetch("/api/status")
    .then((r) => r.json())
    .catch(() => ({}));
  $("#state").textContent =
    d.health === "ok" ? "● Worker online" : "Health unavailable";
  $("#stats").replaceChildren();
  for (const [label, v] of Object.entries({
    "Paid calls": d.stats?.paidCalls,
    "Unique payers": d.stats?.payers,
    "USDC revenue": d.stats?.revenue,
    Uptime: d.uptime != null ? (100 * d.uptime).toFixed(2) + "%" : null,
    "5xx today": d.metrics?.failures,
    "Eligible calls": d.eligible,
    Rank: d.rank,
    "Online listings": d.online,
  })) {
    const div = document.createElement("div"),
      n = document.createElement("b");
    n.textContent = v ?? "—";
    div.append(label, n);
    $("#stats").append(div);
  }
  $("#stamp").textContent = d.at
    ? "Checked " + d.at + " · — unavailable"
    : "Data unavailable";
  if (d.resultSource) {
    const link = document.createElement("a");
    link.href = d.resultSource;
    link.textContent = " · TermiX result " + d.resultDate;
    $("#stamp").append(link);
  }
}
refresh();
setInterval(refresh, 60000);
