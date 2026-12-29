/* Shared by a.html, b.html and c.html: January 2027's plan (invented brand,
   real shape) under the NEW rule for a cost paid from the plan: it comes off
   the whole budget first, then the reserve and every platform take their
   shares of what is left. Nobody picks what it is taken from.
   ?state=none|one|several|ontop|cancelled|busy   ?theme=light|dark
   The stored plan is never changed by a cost: every figure here is worked out
   when the page is read. */
(function () {
  const I = C.icon;
  const q = new URLSearchParams(location.search);
  const STATES = [["1 No costs", "none"], ["2 One cost", "one"], ["3 Several costs", "several"], ["4 On top", "ontop"], ["5 Cancelled", "cancelled"], ["6 Busy month", "busy"]];
  const state = STATES.some((s) => s[1] === q.get("state")) ? q.get("state") : "one";
  const here = location.pathname.split("/").pop();
  const DIR = "../budget-costs-off-the-top/";

  const r2 = (v) => Math.round(v * 100) / 100;
  const usd = (v) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sar = (v) => Math.round(v).toLocaleString("en-US") + " SAR";
  const pct = (v) => (v * 100).toFixed(1) + "%";

  // The plan as stored: what was typed in the editor. Shares are of this.
  const PLATS = [
    { key: "tiktok", label: "TikTok", plan: 15372 },
    { key: "instagram", label: "Instagram", plan: 10080 },
    { key: "facebook", label: "Facebook", plan: 6300 },
    { key: "snapchat", label: "Snapchat", plan: 3948 },
    { key: "google", label: "Google", plan: 2100 },
  ];
  const RESERVE = 4200, STORED = 42000, REVENUE = 620000, RATE = 3.75;

  const COSTS = {
    klaviyo: { name: "Klaviyo", when: "Jan 1–31", funding: "from_plan", amount: 100 },
    ramadan: { name: "Ramadan partnership ad", when: "Jan 18–24", funding: "from_plan", amount: 1200, on: "TikTok" },
    shoot: { name: "Product photo shoot", when: "Jan 6", funding: "from_plan", amount: 450 },
    noura: { name: "Noura story mention", when: "Jan 20", funding: "on_top", amount: 800, revenue: 12563, on: "Instagram" },
    prizes: { name: "Giveaway prizes", when: "Jan 27", funding: "from_plan", amount: 300, cancelled: true },
  };
  const BY = { none: [], one: ["klaviyo"], several: ["klaviyo", "ramadan", "shoot"], ontop: ["noura"], cancelled: ["klaviyo"], busy: ["klaviyo", "ramadan", "shoot", "noura", "prizes"] };
  const costs = BY[state].map((k) => ({ ...COSTS[k], id: k, cancelled: COSTS[k].cancelled || state === "cancelled" }));
  const live = costs.filter((c) => !c.cancelled);
  const fromPlanCosts = live.filter((c) => c.funding === "from_plan");
  const gone = costs.filter((c) => c.cancelled && c.funding === "from_plan");

  const onTop = r2(live.filter((c) => c.funding === "on_top").reduce((s, c) => s + c.amount, 0));
  const fromPlan = r2(fromPlanCosts.reduce((s, c) => s + c.amount, 0));
  const left = r2(STORED - fromPlan);
  // Every platform takes its share of what is left; the odd cent stays in the reserve.
  const rows = PLATS.map((p) => { const share = p.plan / STORED; const ads = r2(share * left); return { ...p, share, ads, taken: r2(p.plan - ads) }; });
  const platLeft = r2(rows.reduce((s, r) => s + r.ads, 0));
  const reserve = { key: "reserve", label: "Reserve", plan: RESERVE, share: RESERVE / STORED, ads: r2(left - platLeft), taken: r2(RESERVE - (left - platLeft)) };
  const sums = { onTop, fromPlan, extra: r2(onTop + fromPlan), total: r2(STORED + onTop), left, platLeft, revenue: REVENUE + live.reduce((s, c) => s + (c.revenue || 0), 0) };
  sums.roas = sums.revenue / ((sums.platLeft + sums.extra) * RATE);

  const paidFrom = (c) => (c.funding === "on_top" ? "on top of the plan" : "from the plan");
  const rsv = (size) => `<span class="rsv">${I("reserve", size || 15)}</span>`;
  const name = (r) => (r.key === "reserve" ? `<span class="row g8">${rsv()}<b>Reserve</b></span>` : C.plat(r.key));
  const tone = (r) => (r.key === "reserve" ? "var(--ink-3)" : C.pcolor(r.key));

  const head = () => `<div class="page-head"><div><h1>Plan</h1></div>
      <div class="actions"><button class="btn">${I("swap", 16)} Move money</button><button class="btn primary">${I("edit", 16)} Edit plan</button></div></div>
    <div class="bar"><span class="datepill"><a class="step" aria-label="Previous month">${I("left", 15)}</a><span class="mid">${I("calendar", 15)} <b>January 2027</b> ${I("down", 13)}</span><a class="step" aria-label="Next month">${I("right", 15)}</a></span>
      <span class="pill">This month</span><span class="right row g8">${C.seg(["USD", "SAR"], 0, "sm")}</span></div>`;

  const targets = (under) => `<section class="card"><div class="card-head"><h3>Targets</h3></div>
      <div class="two"><div class="fig"><span class="eyebrow">Total budget</span><b class="tn">${usd(sums.total)}</b>${onTop ? `<small class="tn">${usd(STORED)} planned + ${usd(onTop)} on top</small>` : ""}</div>
        <div class="fig"><span class="eyebrow">Revenue target</span><b class="tn">${sar(sums.revenue)}</b>${onTop ? `<small class="tn">${sar(REVENUE)} + ${sar(sums.revenue - REVENUE)} from the cost on top</small>` : ""}</div></div>${under || ""}</section>`;
  const tile = (k, v, cls) => `<div class="tile ${cls || ""}"><span class="eyebrow">${k}</span><b class="tn">${v}</b></div>`;

  const costList = () => `<section class="card"><div class="card-head"><h3>Extra costs</h3><div class="tools"><a class="go" href="#">Extra costs ${I("arrowR", 14)}</a></div></div>
      ${costs.length ? costs.map((c) => `<div class="crow ${c.cancelled ? "off" : ""}"><div><b>${c.name}</b><small>${c.when}${c.on ? " · " + c.on : ""} · ${c.cancelled ? "cancelled" : paidFrom(c)}</small></div><b class="tn">${usd(c.amount)}</b></div>`).join("")
        : `<div class="none">No extra costs this month.<a class="btn sm" href="#">${I("plus", 14)} Add a cost</a></div>`}</section>`;

  const note = (text) => (q.get("frame") ? "" : `<div class="mocknote"><b>What this one does</b><p style="margin-top:6px">${text}</p>
      <p style="margin-top:8px">The same in all three: a cost paid from the plan comes off the whole budget, then the reserve and every platform take their shares of what is left. The percentages are the ones typed in the editor and never move. A cost paid on top lowers nothing. Not drawn: the funnel stages and the editing screen, which stay as they are.</p></div>`);

  const chrome = (letter, title) => { if (q.get("frame")) return "";
    const th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (l, s, t, on) => `<a class="${on ? "on" : ""}" href="${DIR}${here}?state=${s}&theme=${t}">${l}</a>`;
    return `<div class="mockbar"><b>${letter} · ${title}</b><span class="seg sm">${STATES.map(([l, s]) => link(l, s, th, state === s)).join("")}</span>
      <span class="seg sm">${link("Light", state, "light", th === "light")}${link("Dark", state, "dark", th === "dark")}</span><a class="go" href="${DIR}index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.P = { I, q, state, STATES, usd, sar, pct, r2, PLATS, RESERVE, STORED, costs, live, fromPlanCosts, gone, sums, rows, reserve, paidFrom, name, rsv, tone, head, targets, tile, costList, note, chrome };
})();
