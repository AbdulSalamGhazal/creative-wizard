/* Shared by a.html, b.html and c.html: the sample products, the share
   arithmetic, the mockup chrome and the open questions.
   ?state=plan|noplan|nosales   ?m=orders|revenue   ?theme=light|dark
   Invented brand and numbers. In the build this arithmetic lives in the
   pricing engine, never in a component. */
(function () {
  const I = C.icon, q = new URLSearchParams(location.search);
  const STATES = [["1 With a plan", "plan"], ["2 Nothing planned", "noplan"], ["3 Nothing sold", "nosales"]];
  const state = STATES.some((s) => s[1] === q.get("state")) ? q.get("state") : "plan";
  const m = q.get("m") === "revenue" ? "revenue" : "orders";
  const th = q.get("theme") === "dark" ? "dark" : "light";
  const frame = !!q.get("frame");
  const here = location.pathname.split("/").pop();
  const url = (o) => { const p = { state, m, theme: th, ...o }; return `../sales-share-vs-plan/${p.page || here}?state=${p.state}&m=${p.m}&theme=${p.theme}`; };

  /* Last 30 days. plan: what the plan gave it over the same days; null = not in the plan. */
  const ALL = [
    { name: "Smart Burner", color: "var(--s1)", orders: 741, revenue: 178200, plan: { orders: 816, revenue: 196000 } },
    { name: "Royal Oud Incense", color: "var(--s4)", orders: 802, revenue: 151900, plan: { orders: 744, revenue: 148000 } },
    { name: "Night Musk", color: "var(--s2)", orders: 312, revenue: 78400, plan: { orders: 336, revenue: 84000 } },
    { name: "Hospitality Set", color: "var(--s3)", orders: 188, revenue: 71800, plan: { orders: 216, revenue: 82000 } },
    { name: "Linen Mist", color: "var(--s5)", orders: 248, revenue: 37700, plan: { orders: 192, revenue: 30000 } },
    { name: "Amber Candle", color: "var(--s6)", orders: 0, revenue: 0, plan: { orders: 96, revenue: 9000 } },
    { name: "عطر مسك الليل · 100 مل", ar: true, color: "var(--s8)", orders: 96, revenue: 21300, plan: null },
    { name: "Gift Bag", color: "var(--s8)", orders: 43, revenue: 4100, plan: null },
  ];
  /* The plan's "Other products" line: expected revenue only, it has no orders. */
  const OTHER_PLAN = { orders: null, revenue: 16000 };

  const planned = state === "plan";
  const rows = state === "nosales" ? [] : ALL.filter((p) => planned || p.orders > 0).map((p) => ({ ...p, plan: planned ? p.plan : null }));

  /** Every row's share of the total and of the plan, for one measure. */
  function mix(measure) {
    const tot = rows.reduce((a, p) => a + p[measure], 0);
    const other = planned ? OTHER_PLAN[measure] : null;
    const planTot = rows.reduce((a, p) => a + (p.plan ? p.plan[measure] : 0), 0) + (other || 0);
    const line = (p) => { const share = tot ? p[measure] / tot : null, planShare = p.plan && planTot ? p.plan[measure] / planTot : null;
      return { ...p, value: p[measure], planValue: p.plan ? p.plan[measure] : null, share, planShare, gap: share !== null && planShare !== null ? share - planShare : null }; };
    const lines = rows.map(line).sort((a, b) => b.value - a.value || (b.planValue || 0) - (a.planValue || 0));
    const out = lines.filter((p) => !p.plan), value = out.reduce((a, p) => a + p.value, 0);
    const otherShare = other && planTot ? other / planTot : null, outShare = tot ? value / tot : null;
    return { measure, tot, planTot, lines, inPlan: lines.filter((p) => p.plan), out,
      outside: { value, share: outShare, planValue: other, planShare: otherShare, gap: outShare !== null && otherShare !== null ? outShare - otherShare : null } };
  }

  const num = (v) => Math.round(v).toLocaleString("en-US");
  const pct = (v) => (v === null || v === undefined ? "—" : (v * 100).toFixed(1) + "%");
  const pp = (v) => (Math.abs(v) < 0.0005 ? "0.0 pp" : (v > 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + " pp");
  const tone = (v) => (v === null || Math.abs(v) < 0.0005 ? "" : v > 0 ? "ahead" : "behind");
  const word = (v) => (v > 0 ? "above the plan" : v < 0 ? "below the plan" : "on the plan");
  /** The distance from the plan, in the direction colours. The words stay for a screen reader. */
  const gap = (v) => (v === null ? "" : `<span class="tn gapv ${tone(v)}" title="${pp(v)} ${word(v)}">${pp(v)}</span>`);
  const name = (p) => `<bdi ${p.ar ? 'dir="auto" class="ar"' : ""}>${p.name}</bdi>`;
  const dot = (c) => `<i class="pdot" style="background:${c}"></i>`;
  const seg = (items, on, key, cls) => `<span class="seg ${cls || "sm"}">${items.map(([l, v]) => `<a class="${v === on ? "on" : ""}" href="${url({ [key]: v })}">${l}</a>`).join("")}</span>`;
  const measureSeg = () => seg([["Orders", "orders"], ["Net revenue", "revenue"]], m, "m");

  /** The switcher every mockup carries at the top (mockup chrome, not part of the design). */
  const chrome = (letter, title) => frame ? "" : `<div class="mockbar"><b>${letter} · ${title}</b>${seg(STATES, state, "state")}
    ${seg([["Light", "light"], ["Dark", "dark"]], th, "theme")}<a class="go" href="../sales-share-vs-plan/index.html">All three ${I("arrowR", 14)}</a></div>`;
  /** A stand-in for a part of the page that stays exactly as it is today. */
  const asToday = (what) => `<div class="astoday">${what} <span>as today</span></div>`;

  /** The three things only the owner can decide, each with a recommendation and how this mockup draws it. */
  const QUESTIONS = [
    { q: "Share of what?", rec: "Orders and net revenue, with a switch that opens on orders, because the plan's shares are typed as shares of orders. Units left out for now: Results does not count units per product yet.",
      a: "No switch: both shares sit in the table, each beside its own number.", b: "A switch in the section: Orders or Net revenue.", c: "Orders only, because that is what the Plan page's shares are." },
    { q: "Which plan is it held against?", rec: "The switch Results already has: Plan at the time (each day against the setup that was live that day) or Current plan. No new switch.",
      a: "Follows the page's switch.", b: "Follows the page's switch.", c: "The open setup's own plan, over its own dates up to today. No date picker, no switch." },
    { q: "Where do sales that are not in the plan sit?", rec: "On one line, Not in the plan, that opens to its products. In net revenue it is held against the plan's Other products line. In orders the plan gives that line no orders, so nothing is beside it.",
      a: "Each product keeps its own row with a Not in the plan mark. The plan's Other products share has no row to sit on.", b: "One line that opens, held against Other products in net revenue.", c: "A separate list under the plan's shares, since they have no share to type." },
    { q: "What is 100%?", rec: "The product lines added up, so the shares always add to 100%. An order with two products counts once in each, as the table counts today. Shipping fees and orders without products stay out.",
      a: "As recommended.", b: "As recommended.", c: "As recommended." },
  ];
  const questions = (k) => frame ? "" : `<section class="mockq"><h3>For you to decide</h3><ol>${QUESTIONS.map((x) => `<li><b>${x.q}</b><p><span class="chip green">recommended</span> ${x.rec}</p><p class="here"><span class="chip outline">this mockup</span> ${x[k]}</p></li>`).join("")}</ol></section>`;

  window.S = { ALL, I, q, state, m, th, frame, url, planned, rows, mix, num, pct, pp, tone, gap, name, dot, seg, measureSeg, chrome, asToday, questions, QUESTIONS, STATES, OTHER_PLAN };
})();
