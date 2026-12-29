/* Shared by a.html, b.html and c.html: January 2027's plan (invented brand,
   real shape), the extra costs of each state, the sums every approach prints,
   and the mockup chrome.
   ?state=none|one|split|reserve|ontop|cancelled|busy|spread   ?theme=light|dark
   The stored plan is never changed by a cost: every "for ads" figure here is
   the stored plan less what live costs take, worked out when the page is read. */
(function () {
  const I = C.icon;
  const q = new URLSearchParams(location.search);
  const STATES = [["1 No costs", "none"], ["2 One platform", "one"], ["3 Several platforms", "split"], ["4 From the reserve", "reserve"],
    ["5 On top", "ontop"], ["6 Cancelled", "cancelled"], ["7 Busy month", "busy"], ["8 Every platform · new?", "spread"]];
  const state = STATES.some((s) => s[1] === q.get("state")) ? q.get("state") : "one";
  const here = location.pathname.split("/").pop();

  const r2 = (v) => Math.round(v * 100) / 100;
  const usd = (v) => (v < 0 ? "−" : "") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sar = (v) => Math.round(v).toLocaleString("en-US") + " SAR";
  const pct = (v) => (v * 100).toFixed(1) + "%";

  // The plan as stored: what was typed in the editor.
  const PLATS = [
    { key: "tiktok", label: "TikTok", plan: 15385.73 },
    { key: "instagram", label: "Instagram", plan: 10920 },
    { key: "facebook", label: "Facebook", plan: 6720 },
    { key: "snapchat", label: "Snapchat", plan: 4200 },
    { key: "google", label: "Google", plan: 2254.27 },
  ];
  const RESERVE = 2520, PLAT_SUM = 39480, STORED = 42000, REVENUE = 620000, RATE = 3.75;
  const label = (k) => (k === "reserve" ? "the reserve" : PLATS.find((p) => p.key === k).label);

  const COSTS = {
    reem: { name: "Reem unboxing video", when: "Jan 12", funding: "from_plan", amount: 100.1, sources: [["tiktok", 100.1]] },
    ramadan: { name: "Ramadan partnership ad", when: "Jan 18–24", funding: "from_plan", amount: 1200, sources: [["tiktok", 600], ["instagram", 400], ["snapchat", 200]] },
    shoot: { name: "Product photo shoot", when: "Jan 6", funding: "from_plan", amount: 450, sources: [["reserve", 450]] },
    noura: { name: "Noura story mention", when: "Jan 20", funding: "on_top", amount: 800, revenue: 12563, sources: [] },
    // The choice that does not exist today: one amount over every platform, by its share of the plan.
    agency: { name: "Agency fee", when: "Jan 1–31", funding: "from_plan", amount: 1000, spread: true, sources: PLATS.map((p) => [p.key, r2((1000 * p.plan) / PLAT_SUM)]) },
    prizes: { name: "Giveaway prizes", when: "Jan 27", funding: "from_plan", amount: 300, sources: [["facebook", 300]], cancelled: true },
  };
  const BY = { none: [], one: ["reem"], split: ["ramadan"], reserve: ["shoot"], ontop: ["noura"], cancelled: ["reem"], busy: ["reem", "ramadan", "shoot", "noura", "prizes"], spread: ["agency"] };
  const costs = BY[state].map((k) => ({ ...COSTS[k], id: k, cancelled: COSTS[k].cancelled || state === "cancelled" }));
  const live = costs.filter((c) => !c.cancelled);

  /** What live costs take from one platform, or from "reserve". */
  const parts = (key, list) => (list || live).flatMap((c) => c.sources.filter((s) => s[0] === key).map((s) => ({ name: c.name, amount: s[1], id: c.id })));
  const taken = (key) => r2(parts(key).reduce((s, p) => s + p.amount, 0));
  const gone = (key) => parts(key, costs.filter((c) => c.cancelled));
  const onTop = r2(live.filter((c) => c.funding === "on_top").reduce((s, c) => s + c.amount, 0));
  const fromPlan = r2(live.filter((c) => c.funding === "from_plan").reduce((s, c) => s + c.amount, 0));
  const fromPlatforms = r2(PLATS.reduce((s, p) => s + taken(p.key), 0));
  const sums = {
    onTop, fromPlan, fromPlatforms, extra: r2(onTop + fromPlan), total: r2(STORED + onTop),
    adMoney: r2(PLAT_SUM - fromPlatforms), reserveLeft: r2(RESERVE - taken("reserve")),
    revenue: REVENUE + live.reduce((s, c) => s + (c.revenue || 0), 0),
  };
  sums.roas = sums.revenue / ((sums.adMoney + sums.extra) * RATE);
  const rows = PLATS.map((p) => ({ ...p, share: p.plan / STORED, taken: taken(p.key), ads: r2(p.plan - taken(p.key)), parts: parts(p.key), gone: gone(p.key) }));
  const reserve = { key: "reserve", label: "Reserve", plan: RESERVE, share: RESERVE / STORED, taken: taken("reserve"), ads: sums.reserveLeft, parts: parts("reserve"), gone: gone("reserve") };

  /** "from TikTok, Instagram and Snapchat" · "on top of the plan". */
  const paidFrom = (c) => { if (c.funding === "on_top") return "on top of the plan"; if (c.spread) return "from every platform, by its share";
    const n = c.sources.map((s) => label(s[0])); return "from " + (n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0]); };
  const rsv = (size) => `<span class="rsv">${I("reserve", size || 15)}</span>`;
  const name = (r) => (r.key === "reserve" ? `<span class="row g8">${rsv()}<b>Reserve</b></span>` : C.plat(r.key));

  /** The top of the page, the same in all three. */
  const head = () => `<div class="page-head"><div><h1>Plan</h1></div>
      <div class="actions"><button class="btn">${I("swap", 16)} Move money</button><button class="btn primary">${I("edit", 16)} Edit plan</button></div></div>
    <div class="bar"><span class="datepill"><a class="step" aria-label="Previous month">${I("left", 15)}</a><span class="mid">${I("calendar", 15)} <b>January 2027</b> ${I("down", 13)}</span><a class="step" aria-label="Next month">${I("right", 15)}</a></span>
      <span class="pill">This month</span><span class="right row g8">${C.seg(["USD", "SAR"], 0, "sm")}</span></div>`;

  /** The two targets, then whatever tiles the approach wants under them. */
  const targets = (under) => `<section class="card"><div class="card-head"><h3>Targets</h3></div>
      <div class="two"><div class="fig"><span class="eyebrow">Total budget</span><b class="tn">${usd(sums.total)}</b>${onTop ? `<small class="tn">${usd(STORED)} planned + ${usd(onTop)} on top</small>` : ""}</div>
        <div class="fig"><span class="eyebrow">Revenue target</span><b class="tn">${sar(sums.revenue)}</b>${onTop ? `<small class="tn">${sar(REVENUE)} + ${sar(sums.revenue - REVENUE)} from the cost on top</small>` : ""}</div></div>${under || ""}</section>`;
  const tile = (k, v, cls) => `<div class="tile ${cls || ""}"><span class="eyebrow">${k}</span><b class="tn">${v}</b></div>`;

  /** The month's costs as a plain list (today's side card). */
  const costList = () => `<section class="card"><div class="card-head"><h3>Extra costs</h3><div class="tools"><a class="go" href="#">Extra costs ${I("arrowR", 14)}</a></div></div>
      ${costs.length ? costs.map((c) => `<div class="crow ${c.cancelled ? "off" : ""}"><div><b>${c.name}</b><small>${c.when} · ${c.cancelled ? "cancelled" : paidFrom(c)}</small></div><b class="tn">${usd(c.amount)}</b></div>`).join("")
        : `<div class="none">No extra costs this month.<a class="btn sm" href="#">${I("plus", 14)} Add a cost</a></div>`}</section>`;

  /** The questions the user has to settle, with this mockup's answer to each. */
  const questions = (ans) => { if (q.get("frame")) return "";
    const Q = [["Which number is the big one?", ans[0]], ["The percentage is a share of what?", ans[1]], ["The wording", ans[2]],
      ["A new choice: take a cost from every platform, by its share?", "Today a cost comes only from the platforms or the reserve you pick. State 8 shows the new choice. Recommended: add it, as a third choice beside “pick platforms” and “the reserve”."]];
    return `<div class="mocknote"><b>Questions for you</b><ol>${Q.map((x) => `<li><b>${x[0]}</b> ${x[1]}</li>`).join("")}</ol>
      <p>Not drawn: the funnel stages under each platform and the editing screen. Both stay as they are today: in the editor you still type the full plan.</p></div>`; };

  /** The switcher every mockup carries at the top (mockup chrome, not part of the design). */
  const chrome = (letter, title) => { if (q.get("frame")) return "";
    const th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (l, s, t, on) => `<a class="${on ? "on" : ""}" href="../budget-plan-extra-costs/${here}?state=${s}&theme=${t}">${l}</a>`;
    return `<div class="mockbar"><b>${letter} · ${title}</b><span class="seg sm">${STATES.map(([l, s]) => link(l, s, th, state === s)).join("")}</span>
      <span class="seg sm">${link("Light", state, "light", th === "light")}${link("Dark", state, "dark", th === "dark")}</span><a class="go" href="../budget-plan-extra-costs/index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.P = { I, q, state, STATES, usd, sar, pct, r2, PLATS, RESERVE, PLAT_SUM, STORED, costs, live, sums, rows, reserve, paidFrom, label, name, rsv, head, targets, tile, costList, questions, chrome };
})();
