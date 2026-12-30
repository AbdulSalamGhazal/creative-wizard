/* Shared by a.html, b.html and c.html: the sample report (invented brand,
   real shape), the six block kinds, and everything the three approaches agree
   on (share dialog, public page chrome, permissions, the mockup switcher).
   ?screen=list|empty|start|blank|build|period|versions|share|public|print|access   ?theme=light|dark
   A block only prints what a page already computes: every figure here is a
   number Overview, Ads, Budget or Pricing shows for the same dates. */
(function () {
  const I = C.icon, F = CW.fmt, q = new URLSearchParams(location.search);
  C.ICONS.report = "M6 3h9l4 4v14H6zM14 3v5h5M9 12h6M9 16h6";
  C.ICONS.freeze = "M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9";
  C.ICONS.print = "M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z";
  const SCREENS = [["1 List", "list"], ["Empty", "empty"], ["2 Start", "start"], ["Blank", "blank"], ["3 Build", "build"], ["Period · look · words", "period"],
    ["4 Versions", "versions"], ["5 Share", "share"], ["Public page", "public"], ["6 PDF", "print"], ["7 Access", "access"]];
  const screen = SCREENS.some((s) => s[1] === q.get("screen")) ? q.get("screen") : "build";
  const here = "../reports-module/" + location.pathname.split("/").pop();
  const brand = CW.brand, me = CW.user.name;

  /* ── The sample: "Weekly performance", last 7 days vs the 7 days before ── */
  const usd0 = (v) => F.usd(v), usd2 = (v) => F.usd(v, 2), num = (v) => F.num(v), x2 = (v) => v.toFixed(2) + "×", pc2 = (v) => (v * 100).toFixed(2) + "%";
  const sar = (v) => F.num(v) + " SAR";
  const WEEK = {
    w52: { name: "Week 52", range: "Dec 18 – 24, 2026", vs: "Dec 11 – 17", spend: [2380, 2510, 2890, 2960, 2540, 2480, 2660], rev: 74980, buys: 1236, ctr: 0.0192, net: 212400, cogs: 61300, extra: 3000 },
    w51: { name: "Week 51", range: "Dec 11 – 17, 2026", vs: "Dec 4 – 10", spend: [2250, 2300, 2620, 2710, 2380, 2290, 2400], rev: 66270, buys: 1104, ctr: 0.0181, net: 189700, cogs: 55900, extra: 0 },
    w50: { name: "Week 50", range: "Dec 4 – 10, 2026", vs: "Nov 27 – Dec 3", spend: [2110, 2190, 2480, 2530, 2260, 2150, 2210], rev: 60480, buys: 1012, ctr: 0.0176, net: 176300, cogs: 52400, extra: 1200 },
  };
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  function data(key) {
    const order = ["w52", "w51", "w50"], c = WEEK[key || "w52"], p = WEEK[order[order.indexOf(key || "w52") + 1]] || WEEK.w50;
    const cs = sum(c.spend), ps = sum(p.spend);
    const fig = {
      spend: { label: "Spend", cur: cs, prev: ps, fmt: usd0, flat: true },
      revenue: { label: "Revenue", cur: c.rev, prev: p.rev, fmt: usd0, tip: "Platform-reported" },
      roas: { label: "ROAS", cur: c.rev / cs, prev: p.rev / ps, fmt: x2 },
      purchases: { label: "Purchases", cur: c.buys, prev: p.buys, fmt: num },
      cpa: { label: "Cost per purchase", cur: cs / c.buys, prev: ps / p.buys, fmt: usd2, invert: true },
      ctr: { label: "CTR", cur: c.ctr, prev: p.ctr, fmt: pc2 },
    };
    const ads = cs * 3.75, cml = c.net - c.cogs - ads - c.extra, pads = ps * 3.75, pcml = p.net - p.cogs - pads - p.extra;
    return { key: key || "w52", w: c, p, fig, cml: { net: c.net, cogs: c.cogs, ads, extra: c.extra, cml, pct: cml / c.net, prevPct: pcml / p.net } };
  }
  const delta = (f) => { const v = f.cur / f.prev - 1, up = v >= 0, tone = f.flat ? "flat" : up !== !!f.invert ? "good" : "bad";
    return `<span class="delta ${tone}" title="vs the 7 days before">${up ? "↑" : "↓"} ${Math.abs(v * 100).toFixed(1)}%</span>`; };

  /* ── Blocks: each returns the inside of a block; the approach draws the frame ── */
  const KINDS = [
    ["figures", "Figures", "chart", "Numbers with the change vs the period before", "Overview"],
    ["trend", "Trend chart", "trendUp", "One metric by day, this period over the last", "Overview"],
    ["ranked", "Ranked table", "list", "Top creatives, campaigns or products", "Ads"],
    ["pace", "Budget pace", "wallet", "Spend against the plan to date", "Budget · Daily"],
    ["cml", "CML", "pricing", "What is left after goods and marketing", "Pricing · Results"],
    ["text", "Text", "edit", "A heading and your own words", ""],
    ["insight", "Insight", "ai", "Written by your Claude, pasted here", ""],
  ];
  const kind = (k) => KINDS.find((x) => x[0] === k);
  const TITLES = { figures: "Key figures", trend: "Spend by day", ranked: "Top creatives by spend", pace: "Budget pace · December", cml: "CML", text: "What happened", insight: "Insights" };
  const figure = (f, cls) => `<div class="rfig ${cls || ""}"><span class="eyebrow">${f.label}${f.tip ? " " + C.tipIcon(f.tip) : ""}</span><b class="tn">${f.fmt(f.cur)}</b><span class="row g6">${delta(f)}<small class="tn muted" title="The 7 days before">${f.fmt(f.prev)}</small></span></div>`;
  const DAYS = ["Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Thu"];
  const B = {
    figures: (d, keys) => `<div class="rfigs">${(keys || ["spend", "revenue", "roas", "purchases", "cpa", "ctr"]).map((k) => figure(d.fig[k])).join("")}</div>`,
    trend: (d, o) => `${C.line({ series: [{ name: d.w.range.slice(0, 11), color: "var(--hl)", data: d.w.spend }, { name: d.w.vs, color: "var(--ink-3)", data: d.p.spend, dash: true }], labels: DAYS, w: (o && o.w) || 760, h: (o && o.h) || 230, fmt: (v) => "$" + C.short(v), min: 1500 })}
      <div class="legend" style="margin-top:6px"><span class="lg plain"><i style="background:var(--hl)"></i>${d.w.range.slice(0, 11)}</span><span class="lg plain"><i style="background:var(--ink-3)"></i>${d.w.vs}</span></div>`,
    ranked: (d, o) => { const k = d.key === "w52" ? 0.235 : 0.21, rows = CW.creatives.slice(0, (o && o.n) || 5).map((c, i) => ({ c, spend: Math.round(c.spend * k), roas: c.roas * (d.key === "w52" ? 1 : 0.96), ch: [0.07, 0.03, -0.05, 0.11, -0.02, 0.04][i], buys: Math.round(c.conversions * k) }));
      return C.table({ cols: [
        { k: "c", label: "Creative", pin: true, fmt: (c) => `<span class="row g8">${C.thumb(c, "sm")}<span class="col g4" style="gap:0;min-width:0"><b class="trunc" style="max-width:190px">${c.name}</b><small class="muted">${c.product}</small></span></span>` },
        { k: "spend", label: "Spend", n: true, fmt: usd0 }, { k: "roas", label: "ROAS", n: true, fmt: x2 },
        { k: "ch", label: "", n: true, fmt: (v) => `<span class="delta ${v >= 0 ? "good" : "bad"}" title="ROAS vs the 7 days before">${v >= 0 ? "↑" : "↓"} ${Math.abs(v * 100).toFixed(0)}%</span>` },
        { k: "buys", label: "Purchases", n: true, fmt: num }], rows }); },
    pace: () => `<div class="row between wrap g8" style="align-items:baseline"><span><b class="rbig tn">$31,240</b> <span class="muted tn">of $42,000</span></span><span class="behind tn" style="font-weight:800" title="Behind the plan to date">−$1,276 (−3.9%)</span></div>
      <div style="margin:12px 0 8px">${C.pace({ plan: 42000, actual: 31240, expected: 32516, projected: 40350, tone: "behind" })}</div>
      <div class="row between wrap g8 muted tn" style="font-size:12.5px"><span>Plan to Dec 24 · $32,516</span><span>Projected · $40,350</span></div>`,
    cml: (d) => { const m = d.cml, parts = [{ label: "Goods", value: m.cogs, color: "var(--s8)" }, { label: "Ads", value: m.ads, color: "var(--m-ads)" }, { label: "Extra costs", value: m.extra, color: "var(--behind)" }, { label: "CML", value: m.cml, color: "var(--good)" }];
      return `<div class="row between wrap g8" style="align-items:baseline"><span><b class="rbig tn">${(m.pct * 100).toFixed(1)}%</b> <span class="muted tn">${sar(m.cml)}</span></span>${delta({ cur: m.pct, prev: m.prevPct })}</div>
        <div style="margin:12px 0 8px">${C.stack(parts, 14)}</div>
        <div class="rkeys tn">${parts.filter((p) => p.value).map((p) => `<span><i style="background:${p.color}"></i>${p.label} <b>${sar(p.value)}</b></span>`).join("")}<span class="muted">of ${sar(m.net)} net revenue</span></div>`; },
    text: (d) => d.key === "w52"
      ? `<p>Spend rose 8.7% and revenue followed, so ROAS moved from 3.91× to 4.07×. Most of the lift came from TikTok, where the unboxing video kept its cost per purchase under $9 at a higher budget.</p><p>Snapchat stayed the weakest platform. We keep its budget flat this week and test two new hooks before deciding.</p>`
      : `<p>A steady week. Spend rose with the plan and ROAS held near 3.9×. The Smart Burner demo started to tire on Instagram, so a new cut goes live on Dec 18.</p>`,
    insight: (d, o) => `<ul class="rins-list">${(d.key === "w52" ? ["<b>TikTok carried the week.</b> 37% of spend, 46% of purchases, and the only platform whose cost per purchase fell.",
        "<b>The unboxing video is not tired yet.</b> Spend up 7% with ROAS up too; frequency is still under 2.",
        "<b>The month will close about $1,650 under plan</b> at this pace. Snapchat is the platform holding back."]
      : ["<b>Instagram is slowing.</b> Same spend as Week 50, 6% fewer purchases.", "<b>Royal Oud Incense holds the top two places</b> among creatives for the third week."]).map((t) => `<li>${t}</li>`).join("")}</ul>
      ${o && o.bare ? "" : `<div class="rins-by">${I("ai", 14)}<span>Written by ${me.split(" ")[0]}&rsquo;s Claude from ${d.w.name}&rsquo;s numbers · pasted Dec ${d.key === "w52" ? 25 : 18}</span></div>`}`,
  };
  const ORDER = ["figures", "trend", "text", "ranked", "pace", "cml", "insight"];

  /* ── Report header: brand, title, period, and which copy this is ── */
  const VERSIONS = [
    { key: "w52", name: "Week 52", range: "Dec 18 – 24", saved: "Dec 25, 09:12", by: "Salma Idris", link: "on", ends: "Jan 24, 2027" },
    { key: "w51", name: "Week 51", range: "Dec 11 – 17", saved: "Dec 18, 09:40", by: "Salma Idris", link: "expired", ends: "Dec 25" },
    { key: "w50", name: "Week 50", range: "Dec 4 – 10", saved: "Dec 11, 10:05", by: "Omar Haddad", link: "", ends: "" },
    { key: "w50", name: "Week 49", range: "Nov 27 – Dec 3", saved: "Dec 4, 09:31", by: "Salma Idris", link: "off", ends: "" },
  ];
  const stamp = (v) => v ? `<span class="chip outline">${I("lock", 12)} ${v.name} · saved ${v.saved.split(",")[0]}</span>` : `<span class="chip mod"><i class="d"></i>Live · refills when opened</span>`;
  const head = (d, o) => { o = o || {}; return `<header class="rp-head"><div class="row g8"><span class="bdot" style="background:${brand.color}">${brand.name[0]}</span><b>${brand.name}</b><span class="right">${o.nostamp ? "" : stamp(o.v)}</span></div>
      <h2>${o.title || "Weekly performance"}</h2><p class="tn">${d.w.range} <span class="vs">vs ${d.w.vs}</span></p></header>`; };
  const versionOf = (key) => VERSIONS.find((v) => v.key === key);

  /* ── Popovers every approach opens from its toolbar ── */
  const opt = (label, on, sub) => `<div class="ropt ${on ? "on" : ""}">${C.radio("", on)}<span><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</span></div>`;
  const periodPop = () => `<div class="pop rpop"><h5>Period</h5>
      ${opt("Last 7 days", true, "Today: Dec 18 – 24")}${opt("Last 14 days")}${opt("Last 30 days")}${opt("This month")}${opt("Last month")}${opt("Fixed dates…", false, "Stops refilling")}
      <h5>Compared with</h5>${opt("The period before", true, "Today: Dec 11 – 17")}${opt("The same days last month")}${opt("The same days last year")}${opt("Nothing")}
      <div class="rpop-foot">${C.switch("Show excluded records", false, "sm")}${C.tipIcon("Kept in the report, so everyone opening it sees the same numbers.")}</div></div>`;
  const THEMES = [["Plain", "plain"], ["Soft", "soft"], ["Ink", "ink"]], HL = ["var(--m-reports)", "var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
  const lookPop = (theme) => `<div class="pop rpop"><h5>Theme</h5><div class="rthemes">${THEMES.map((t) => `<div class="rtheme ${t[1] === (theme || "soft") ? "on" : ""}"><span class="sw ${t[1]}"><i></i><i></i><i></i></span><b>${t[0]}</b></div>`).join("")}</div>
      <h5>Highlight</h5><div class="rsw">${HL.map((c, i) => `<i class="${i === 0 ? "on" : ""}" style="background:${c}"></i>`).join("")}</div>
      <div class="rpop-foot">${C.switch("Brand logo on the first page", true, "sm")}</div></div>`;
  const insightSteps = () => `<div class="rsteps">
      <div><span class="n">1</span><div class="grow"><b>Copy the request</b><div class="rcode">Open the report “Weekly performance”, version Week 52, with get_report. Write three short insights from its numbers only.</div><button class="btn sm">${I("copy", 14)} Copy</button></div></div>
      <div><span class="n">2</span><div class="grow"><b>Ask your Claude</b><small class="muted">It reads this report through Wizard&rsquo;s connection. It can read, never write.</small></div></div>
      <div><span class="n">3</span><div class="grow"><b>Paste the answer</b><div class="textarea" style="min-height:74px;align-items:flex-start;padding:10px 12px"><span class="ph">Paste here…</span></div></div></div></div>`;
  const textBar = () => `<span class="rtb"><button class="on"><b>B</b></button><button><i>I</i></button><button>H</button><button>${I("list", 14)}</button><button>${I("link", 14)}</button></span>`;

  /* ── The bar of an open report, and the side panel ── */
  const toolbar = (o) => { o = o || {}; return `<div class="rtool"><a class="iconbtn sm back" aria-label="Back to Reports">${I("left", 16)}</a><h1 class="trunc">${o.title || "Weekly performance"}</h1>
  <div class="acts"><span class="pill ${o.period ? "on" : ""}">${I("calendar", 15)} Last 7 days <small class="muted">vs the period before</small> ${I("down", 13)}</span>
    <button class="btn ${o.look ? "soft" : ""}">${I("sparkle", 16)} Look</button><button class="btn ${o.versions ? "soft" : ""}">${I("clock", 16)} Versions <span class="chip">${o.blank ? 0 : 4}</span></button>
    <button class="btn" ${o.blank ? "disabled" : ""}>${I("print", 16)} PDF</button><button class="btn ${o.share ? "soft" : ""}" ${o.blank ? `disabled title="Save a version first: a link shows a saved version"` : ""}>${I("link", 16)} Share</button>
    <button class="btn primary" ${o.blank ? `disabled title="Add a block first"` : ""}>${I("save", 16)} Save version</button></div></div>`; };
  const sheet = (title, body, foot) => `<aside class="sheet"><div class="sheet-head"><h3>${title}</h3><button class="iconbtn flat sm right" aria-label="Close">${I("x", 16)}</button></div><div class="sheet-body"><div class="col g16">${body}</div></div>${foot || ""}</aside>`;

  /* ── Share: one dialog, the same in all three ── */
  const shareDialog = () => `<div class="scrim"></div><div class="modal-center"><div class="modal" role="dialog" aria-label="Share"><h3>Share a public link</h3>
      <div class="col g16" style="margin-top:18px">
        ${C.field("Version", `<div class="select">${I("lock", 15)} Week 52 · Dec 18 – 24 · saved Dec 25</div>`)}
        <div class="rlink"><span class="trunc tn">creative.urjwan.com/r/9fQ2mC7xLt4HvKe8pRzW</span><button class="btn sm primary">${I("copy", 14)} Copy</button></div>
        <div class="row between wrap g8">${C.switch("<b>Link is on</b>", true)}<span class="muted" style="font-size:12.5px">Created Dec 25 by ${me}</span></div>
        ${C.field("Ends", `<div class="row between wrap g8">${C.seg(["7 days", "30 days", "90 days", "No end"], 1, "sm")}<span class="tn muted" style="font-size:12.5px">Jan 24, 2027</span></div>`)}
        ${C.callout("", "This version shows revenue and CML", "Anyone with the link can read them without signing in.", `<span class="nowrap">${C.switch("Hide CML", false, "sm")}</span>`)}
        <div class="rfacts"><span>${I("lock", 14)} A frozen copy: later uploads never change it</span><span>${I("eyeoff", 14)} No menu, no other page, no search engines</span></div>
      </div>
      <div class="foot-row"><button class="btn quiet">Open the page ${I("external", 14)}</button><button class="btn">Done</button></div></div></div>`;
  /** The public page: no sign-in, no shell, one frozen version. */
  const publicPage = (inner, v, wide) => `<div class="pub ${wide ? "wide" : ""}"><div class="pub-top"><span class="bdot" style="background:${brand.color}">${brand.name[0]}</span><b>${brand.name}</b><span class="muted hide-phone">Weekly performance</span>
      <span class="right row g8"><span class="chip outline hide-phone">${I("lock", 12)} ${v.name} · saved ${v.saved.split(",")[0]}</span><button class="btn sm">${I("download", 14)} PDF</button></span></div>
      ${inner}<div class="pub-foot">A saved copy from ${v.saved.split(",")[0]}, not live data · this link ends ${v.ends} · made with Wizard</div></div>
    ${q.get("frame") ? "" : `<div class="pub-gone"><div class="empty"><span class="art">${I("eyeoff", 30)}</span><h4>This link is not available</h4><p>It was switched off or has ended. Ask the person who sent it for a new one.</p></div><small class="muted">What a switched-off or ended link shows: no brand, no title, no numbers.</small></div>`}`;

  /* ── Access: assumed permissions, drawn as the Team page would list them ── */
  const access = () => `<div class="page-head"><div><h1>Access</h1><div class="sub">Assumed for the mockups · yours to decide</div></div></div>
    <div class="grid"><section class="card c7"><div class="card-head"><h3>Reports on the Team page</h3></div>
      ${C.table({ cols: [{ k: "p", label: "Permission", pin: true, fmt: (v, r) => `<b>${v}</b><small class="muted" style="display:block;white-space:normal">${r.d}</small>` }, { k: "v", label: "Viewer", fmt: (v) => C.check("", v) }, { k: "e", label: "Editor", fmt: (v) => C.check("", v) }, { k: "a", label: "Admin", fmt: () => C.check("", true, "dis") }],
        rows: [{ p: "Can open · Reports", d: "See the list, open a report and its versions, print a PDF", v: true, e: true }, { p: "Can change · Reports", d: "Create, edit, save a version, delete", v: false, e: true },
          { p: "Can share · Reports", d: "Create a public link, switch it off, set when it ends", v: false, e: false }] })}
      <div style="margin-top:16px">${C.callout("info", "Sharing is its own tick", "A public link is the first thing in Wizard visible without signing in, so it is not part of “can change”.")}</div></section>
      <section class="card c5"><div class="card-head"><h3>What each person meets</h3></div><div class="col g8">
        <div class="lrow"><span class="ic">${I("eye", 18)}</span><div><b>Can open only</b><small>Save version, Share and the editing controls are shown disabled, each with its reason.</small></div></div>
        <div class="lrow"><span class="ic">${I("lock", 18)}</span><div><b>A block from a page closed to them</b><small>In the app the block reads “Budget is closed to you”, live or saved. A public link shows the whole version, which is why sharing is its own tick.</small></div></div>
        <div class="lrow"><span class="ic">${I("eyeoff", 18)}</span><div><b>No access to Reports</b><small>The menu item is hidden and the page refuses in the shell, like every gated page.</small></div></div>
        <div class="lrow"><span class="ic">${I("link", 18)}</span><div><b>Someone with a public link</b><small>One frozen version. No sign-in, no menu, no way to another page.</small></div></div></div></section>
      <section class="card c12"><div class="card-head"><h3>Where it sits</h3></div><p class="muted" style="max-width:760px">Its own item in the menu, between Pricing and Admin, with its own colour and the shortcut <kbd>G R</kbd>. One page (the list); a report is an entity page under it, so it gets Comments and Activity like a creative does. On the phone it is a seventh tab.</p></section></div>`;

  /* ── Lists shared by the three list pages ── */
  const REPORTS = [
    { name: "Weekly performance", recipe: "Last 7 days vs the 7 days before", blocks: ORDER, versions: 4, last: "Week 52 · Dec 25", link: "on", ends: "Jan 24", by: "Salma Idris", upd: "Dec 25", from: "Ready" },
    { name: "Monthly budget", recipe: "This month vs last month", blocks: ["figures", "pace", "trend", "text"], versions: 2, last: "November · Dec 1", link: "", by: "Omar Haddad", upd: "Dec 22", from: "Ready" },
    { name: "Creative review", recipe: "Last 30 days vs the 30 days before", blocks: ["figures", "ranked", "ranked", "insight", "text"], versions: 1, last: "Nov 24 – Dec 23 · Dec 24", link: "expired", ends: "Dec 24", by: "Salma Idris", upd: "Dec 24", from: "Ready" },
    { name: "Royal Oud launch, for the supplier", recipe: "Last 14 days vs the 14 days before", blocks: ["text", "figures", "cml"], versions: 0, last: "", link: "", by: "Salma Idris", upd: "Dec 23", from: "Blank" },
  ];
  const READY = [
    { name: "Weekly performance", recipe: "Last 7 days vs the 7 days before", blocks: ORDER, icon: "trendUp" },
    { name: "Monthly budget", recipe: "This month vs last month", blocks: ["figures", "pace", "trend", "text"], icon: "wallet" },
    { name: "Creative review", recipe: "Last 30 days vs the 30 days before", blocks: ["figures", "ranked", "ranked", "insight", "text"], icon: "image" },
  ];
  const linkChip = (r) => r.link === "on" ? `<span class="chip green"><i class="d"></i>On · ends ${r.ends}</span>` : r.link === "expired" ? `<span class="chip">Ended ${r.ends}</span>` : r.link === "off" ? `<span class="chip">Switched off</span>` : `<span class="faint">—</span>`;
  const linksCard = () => C.card("Shared links", C.table({ cols: [
      { k: "r", label: "Report", pin: true, fmt: (v, r) => `<b>${v}</b><small class="muted" style="display:block">${r.v}</small>` }, { k: "st", label: "Link", fmt: (v, r) => linkChip(r) },
      { k: "made", label: "Created" }, { k: "x", label: "", n: true, fmt: (v, r) => r.link === "on" ? `<span class="row g6" style="justify-content:flex-end"><button class="btn sm">${I("copy", 14)} Copy</button><button class="btn sm danger-soft">Switch off</button></span>` : `<button class="btn sm">New link</button>` }],
    rows: [{ r: "Weekly performance", v: "Week 52 · Dec 18 – 24", link: "on", ends: "Jan 24", made: "Dec 25 · Salma Idris" }, { r: "Weekly performance", v: "Week 51 · Dec 11 – 17", link: "expired", ends: "Dec 25", made: "Dec 18 · Salma Idris" }, { r: "Creative review", v: "Nov 24 – Dec 23", link: "expired", ends: "Dec 24", made: "Dec 24 · Salma Idris" }] }), { sub: "1 on" });
  /** A tiny picture of a report's blocks: "doc" stacks, "grid" tiles, "steps" numbers. */
  const mini = (blocks, layout) => `<span class="rmini ${layout}">${blocks.map((b, i) => `<i class="k-${b}">${layout === "steps" ? `<em>${i + 1}</em>` : ""}</i>`).join("")}</span>`;
  const readyCards = (layout, word) => `<div class="rready">${READY.map((r) => `<a class="card link rcard"><span class="row g8"><span class="ric">${I(r.icon, 18)}</span><span class="grow"><b>${r.name}</b><small class="muted">${r.recipe}</small></span></span>${mini(r.blocks, layout)}<span class="row between"><small class="muted">${r.blocks.length} ${word || "blocks"}</small><span class="go">Use ${I("arrowR", 14)}</span></span></a>`).join("")}
      <a class="card link rcard blank"><span class="ric">${I("plus", 18)}</span><b>Blank report</b><small class="muted">Start empty and add what you need</small></a></div>`;
  const emptyList = (layout, word) => `<div class="page-head"><div><h1>Reports</h1></div></div>
    <section class="card"><div class="empty"><span class="art">${I("report", 32)}</span><h4>No reports yet</h4><p>Build a report once. It refills with fresh numbers each time you open it, and a saved version keeps them as they were.</p></div></section>
    <div class="section-title">Start from a ready report <small>or from blank</small></div>${readyCards(layout, word)}`;

  /* ── Shell: C.shell() knows six modules; Reports is added here ── */
  function shell(crumb) {
    const b = document.body; b.dataset.module = "home"; b.dataset.title = "Reports"; C.shell(); b.dataset.module = "reports";
    document.querySelector(".hd-title").innerHTML = `<span class="mod"><i>${I("report", 15)}</i><span>Reports</span></span>${crumb ? `<span class="sep">›</span><b class="trunc">${crumb}</b>` : `<b class="hide-desktop">Reports</b>`}`;
    const link = `${here}?screen=list${q.get("theme") ? "&theme=" + q.get("theme") : ""}${q.get("frame") ? "&frame=1" : ""}`;
    const admin = document.querySelector('.sb-mod[data-k="admin"]');
    if (admin) admin.insertAdjacentHTML("beforebegin", `<a class="sb-mh on" href="${link}" style="--mc:var(--m-reports)"><i>${I("report", 17)}</i>Reports<kbd>G R</kbd></a>`);
    const dock = document.querySelector(".dock");
    if (dock) dock.lastElementChild.insertAdjacentHTML("beforebegin", `<a class="on" href="${link}" style="--mc:var(--m-reports)" title="Reports">${I("report", 20)}<span class="lbl">Reports</span></a>`);
  }
  /** The switcher above every mockup (mockup chrome, not part of the design). */
  const chrome = (letter, title) => { if (q.get("frame")) return "";
    const th = q.get("theme") === "dark" ? "dark" : "light", link = (l, s, t, on) => `<a class="${on ? "on" : ""}" href="${here}?screen=${s}&theme=${t}">${l}</a>`;
    return `<div class="mockbar"><b>${letter} · ${title}</b><span class="seg sm">${SCREENS.map(([l, s]) => link(l, s, th, screen === s)).join("")}</span>
      <span class="seg sm">${link("Light", screen, "light", th === "light")}${link("Dark", screen, "dark", th === "dark")}</span><a class="go" href="../reports-module/index.html">All three ${I("arrowR", 14)}</a></div>`; };
  const note = (html) => (q.get("frame") ? "" : `<div class="mocknote">${html}</div>`);
  /** Draw one screen. A screen returns { html, crumb, bare (no app shell), sheet (a side panel is open) }. */
  function mount(letter, title, S) {
    const app = document.getElementById("app"), s = (S[screen] || S.build)();
    app.innerHTML = chrome(letter, title) + s.html;
    if (s.sheet) app.classList.add("has-sheet");
    if (s.bare) { document.body.dataset.module = "reports"; document.body.classList.add("bare"); } else shell(s.crumb);
  }

  window.R = { toolbar, sheet, I, q, screen, data, delta, figure, B, KINDS, kind, TITLES, ORDER, VERSIONS, versionOf, stamp, head, periodPop, lookPop, insightSteps, textBar, shareDialog, publicPage, access,
    REPORTS, READY, linkChip, linksCard, mini, readyCards, emptyList, note, mount, usd0, me, brand };
})();
