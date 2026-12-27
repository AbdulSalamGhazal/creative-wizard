/* Shared by a.html, b.html and c.html: three sample pages (?page=home|budget|results)
   drawn once, with hooks where each approach puts its way in to an explanation.
   The explanations themselves are in defs.js. Invented numbers, brand "Sidra". */
(function () {
  const { fmt: F, budget: B, pricing: P, platforms } = CW, I = C.icon, R = P.results;
  const q = new URLSearchParams(location.search);
  const page = ["budget", "results"].includes(q.get("page")) ? q.get("page") : "home";
  const k = (v) => (v / 1000).toFixed(v < 1e5 ? 1 : 0) + "k", pc = (v, d) => (v * 100).toFixed(d ?? 1) + "%";
  const sgn = (v, f) => (v >= 0 ? "+" : "−") + f(Math.abs(v));
  /* mode: how an explanation opens (a sign, the figure, a guide). sw: this page has the
     "explanation mode" switch, so everything depends on `on` and the second tier shows too. */
  let mode = "a", sw = false, on = true;
  const order = (d) => { const i = (window.ORDER[page] || []).indexOf(d.key); return i < 0 ? 99 : i; };
  const defs = () => window.DEFS[page].filter((d) => sw || d.tier !== 2).sort((a, b) => order(a) - order(b)), def = (key) => defs().find((d) => d.key === key), num = (key) => defs().findIndex((d) => d.key === key) + 1;
  const has = (key) => on && !!def(key);
  const url = (o) => { const p = new URLSearchParams(q); for (const k in o) o[k] == null ? p.delete(k) : p.set(k, o[k]); return "../info-signs/" + location.pathname.split("/").pop() + "?" + p; };

  /* ── The hooks ─────────────────────────────────────────────────────────── */
  /** A label that has an explanation. A: the ⓘ after it. B and C: nothing here. */
  const lab = (key, text) => has(key) && mode === "a" ? `${text} <button class="tip" data-x="${key}" aria-expanded="false" aria-label="How ${def(key).title} is worked out">${sw ? "?" : "i"}</button>` : text;
  /** The figure itself. B: it is the button. C: it can carry its guide number. */
  const fig = (key, html) => !has(key) ? html : mode === "b" ? `<button class="xnum" data-x="${key}" aria-expanded="false" aria-label="${def(key).title}: how it is worked out">${html}</button>`
    : mode === "c" ? `<span class="xmark" data-x="${key}"><span class="dot">${num(key)}</span>${html}</span>` : html;
  /** A column title that stands for a whole column of figures. */
  const hd = (key, text) => mode === "a" ? lab(key, text) : fig(key, text);
  /** C: the one door, in the page header. */
  const door = () => mode === "c" && !sw ? `<button class="door" aria-expanded="false" aria-label="How the numbers on this page are worked out"><span class="tip" aria-hidden="true">i</span><span class="lbl">How the numbers work</span></button>` : "";

  /* ── Sample pages ──────────────────────────────────────────────────────── */
  const tile = (o) => `<div class="tile ${o.cls || ""}"><span class="lab">${o.key ? lab(o.key, o.label) : o.label}${o.delta || ""}</span>
    <span class="val">${o.key ? fig(o.key, o.value + (o.unit ? `<small>${o.unit}</small>` : "")) : o.value + (o.unit ? `<small>${o.unit}</small>` : "")}</span>${o.sub ? `<span class="yday">${o.sub}</span>` : ""}</div>`;
  const kpiVal = (key, v, unit) => fig(key, v + (unit ? `<small>${unit}</small>` : ""));

  const home = () => `
  <div class="page-head"><div><h1>Good morning, Salma</h1><div class="sub">Sidra <span class="ar" dir="auto">سدرة</span> · Dec 1 – Dec 24 · ads through Dec 24 · store through Dec 24</div></div>
    <div class="actions">${door()}${C.dateBar("This month so far", "Dec 1 – Dec 24")}</div></div>
  <div class="grid">
    <section class="card homecard c4">
      ${C.kpi({ icon: "ads", label: lab("spend", "Ad spend"), value: kpiVal("spend", "$31,480"), delta: C.delta(0.08, { tone: "flat" }), sub: `Yesterday <b>$1,512</b>` })}
      <div class="divider"></div>
      <div class="col g4">${B.platforms.map((p) => `<div class="platline">${C.plat(p.key, { sm: true })}<span class="track"><i style="width:${p.actual / 13310 * 100}%;background:${C.pcolor(p.key)}"></i></span><b class="tn">${F.usd(p.actual)}</b></div>`).join("")}</div>
      <a class="go" href="#">Budget ${I("arrowR", 14)}</a>
    </section>
    <section class="card homecard c4">
      ${C.kpi({ icon: "store", label: lab("rev", "Store revenue"), value: kpiVal("rev", "471,200", "SAR"), delta: C.delta(0.09), sub: `Yesterday <b>21,400 SAR</b>` })}
      <div class="divider"></div>
      <div class="row between"><div><div class="eyebrow">${lab("roas", "ROAS from store revenue")}</div><div class="kpi md"><div class="value">${kpiVal("roas", "3.99", "×")}</div></div></div>
        <div style="text-align:right"><div class="eyebrow">Yesterday</div><b class="tn" style="font-size:18px">3.77×</b></div></div>
      <a class="go" href="#">Insights ${I("arrowR", 14)}</a>
    </section>
    <section class="card homecard c4">
      ${C.kpi({ icon: "pricing", label: lab("cml", "CML"), value: kpiVal("cml", "34.0", "%"), delta: C.deltaText("−6.2 pt vs plan", "behind"), sub: `Plan <b>40.2%</b> · yesterday <b>35.1%</b>` })}
      <div class="divider"></div>
      <div style="margin-top:2px">${C.stack([{ value: 0.354, color: "var(--s8)" }, { value: 0.299, color: "var(--m-ads)" }, { value: 0.007, color: "var(--s6)" }, { value: 0.34, color: "var(--m-pricing)" }], 12)}
        <div style="margin-top:8px">${C.legend([{ label: "COGS", color: "var(--s8)", value: "35.4%" }, { label: "Ads", color: "var(--m-ads)", value: "29.9%" }, { label: "Extra", color: "var(--s6)", value: "0.7%" }, { label: "CML", color: "var(--m-pricing)", value: "34.0%" }], true)}</div></div>
      <a class="go" href="#">Results ${I("arrowR", 14)}</a>
    </section>
    <div class="tiles">
      ${tile({ key: "orders", label: "Orders", value: "1,486", delta: C.delta(0.06), sub: `Yesterday <b>71</b>` })}
      ${tile({ key: "net", label: "Net revenue", value: "386.4k", unit: "SAR", delta: C.deltaText("−6% vs plan", "behind"), sub: `Plan <b>412.0k SAR</b>` })}
      ${tile({ key: "aov", label: "Average order", value: "317", unit: "SAR", delta: C.delta(0.03), sub: `Before <b>308 SAR</b>` })}
      ${tile({ key: "cpo", label: "Ad cost per order", value: "$21.18", delta: C.delta(-0.02, { tone: "flat" }), sub: `Before <b>$21.61</b>` })}
      ${tile({ key: "gp", label: "Gross profit", value: "262.1k", unit: "SAR", delta: C.delta(0.08), sub: `Before <b>242.7k SAR</b>` })}
      ${tile({ key: "deliv", label: "Delivery rate", value: "62%", sub: `On the way <b>23%</b> · lost <b>15%</b>` })}
      ${tile({ key: "newc", label: "New customers", value: "76%", sub: `Returning <b>24%</b>` })}
      ${tile({ key: "running", label: "Running ads", value: "37", sub: `<b>3</b> getting tired` })}
    </div>
    <div class="sect"><h2>${lab("all", "All your brands")}</h2><span class="muted">3 brands · Dec 1 – Dec 24</span></div>
    <div class="tiles" style="--n:5">
      <div class="tile total"><span class="lab">Orders</span><span class="val">2,699</span></div>
      <div class="tile total"><span class="lab">Store revenue</span><span class="val">822.4k<small>SAR</small></span></div>
      <div class="tile total"><span class="lab">Ad spend</span><span class="val">$55,840</span></div>
      <div class="tile total"><span class="lab">ROAS</span><span class="val">${fig("all", "3.93<small>×</small>")}</span></div>
      <div class="tile total"><span class="lab">CML</span><span class="val">36.6%</span></div>
    </div>
  </div>
  <div class="foot">Days follow Saudi time · store money in SAR, ad money in USD</div>`;

  const tone = (a, e) => Math.abs(a / e - 1) < 0.02 ? "flat" : a > e ? "ahead" : "behind";
  const budget = () => {
    const cards = [
      { key: "bspend", label: "Spend", big: "$31,480", of: "of $39,480 planned this month", c: { ...B.cards[0], projected: 41440 }, exp: "$29,950", gap: "+$1,530", proj: "$41,440", verdict: "+$1,530 (+5%)", t: "ahead", icon: "wallet" },
      { key: "brev", label: `Revenue <span class="faint" style="font-weight:600">SAR · from the store</span>`, big: `471,200<small>SAR</small>`, of: "of 620,000 SAR planned this month", c: B.cards[1], exp: "482k", gap: "−11k", proj: "606k", verdict: "−11k (−2%)", t: "behind", icon: "store" },
      { key: "broas", label: "ROAS", big: "3.99×", of: "of 4.19× planned · target", c: B.cards[2], exp: "4.29×", gap: "−0.30×", proj: "3.91×", verdict: "−0.30× (−7%)", t: "behind", icon: "bolt" },
    ].map((c, i) => `<div class="c4"><section class="card"><div class="row between"><div class="row g8"><span class="bubble">${I(c.icon, 18)}</span><b style="font-size:15px">${c.key ? lab(c.key, c.label) : c.label}</b></div>${C.deltaText(c.verdict, c.t)}</div>
      <div class="big" style="margin-top:12px">${c.key ? fig(c.key, c.big) : c.big}</div>
      <div class="muted tn" style="font-size:13px">${c.of}</div>
      ${C.pace({ ...c.c, tone: c.t })}
      <div class="facts"><div><span class="eyebrow">${i === 0 ? lab("expected", "Expected so far") : "Expected so far"}</span><b>${i === 0 ? fig("expected", c.exp) : c.exp}</b></div><div><span class="eyebrow">${i === 0 ? lab("gap", "Gap") : "Gap"}</span><b class="${c.t}">${i === 0 ? fig("gap", c.gap) : c.gap}</b></div><div><span class="eyebrow">${i === 0 ? lab("projected", "Projected") : "Projected"}</span><b>${i === 0 ? fig("projected", c.proj) : c.proj}</b></div></div></section></div>`).join("");
    const board = B.platforms.map((p, i) => { const t = tone(p.actual, p.expected), g = p.actual - p.expected;
      return `<div class="board"><span>${C.plat(p.key)}</span>
        <div>${C.pace({ plan: p.plan, actual: p.actual, expected: p.expected, projected: p.actual + Math.round(p.actual / 24) * 7, tone: t === "flat" ? "ahead" : t, sm: true })}<span class="faint tn" style="font-size:11.5px">${(p.pct * 100).toFixed(0)}% of the plan${p.key === "snapchat" ? " · through Dec 22" : ""}</span></div>
        <span class="n"><b class="${t === "flat" ? "" : t}">${t === "flat" ? "on track" : `${sgn(g, F.usd)} (${sgn(g / p.expected * 100, (v) => v.toFixed(0))}%)`}</b><span class="dline faint" style="font-size:12px">${F.usd(p.actual)} of ${F.usd(p.plan)}</span></span>
        <span class="n"><b>${F.usd(p.perDay)}</b></span><span class="n">${p.roas.toFixed(1)}×</span><span class="n">${F.usd(p.cpa, 2)}</span><span class="n">${F.num(p.purchases)}</span></div>`; }).join("");
    return `
  <div class="page-head"><div><h1>Budget</h1><div class="sub">Are we on the plan, day by day?</div></div>
    <div class="actions">${door()}<button class="btn">${I("swap", 16)} Move money</button><a class="btn primary" href="#">${I("edit", 16)} Edit plan</a></div></div>
  <div style="margin-bottom:16px"><span class="standing"><b>${hd("day", "Day 24 of 31")}</b><i></i>ad data through Dec 24<i></i>store through Dec 24<i></i><span class="behind">Snapchat through Dec 22</span></span></div>
  <div class="grid">${cards}
    <section class="card c12">
      <div class="card-head"><h3>Pace by platform</h3><span class="chip blue lg2">2 ahead</span><span class="chip lg2">1 on track</span><span class="chip amber lg2">2 behind</span></div>
      <div class="boardwrap"><div>
        <div class="board hd"><span>Platform</span><span>Pace</span><span class="n">${hd("pgap", "Gap · spent of plan")}</span><span class="n">${hd("needed", "Needed / day")}</span><span class="n">${hd("reported", "ROAS")}</span><span class="n">CPA</span><span class="n">Purchases</span></div>
        ${board}
        <div class="board res"><span class="row g8">${I("reserve", 16)}<b>${lab("reserve", "Reserve")}</b></span><div>${C.pace({ plan: B.reserve.amount, actual: B.reserve.used, expected: B.reserve.used, projected: 1820, tone: "behind", sm: true })}</div><span class="n"><b>${fig("reserve", "$740 used")}</b><span class="dline faint" style="font-size:12px">of $2,520</span></span><span class="n muted">—</span><span class="n muted">—</span><span class="n muted">—</span><span class="n muted">—</span></div>
      </div></div>
    </section>
  </div>
  <div class="foot">${B.standing}</div>`; };

  const weeks = [["Nov 25 – Dec 1", 498, 112400, 0.35, 0.26, 0.39, 0.40], ["Dec 2 – Dec 8", 521, 118900, 0.35, 0.27, 0.38, 0.40], ["Dec 9 – Dec 15", 547, 123700, 0.36, 0.28, 0.36, 0.402], ["Dec 16 – Dec 22", 538, 120600, 0.36, 0.29, 0.35, 0.402], ["Dec 23 – Dec 24", 187, 42400, null, null, null, 0.402]];
  const tn = (v) => (v >= 0 ? "ahead" : "behind");
  const results = () => `
  <div class="page-head"><div><h1>Results</h1><div class="sub">What the brand really earned, set against the plan.</div></div>
    <div class="actions">${door()}<button class="btn">${I("download", 16)} CSV</button></div></div>
  <div class="bar">${C.dateBar(R.range, "Nov 25 – Dec 24")}<span class="sepv"></span><span class="chip green lg2">${I("bolt", 12)} Live setup: 12 Dec – 12 Jan</span></div>
  <div class="grid">
    <section class="card c8">
      <div class="two">
        <div><span class="eyebrow">${lab("rcml", "Real CML")}</span><b class="v behind">${fig("rcml", pc(R.cml))}</b><span class="row g8">${C.deltaText("−3.9 pt", "behind")}<span class="muted" style="font-size:13px">${lab("rplan", "plan")} ${fig("rplan", pc(R.cmlPlan))}</span></span></div>
        <div><span class="eyebrow">${lab("rnet", "Net revenue")}</span><b class="v">${fig("rnet", F.num(R.net) + "<small>SAR</small>")}</b><span class="row g8">${C.deltaText("−47,000 (−8%)", "behind")}<span class="muted" style="font-size:13px">plan ${F.num(R.netPlan)}</span></span></div>
      </div>
      <div class="five">
        <div><span class="eyebrow">${lab("rcogs", "COGS")}</span><b>${fig("rcogs", pc(R.cogs))}</b><small>plan 32.6% · ${C.deltaText("+2.8 pt", "behind")}</small></div>
        <div><span class="eyebrow">${lab("rads", "Marketing")}</span><b>${fig("rads", pc(R.ads))}</b><small>plan 27.2% · ${C.deltaText("+0.4 pt", "behind")}</small></div>
        <div><span class="eyebrow">${lab("rextra", "Extra costs")}</span><b>${fig("rextra", pc(R.extra))}</b><small>plan 0% · ${C.deltaText("+0.7 pt", "behind")}</small></div>
        <div><span class="eyebrow">${lab("rcmlsar", "CML")}</span><b>${fig("rcmlsar", `188k <span class="muted" style="font-size:12px">SAR</span>`)}</b><small>plan 227k · ${C.deltaText("−39k", "behind")}</small></div>
        <div><span class="eyebrow">${lab("rorders", "Orders")}</span><b>${fig("rorders", F.num(R.orders))}</b><small>plan 2,496 · ${C.deltaText("−205", "behind")}</small></div>
      </div>
    </section>
    <section class="card c4">
      <div class="card-head"><h3>From the store's total to CML</h3></div>
      <div class="ledger"><span>Store revenue, all orders</span><span>739,400</span><span>− VAT</span><span>− 96,400</span><span>− Cancelled and returned</span><span>− 89,900</span><span>− Open orders not expected to arrive</span><span>− 35,100</span><span><b>Net revenue</b></span><span>518,000</span><span>− Cost of goods</span><span>− 183,400</span><span>− Ads · $38,130 at 3.75</span><span>− 143,000</span><span>− Extra costs</span><span>− 3,600</span><span class="tot">Real CML</span><span class="tot">188,000 SAR</span></div>
    </section>
    <section class="card c12 flush">
      <div class="card-head"><h3>Breakdown by week</h3></div>
      ${C.table({ cls: "compact", cols: [{ k: 0, label: "Week", pin: true, fmt: (v) => `<b>${v}</b>` }, { k: 1, label: "Orders", n: true, fmt: (v) => F.num(v) }, { k: 2, label: "Net revenue · SAR", n: true, fmt: (v) => F.num(v) },
        { k: 3, label: "COGS", n: true, fmt: (v) => v == null ? "—" : pc(v, 0) }, { k: 4, label: "Marketing", n: true, fmt: (v) => v == null ? "—" : pc(v, 0) }, { k: 5, label: "CML", n: true, fmt: (v, r) => v == null ? (mode === "a" ? `<span class="faint">${lab("rfinal", "not final")}</span>` : `<span class="faint">${fig("rfinal", "not final")}</span>`) : `<b class="${tn(v - r[6])}">${pc(v, 0)}</b>` }, { k: 6, label: "Plan", n: true, fmt: (v) => `<span class="muted">${pc(v)}</span>` }], rows: weeks })}
    </section>
  </div>
  <div class="foot">Store through Dec 24, 21:42 · ads through Dec 24 (Snapchat Dec 22) · ahead of plan in blue, behind in amber</div>`;

  /* ── What opens ────────────────────────────────────────────────────────── */
  const list = (items, icon) => `<ul>${items.map((t) => `<li>${I(icon, 14)}<span>${t}</span></li>`).join("")}</ul>`;
  const steps = (d) => d.steps ? `<div class="steps">${d.steps.map((s, i) => { const last = i === d.steps.length - 1; return `<span class="${last ? "tot" : ""}">${s[0]}${s[2] ? `<small>${s[2]}</small>` : ""}</span><span class="${last ? "tot" : ""}">${s[1]}</span>`; }).join("")}</div>` : "";
  const src = (d) => `<span>${d.src}</span>${d.link ? `<a class="go" href="#">${d.link} ${I("arrowR", 13)}</a>` : ""}`;

  /** A · a popover beside the sign: the rule in words, this figure's own sum, what is counted and what is not. */
  const popover = (d) => `<h4>${d.title}</h4><p>${d.how}</p>${d.work ? `<div class="xwork">${d.work}</div>` : ""}
    <dl class="xfacts">${d.counts ? `<dt>Counts</dt><dd>${d.counts.join(" · ")}</dd>` : ""}${d.leaves ? `<dt>Leaves out</dt><dd>${d.leaves.join(" · ")}</dd>` : ""}</dl>
    <div class="xsrc">${src(d)}</div>`;
  /** B · a panel: the figure, then every step with its real amount. */
  const sheet = (d) => `<header><div><span class="eyebrow">How this is worked out</span><h3>${d.title}</h3></div><button class="iconbtn sm" data-close aria-label="Close">${I("x", 15)}</button></header>
    <div class="body"><div class="now">${d.value}</div><p class="how">${d.how}</p>${steps(d)}
      ${d.counts ? `<h5>Counts</h5>${list(d.counts, "check")}` : ""}${d.leaves ? `<h5>Leaves out</h5>${list(d.leaves, "x")}` : ""}</div>
    <footer>${src(d)}</footer>`;
  /** C · one guide for the page: every explained figure, in the order it appears. */
  const guide = (openKey) => `<header><div><span class="eyebrow">${{ home: "Home", budget: "Budget · Daily", results: "Pricing · Results" }[page]}</span><h3>How the numbers work</h3></div>${sw ? `<a class="btn sm" style="margin-left:auto" href="${url({ mode: "off", open: null, menu: null })}">Done</a>${innerWidth < 1180 ? `<button class="iconbtn sm" style="margin-left:0" data-close aria-label="Hide">${I("down", 15)}</button>` : ""}` : `<button class="iconbtn sm" data-close aria-label="Close">${I("x", 15)}</button>`}</header>
    <div class="body"><div class="guide">${defs().map((d, i) => `<details data-g="${d.key}" ${d.key === openKey ? "open" : ""}><summary><span class="dot">${i + 1}</span>${d.title}<span class="v">${d.value}</span></summary>
      <div class="in"><p>${d.how}</p>${d.work ? `<div class="xwork">${d.work}</div>` : ""}<dl class="xfacts">${d.counts ? `<dt>Counts</dt><dd>${d.counts.join(" · ")}</dd>` : ""}${d.leaves ? `<dt>Leaves out</dt><dd>${d.leaves.join(" · ")}</dd>` : ""}</dl></div></details>`).join("")}</div></div>
    <footer><span>${defs().length} figures explained on this page</span></footer>`;

  let openEl = null, trigger = null;
  const close = () => { if (!openEl) return; openEl.remove(); document.querySelector(".scrim")?.remove(); openEl = null; trigger?.setAttribute("aria-expanded", "false"); trigger = null;
    document.body.classList.remove("guide-open", "docked"); document.querySelectorAll(".xmark.lit").forEach((m) => m.classList.remove("lit")); };
  /* Beside the sign when there is room, so the figure it explains stays in view; under it otherwise. */
  const place = () => { if (!openEl || mode !== "a" || !trigger) return; const r = trigger.getBoundingClientRect(), w = openEl.offsetWidth, h = openEl.offsetHeight, fit = (v, max) => Math.min(Math.max(v, 12), max);
    if (r.right + 10 + w <= innerWidth - 12) { openEl.style.left = (r.right + 10) + "px"; openEl.style.top = fit(r.top - 14, innerHeight - h - 12) + "px"; return; }
    let top = r.bottom + 8; if (top + h > innerHeight - 12 && r.top - h - 8 > 12) top = r.top - h - 8;
    openEl.style.left = fit(r.left - 18, innerWidth - w - 12) + "px"; openEl.style.top = top + "px"; };
  const light = (key) => { document.querySelectorAll(".xmark").forEach((m) => m.classList.toggle("lit", m.dataset.x === key)); };
  function open(key, el) {
    const same = trigger && trigger === el; close(); if (same) return;
    trigger = el; el?.setAttribute("aria-expanded", "true");
    openEl = document.createElement(mode === "a" ? "div" : "aside");
    if (mode === "a") { openEl.className = "xpop"; openEl.setAttribute("role", "dialog"); openEl.innerHTML = popover(def(key)); document.body.append(openEl); place(); return; }
    const scrim = document.createElement("div"); scrim.className = "scrim"; scrim.addEventListener("click", close);
    openEl.className = "xsheet"; openEl.setAttribute("role", "dialog"); openEl.setAttribute("aria-label", "How the numbers are worked out");
    if (mode === "b") { openEl.innerHTML = sheet(def(key)); document.body.append(scrim, openEl); }
    else { openEl.innerHTML = guide(key || defs()[0].key); document.body.append(openEl); document.body.classList.add("guide-open"); if (sw) document.body.classList.add("docked"); light(key || defs()[0].key);
      openEl.querySelectorAll("details").forEach((d) => d.addEventListener("toggle", () => { if (d.open) { openEl.querySelectorAll("details").forEach((o) => { if (o !== d) o.open = false; }); light(d.dataset.g); } })); }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    const av = e.target.closest(".hd-right > .avatar"), ac = document.querySelector(".acct");
    if (av && sw) { e.stopPropagation(); return ac ? ac.remove() : menu(); }
    if (ac && !e.target.closest(".acct")) ac.remove();
    if (e.target.closest(".guidepill")) return open(null, null);
    const t = e.target.closest("button.tip[data-x], .xnum[data-x]"), d = e.target.closest(".door"), m = e.target.closest(".xmark");
    if (t) { e.preventDefault(); return open(t.dataset.x, t); }
    if (d) return open(null, d);
    if (m && document.body.classList.contains("guide-open")) { const det = openEl.querySelector(`[data-g="${m.dataset.x}"]`); det.open = true; det.scrollIntoView({ block: "nearest" }); return; }
    if (openEl && mode === "a" && !e.target.closest(".xpop")) close();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (document.querySelector(".acct")) return document.querySelector(".acct").remove(); if (sw && mode === "c" && innerWidth >= 1180) return; const t = trigger; close(); t?.focus(); } });
  addEventListener("resize", place); addEventListener("scroll", place, true);

  /** The account menu as it is live today, plus one new row: the switch. */
  const menu = () => { const m = document.createElement("div"); m.className = "acct"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", "Account menu");
    const th = q.get("theme") === "dark" ? 2 : q.get("theme") === "light" ? 1 : 0;
    m.innerHTML = `<div class="who">${C.avatar(CW.user.name, "lg")}<div><b>${CW.user.name}</b><small>${CW.user.email}</small></div></div>
      <button class="it">Change photo</button><button class="it">Change password</button>
      <div class="it row2"><span>Theme</span>${C.seg(["Auto", "Light", "Dark"], th, "sm")}</div>
      <a class="it row2 new" role="menuitemcheckbox" aria-checked="${on}" href="${url({ mode: on ? "off" : "on", menu: null, open: null })}"><span>Explanation mode</span>${C.switch("", on, "sm")}</a>
      <button class="it">Copy screenshot</button><button class="it">Keyboard shortcuts <kbd>?</kbd></button><button class="it">Connect your AI</button>
      <div class="sepl"></div><button class="it">Sign out</button><button class="it">Sign out everywhere</button>`;
    document.body.append(m); };
  /** How each approach says "the mode is on" once the menu is closed. */
  const signal = () => { const av = document.querySelector(".hd-right > .avatar"); if (av) { av.setAttribute("role", "button"); av.setAttribute("tabindex", "0"); av.setAttribute("aria-label", "Account menu"); av.style.cursor = "pointer"; }
    if (!on) return;
    if (mode === "a" && av) { av.classList.add("has-q"); av.insertAdjacentHTML("beforeend", `<span class="qbadge" aria-hidden="true">?</span>`); }
    if (mode === "b") document.body.insertAdjacentHTML("beforeend", `<div class="modebar" role="status"><span class="tip" aria-hidden="true">?</span><b>Explanation mode</b><span class="hide-phone">Press any highlighted number</span><a class="btn sm" href="${url({ mode: "off", open: null, menu: null })}">Turn off</a></div>`);
    if (mode === "c") { if (innerWidth >= 1180) open(def(q.get("open")) ? q.get("open") : null, null); else document.body.insertAdjacentHTML("beforeend", `<button class="guidepill"><span class="tip" aria-hidden="true">?</span>How the numbers work<span class="dot">${defs().length}</span></button>`); } };

  /** The switcher every mockup carries at the top (mockup chrome, not part of the design). */
  const chrome = (letter, name) => { if (q.get("frame")) return ""; const here = location.pathname.split("/").pop(), th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (label, p, t, on) => `<a class="${on ? "on" : ""}" href="../info-signs/${here}?page=${p}&theme=${t}${sw ? "&mode=" + (on ? "on" : "off") : ""}">${label}</a>`;
    return `<div class="mockbar"><b>${letter} · ${name}</b><span class="seg sm">${link("Home", "home", th, page === "home")}${link("Budget · Daily", "budget", th, page === "budget")}${link("Pricing · Results", "results", th, page === "results")}</span>
      <span class="seg sm">${link("Light", page, "light", th === "light")}${link("Dark", page, "dark", th === "dark")}</span>${sw ? `<span class="seg sm"><a class="${on ? "" : "on"}" href="${url({ mode: "off", open: null, menu: null })}">Mode off</a><a class="${on ? "on" : ""}" href="${url({ mode: "on", menu: null })}">Mode on</a><a href="${url({ menu: 1, open: null })}">Open the menu</a></span>` : ""}<a class="go" href="../info-signs/index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.X = { render(m, letter, name, opts) { mode = m; sw = !!(opts && opts.sw); on = sw ? q.get("mode") === "on" : true;
    document.body.dataset.page = { home: "01-home", budget: "13-budget-daily", results: "19-pricing-results" }[page];
    document.getElementById("app").innerHTML = chrome(letter, name) + { home, budget, results }[page]();
    C.shell();
    if (sw) { document.body.classList.toggle("em-on", on); signal(); if (q.get("menu")) menu(); }
    const want = on && !(sw && mode === "c" && innerWidth >= 1180) && q.get("open"); if (want) { const el = mode === "c" ? document.querySelector(".door, .guidepill") : document.querySelector(`button.tip[data-x="${want}"], .xnum[data-x="${want}"]`) || document.querySelector("button.tip[data-x], .xnum[data-x]");
      if (el) { if (mode !== "c") scrollTo(0, el.getBoundingClientRect().top + scrollY - innerHeight / 3); requestAnimationFrame(() => open(mode === "c" ? (def(want) ? want : null) : el.dataset.x, el)); } }
  } };
})();
