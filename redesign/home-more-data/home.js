/* Shared by a.html, b.html and c.html: today's Home (as built) in parts, sample
   figures for three brands, and the states (?state=many|one|empty).
   Invented numbers, the same brands as ../shared/data.js. Dec 1 – Dec 24. */
(function () {
  const { fmt: F, budget: B, overview: O } = CW, I = C.icon;
  const q = new URLSearchParams(location.search);
  const state = ["one", "empty"].includes(q.get("state")) ? q.get("state") : "many";
  const k = (v) => (v / 1000).toFixed(v < 1e5 ? 1 : 0) + "k";
  const sar = (v) => F.num(v) + " SAR";
  const pc = (v, d) => (v * 100).toFixed(d ?? 0) + "%";

  // One line per brand. spend USD (ads + extra costs) · rev = store revenue SAR ·
  // net = net revenue SAR before VAT (Pricing) · gp = gross profit SAR (Store).
  const RAW = [
    { spend: 31480, rev: 471200, orders: 1486, net: 386400, netPlan: 412000, cmlSar: 140300, cmlPlan: 0.402, gp: 262100, delivered: 0.62, open: 0.23, lost: 0.15, newC: 0.76, sp: ["+5%", "ahead"], rp: ["−2%", "behind"],
      d: { orders: 0.06, net: 0.04, aov: 0.03, gp: 0.08, cpo: -0.02, rev: 0.09, spend: 0.08, roas: 0.01, cml: -0.012 }, y: { orders: 71, net: "17.6k SAR", rev: "21,400 SAR" } },
    { spend: 18240, rev: 252900, orders: 912, net: 207400, netPlan: 198000, cmlSar: 85000, cmlPlan: 0.40, gp: 148300, delivered: 0.66, open: 0.21, lost: 0.13, newC: 0.81, sp: ["−12%", "behind"], rp: ["+5%", "ahead"] },
    { spend: 6120, rev: 98300, orders: 301, net: 80600, netPlan: 79000, cmlSar: 30950, cmlPlan: 0.38, gp: 55900, delivered: 0.71, open: 0.2, lost: 0.09, newC: 0.69, sp: ["0%", "flat"], rp: ["+2%", "ahead"] },
  ];
  const derive = (b) => ({ ...b, aov: b.rev / b.orders, roas: b.rev / (b.spend * 3.75), cpo: b.spend / b.orders, cml: b.cmlSar / b.net });
  const all = CW.brands.map((b, i) => derive({ ...b, ...RAW[i] }));
  const list = state === "many" ? all : [all[0]];
  const sum = (key) => list.reduce((s, b) => s + b[key], 0);
  // Every blended figure is its parts summed first: never a mean of the brands' ratios.
  const total = derive({ name: "All brands", spend: sum("spend"), rev: sum("rev"), orders: sum("orders"), net: sum("net"), cmlSar: sum("cmlSar"), gp: sum("gp") });
  const me = all[0];

  const spendCard = B.cards[0], revCard = B.cards[1];
  const spendDaily = CW.series(11, 24, 1180, 8, 0.16), revDaily = CW.series(23, 24, 17800, 120, 0.2);
  const dl = CW.days(24, "2026-12-24").map((d) => "Dec " + (+d.slice(8)));
  const gap = (c, f) => { const g = c.actual - c.expected, t = g >= 0 ? "ahead" : "behind"; return { t, txt: `${g >= 0 ? "+" : "−"}${f(Math.abs(g))} (${g >= 0 ? "+" : "−"}${Math.abs(g / c.expected * 100).toFixed(0)}%)` }; };
  const gs = gap(spendCard, (v) => F.usd(v)), gr = gap(revCard, (v) => k(v) + " SAR");
  const mark = (b, big) => `<span class="avatar ${big ? "lg" : ""}" style="background:${b.color};border-radius:${big ? 13 : 11}px">${b.name[0]}</span>`;

  /* ── Today's Home, part by part ───────────────────────────────────────── */
  const head = (extra) => `<div class="page-head">
    <div><h1>Good morning, Salma</h1><div class="sub">Sidra <span class="ar" dir="auto">سدرة</span> · Dec 1 – Dec 24${state === "empty" ? "" : " · ads through Dec 24 · store through Dec 24"}</div></div>
    <div class="actions">${extra || ""}${C.dateBar("This month so far", "Dec 1 – Dec 24")}</div></div>`;

  const cards = () => state === "empty" ? emptyCards() : `
  <a class="card link homecard c4" href="02-overview.html">
    ${C.kpi({ icon: "ads", label: "Ad spend", value: F.usd(me.spend), delta: C.delta(0.08, { tone: "flat" }), sub: `Yesterday <b>$1,512</b>`, spark: C.spark(spendDaily, "var(--m-ads)", 110, 40) })}
    <div class="divider"></div>
    <div class="col g4">${B.platforms.map((p) => `<div class="platline">${C.plat(p.key, { sm: true })}<span class="track"><i style="width:${p.actual / 13310 * 100}%;background:${C.pcolor(p.key)}"></i></span><b class="tn">${F.usd(p.actual)}</b></div>`).join("")}</div>
    <span class="go">Budget ${I("arrowR", 14)}</span>
  </a>
  <a class="card link homecard c4" href="16-store-insights.html">
    ${C.kpi({ icon: "store", label: "Store revenue", value: F.num(me.rev), unit: "SAR", delta: C.delta(0.09), sub: `Yesterday <b>21,400 SAR</b>`, spark: C.spark(revDaily, "var(--m-store)", 110, 40) })}
    <div class="divider"></div>
    <div class="row between"><div><div class="eyebrow">ROAS from store revenue</div><div class="kpi md"><div class="value">${me.roas.toFixed(2)}<small>×</small></div></div></div>
      <div style="text-align:right"><div class="eyebrow">Yesterday</div><b class="tn" style="font-size:18px">3.77×</b></div></div>
    <span class="go">Insights ${I("arrowR", 14)}</span>
  </a>
  <a class="card link homecard c4" href="19-pricing-results.html">
    ${C.kpi({ icon: "pricing", label: "CML", value: (me.cml * 100).toFixed(1), unit: "%", delta: C.deltaText("−3.9 pt vs plan", "behind"), sub: `Plan <b>40.2%</b> · yesterday <b>35.1%</b>` })}
    <div class="divider"></div>
    <div class="row between"><div><div class="eyebrow">CML in riyals</div><div class="kpi md"><div class="value">${k(me.cmlSar)}<small>SAR</small></div></div></div>
      <div style="text-align:right"><div class="eyebrow">Plan</div><b class="tn" style="font-size:18px">166k SAR</b></div></div>
    <div style="margin-top:10px">${C.stack([{ value: 0.354, color: "var(--s8)" }, { value: 0.276, color: "var(--m-ads)" }, { value: 0.007, color: "var(--s6)" }, { value: 0.363, color: "var(--m-pricing)" }], 12)}
      <div style="margin-top:8px">${C.legend([{ label: "COGS", color: "var(--s8)", value: "35.4%" }, { label: "Ads", color: "var(--m-ads)", value: "27.6%" }, { label: "Extra", color: "var(--s6)", value: "0.7%" }, { label: "CML", color: "var(--m-pricing)", value: "36.3%" }], true)}</div></div>
    <span class="go">Results ${I("arrowR", 14)}</span>
  </a>`;

  const emptyCards = () => [["ads", "Ad spend", "No ads uploaded yet", "Upload ads"], ["store", "Store revenue", "No orders yet", "Connect Salla"], ["pricing", "CML", "No live pricing setup yet", "Open the Lab"]]
    .map(([ic, label, why, go]) => `<a class="card link homecard c4" href="#">${C.kpi({ icon: ic, label, value: `<span class="faint">—</span>`, sub: why })}<span class="go">${go} ${I("arrowR", 14)}</span></a>`).join("");

  const chartPlan = () => state === "empty" ? `<section class="card c12"><div class="empty"><span class="art">${I("upload", 30)}</span><h4>Sidra has no numbers yet</h4><p>Upload the first ads file and connect the store. Every figure on this page fills in by itself.</p><span class="row g8"><a class="btn primary" href="#">Upload ads</a><a class="btn" href="#">Connect Salla</a></span></div></section>` : `
  <section class="card c8">
    <div class="card-head"><h3>Ad spend and store revenue</h3>
      <div class="tools">${C.legend([{ label: "Ad spend · USD", color: "var(--m-ads)" }, { label: "Store revenue · SAR", color: "var(--m-store)" }])}</div></div>
    ${C.line({ series: [{ name: "Store revenue", color: "var(--m-store)", data: revDaily }, { name: "Ad spend × 10", color: "var(--m-ads)", data: spendDaily.map((v) => v * 10) }], labels: dl, h: 270, w: 860, area: "all", tip: 17, tipFmt: (v) => v > 9000 && v < 16000 ? F.usd(v / 10) : F.num(v) + " SAR", fmt: (v) => C.short(v) })}
  </section>
  <a class="card link homecard c4" href="13-budget-daily.html">
    <div class="card-head" style="margin-bottom:12px"><span class="bubble" style="--module:var(--m-budget)">${I("budget", 18)}</span><h3>December</h3></div>
    <div class="planrow">
      <div class="row between"><span class="eyebrow">Spend</span>${C.deltaText(gs.txt, gs.t)}</div>
      <div class="row between" style="margin-top:6px;align-items:baseline"><b class="tn" style="font-size:22px;letter-spacing:-.02em">${F.usd(spendCard.actual)}</b><span class="muted tn">of ${F.usd(spendCard.plan)}</span></div>
      ${C.pace({ ...spendCard, tone: gs.t })}
    </div>
    <div class="planrow">
      <div class="row between"><span class="eyebrow">Revenue</span>${C.deltaText(gr.txt, gr.t)}</div>
      <div class="row between" style="margin-top:6px;align-items:baseline"><b class="tn" style="font-size:22px;letter-spacing:-.02em">${k(revCard.actual)} SAR</b><span class="muted tn">of ${k(revCard.plan)} SAR</span></div>
      ${C.pace({ ...revCard, tone: gr.t })}
    </div>
    <span class="go">Budget ${I("arrowR", 14)}</span>
  </a>`;

  const attention = (cls) => `<section class="card ${cls}">
    <div class="card-head"><h3>Needs attention</h3>${state === "empty" ? "" : `<span class="chip amber">${O.home.attention.length}</span>`}</div>
    ${state === "empty" ? `<div class="row g8 muted">${I("check", 15)} Nothing needs attention today.</div>` : `<div class="col g4" style="margin:0 -10px">
      ${O.home.attention.map((a, i) => `<a class="lrow" href="#"><span class="ic ${i < 2 ? "behind" : ""}">${I(["upload", "pricing", "bolt", "budget"][i], 17)}</span><span class="grow"><b>${a.text}</b>${a.sub ? `<small>${a.sub}</small>` : ""}</span><span class="go nowrap hide-phone">${a.to} ${I("arrowR", 14)}</span></a>`).join("")}</div>`}
  </section>`;

  /** Today's "Your brands" table: spend, revenue, each beside its plan, CML. */
  const brandsToday = (cls) => state !== "many" ? "" : `<section class="card flush ${cls}">
    <div class="card-head"><h3>Your brands</h3></div>
    ${C.table({ cols: [
      { k: "name", label: "Brand", pin: true, fmt: (v, r) => `<div class="name-cell">${mark(r)}<b>${v}</b></div>` },
      { k: "spend", label: "Spend", n: true, fmt: (v) => F.usd(v) },
      { k: "sp", label: "Spend vs plan", n: true, fmt: (v) => `<span class="${v[1]}">${v[0]}</span>` },
      { k: "rev", label: "Revenue", n: true, fmt: (v) => sar(v) },
      { k: "rp", label: "Revenue vs plan", n: true, fmt: (v) => `<span class="${v[1]}">${v[0]}</span>` },
      { k: "cml", label: "CML", n: true, fmt: (v) => pc(v, 1) },
    ], rows: list })}</section>`;

  const foot = (note) => `<div class="foot">${note}</div>`;

  /** The state switcher every mockup carries at the very top (mockup chrome, not part of the design). */
  const chrome = (letter, name) => { const here = location.pathname.split("/").pop(), th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (label, s, t, on) => `<a class="${on ? "on" : ""}" href="../home-more-data/${here}?state=${s}&theme=${t}${q.get("view") ? "&view=" + q.get("view") : ""}">${label}</a>`;
    if (q.get("frame")) return "";
    return `<div class="mockbar"><b>${letter} · ${name}</b><span class="seg sm">${link("3 brands", "many", th, state === "many")}${link("1 brand", "one", th, state === "one")}${link("New brand, no data", "empty", th, state === "empty")}</span>
      <span class="seg sm">${link("Light", state, "light", th === "light")}${link("Dark", state, "dark", th === "dark")}</span><a class="go" href="../home-more-data/index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.H = { state, q, k, sar, pc, all, list, total, me, mark, head, cards, chartPlan, attention, brandsToday, foot, chrome, revDaily, spendDaily, dl, I, F };
})();
