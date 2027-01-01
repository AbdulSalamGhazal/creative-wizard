/* Shared table for the three mockups. Invented brand and numbers; the columns,
   their order and the filters are today's Campaigns page. Each page passes only
   what it changes. Live: the view switch, the column list, the Budget filter. */
const BL = (() => {
  const Q = new URLSearchParams(location.search);
  const DAYS = 7;
  // ad set: name, platform, objective, active, spend, conv, revenue, impressions, clicks, creatives, own budget
  const S = (name, p, obj, on, spend, conv, rev, imp, clk, cr, budget) => ({ name, p, obj, on, spend, conv, rev, imp, clk, cr, budget });
  const DATA = [
    { name: "Winter sale", net: "meta", level: "campaign", type: "daily", budget: 240, sets: [
      S("Broad 25-44", "instagram", "Sales", true, 742, 41, 3118, 118400, 2130, 6), S("Broad 25-44", "facebook", "Sales", true, 518, 24, 1796, 96200, 1390, 6), S("Lookalike buyers", "instagram", "Sales", true, 371, 23, 1702, 51900, 1010, 4)] },
    { name: "Musk set launch", net: "meta", level: "adset", type: "daily", sets: [
      S("Broad women", "instagram", "Prospecting", true, 262, 11, 820, 44100, 760, 5, 60), S("Broad women", "facebook", "Prospecting", true, 139, 5, 361, 27800, 402, 5, 60), S("Perfume interest", "instagram", "Prospecting", true, 214, 8, 598, 33900, 571, 3, 45)] },
    { name: "Gift season", net: "tiktok", level: "adset", type: "lifetime", end: "2027-01-31", pace: .5, sets: [
      S("Spark videos", "tiktok", "Sales", true, 486, 19, 1387, 121000, 1630, 7, 1800), S("Cart visitors", "tiktok", "Retargeting", true, 233, 14, 1010, 38800, 720, 3, 1200)] },
    { name: "New year box", net: "snapchat", level: "campaign", type: "lifetime", end: "2027-01-15", pace: .55, budget: 1500, sets: [
      S("Saudi 18-34", "snapchat", "Awareness", true, 402, 9, 640, 186000, 1490, 4)] },
    { name: "Brand search", net: "google", level: "campaign", type: "daily", budget: 50, sets: [
      S("Brand terms", "google", "Sales", true, 318, 26, 2044, 9100, 1320, 1)] },
    { name: "Visitors 30 days", net: "meta", level: null, type: null, sets: [
      S("All visitors", "facebook", "Retargeting", false, 96, 4, 288, 14200, 231, 2)] },
    { name: "Ramadan teaser", net: "tiktok", level: "campaign", type: "daily", budget: null, sets: [
      S("Broad", "tiktok", "Awareness", false, null)] },
  ];
  const usd = (v) => v == null ? "—" : "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd0 = (v) => "$" + v.toLocaleString("en-US");
  const int = (v) => v == null ? "—" : v.toLocaleString("en-US");
  const pct = (v) => v == null ? "—" : (v * 100).toFixed(2) + "%";
  const div = (a, b) => b ? a / b : null;
  const sum = (rows) => { const t = { spend: 0, conv: 0, rev: 0, imp: 0, clk: 0, cr: 0 }; for (const r of rows) if (r.spend != null) for (const k in t) t[k] += r[k]; return t; };
  const used = (spend, budget, c) => { if (!budget || spend == null) return null; const u = c.type === "daily" ? spend / (budget * DAYS) : spend / budget; const b = c.type === "daily" ? u : u / c.pace; return { u, spend, base: c.type === "daily" ? budget * DAYS : budget, band: b < .8 ? "low" : b >= .95 ? "cap" : "" }; };
  // What one row knows about its budget.
  const ROWS = { campaign: [], kids: new Map(), adset: [] };
  for (const c of DATA) {
    const ran = c.sets.some((s) => s.spend != null), t = ran ? sum(c.sets) : { spend: null };
    const owners = [...new Map(c.sets.map((s) => [s.name, s.budget])).values()].filter(Boolean);
    const total = c.level === "adset" ? owners.reduce((a, b) => a + b, 0) : c.budget;
    const row = { kind: "campaign", c, name: c.name, objs: [...new Set(c.sets.map((s) => s.obj))], on: c.sets.some((s) => s.on), ps: [...new Set(c.sets.map((s) => s.p))], sets: c.sets.length, ...t, cr: ran ? Math.max(...c.sets.map((s) => s.cr)) : 0, budget: total, owners: owners.length, used: used(t.spend, total, c) };
    const kids = c.sets.map((s) => { const own = c.level === "adset"; const ownerSpend = own ? c.sets.filter((x) => x.name === s.name).reduce((a, x) => a + x.spend, 0) : t.spend;
      return { ...s, kind: "adset", c, name: `${c.name} ➤ ${s.name}${s.p === "instagram" ? " (IG)" : s.p === "facebook" ? " (FB)" : ""}`, short: `${s.name}${s.p === "instagram" ? " (IG)" : s.p === "facebook" ? " (FB)" : ""}`, objs: [s.obj], on: s.on, ps: [s.p], budget: own ? s.budget : c.budget, shared: c.level === "campaign", used: used(ownerSpend, own ? s.budget : c.budget, c) }; });
    ROWS.campaign.push(row); ROWS.kids.set(c, kids); ROWS.adset.push(...kids);
  }
  const by = (a, b) => (b.spend ?? -1) - (a.spend ?? -1);
  ROWS.campaign.sort(by); ROWS.adset = ROWS.adset.filter((r) => r.spend != null).sort(by); for (const k of ROWS.kids.values()) k.sort(by);

  const usedCell = (r) => r.used ? `<span class="${r.used.band || (r.shared ? "q" : "")}">${Math.round(r.used.u * 100)}%</span>` : "—";
  // Today's totals: every row that owns its budget, added as stated.
  const sumBudget = (top) => top.filter((r) => !r.shared).reduce((a, r) => ({ budget: a.budget + (r.budget || 0), spend: a.spend + (r.used ? r.used.spend : 0), base: a.base + (r.used ? r.used.base : 0) }), { budget: 0, spend: 0, base: 0 });
  const usedTotal = (top) => { const s = sumBudget(top); return s.base ? Math.round(s.spend / s.base * 100) + "%" : "—"; };
  const num = (key, label, f, off) => ({ key, label, n: true, off, cell: (r) => r.spend == null ? "—" : f(r), total: (t) => f(t) });
  const COLS = [
    { key: "parent", label: "Campaign", only: "adset", cell: (r) => `<span class="q2">${r.c.name}</span>` },
    { key: "objective", label: "Objective", cell: (r) => r.objs.map((o) => C.chip(o)).join(" ") },
    { key: "status", label: "Status", cell: (r) => `<span class="sdot ${r.on ? "" : "off"}"><i></i>${r.on ? "Active" : "Inactive"}</span>` },
    { key: "platform", label: "Platform", cell: (r) => r.ps.map((p) => C.plat(p, { sm: true })).join("&ensp;") },
    { key: "sets", label: "Ad sets", n: true, only: "campaign", cell: (r) => r.kind === "campaign" ? r.sets : "", total: (t, top) => top.reduce((a, r) => a + r.sets, 0) },
    { key: "cr", label: "Creatives", n: true, cell: (r) => r.spend == null ? "—" : r.cr, total: () => 24 },
    num("spend", "Spend", (r) => usd(r.spend)), num("imp", "Impr.", (r) => int(r.imp)), num("clk", "Clicks", (r) => int(r.clk)), num("conv", "Conv.", (r) => int(r.conv)), num("rev", "Revenue", (r) => usd(r.rev)),
    num("cpa", "CPA", (r) => usd(div(r.spend, r.conv))), num("roas", "ROAS", (r) => r.spend ? (r.rev / r.spend).toFixed(2) + "×" : "—"), num("aov", "AOV", (r) => usd(div(r.rev, r.conv))), num("ctr", "CTR", (r) => pct(div(r.clk, r.imp))), num("cpm", "CPM", (r) => usd(r.spend / r.imp * 1000)), num("cvr", "CvR", (r) => pct(div(r.conv, r.clk * .7))),
    { key: "last", label: "Last", n: true, cell: (r) => r.spend == null ? "—" : r.on ? "2026-12-31" : "2026-12-26" },
    ...[["lpv", "LP views"], ["atc", "ATC"], ["ap", "AP"], ["voc", "VOC"]].map(([k, l]) => num(k, l, (r) => ({ lpv: int(Math.round(r.clk * .7)), atc: int(r.conv * 4), ap: int(r.conv * 2), voc: pct(.7) })[k], true)),
    num("cpc", "CPC", (r) => usd(r.spend / r.clk), true),
    { key: "first", label: "First", n: true, off: true, cell: (r) => r.spend == null ? "—" : "2026-12-25" }, { key: "created", label: "Created", n: true, off: true, cell: () => "2026-12-20" },
    { key: "budget", label: "Budget", n: true, off: true, cell: (r) => r.budget == null ? "—" : `<span class="${r.shared ? "q" : ""}" title="${r.shared ? "The campaign's budget, shared by its ad sets" : ""}">${usd(r.budget)}</span>`, total: (t, top) => usd(sumBudget(top).budget) },
    { key: "used", label: "Used", n: true, off: true, cell: usedCell, total: (t, top) => usedTotal(top) },
  ];

  function mount(ap) {
    // ap: { cols(list) → list, filter: [[value,label]], test(row,value), filterOnAdSets, legend }
    const st = { view: Q.get("view") || "campaigns", pop: Q.get("pop") || "", pick: Q.get("pick") || "", shown: null };
    const cols = ap.cols(COLS.map((c) => ({ ...c })));
    st.shown = new Set(cols.filter((c) => !c.off).map((c) => c.key));
    const el = document.getElementById("app");
    const label = (v) => ap.filter.find((f) => f[0] === v)?.[1];
    const paint = () => {
      const lvl = st.view === "adsets" ? "adset" : "campaign";
      const mine = cols.filter((c) => !c.only || c.only === lvl), vis = mine.filter((c) => st.shown.has(c.key));
      const filt = lvl === "campaign" || ap.filterOnAdSets;
      const ok = (r) => !st.pick || !filt || ap.test(r, st.pick);
      const top = (lvl === "adset" ? ROWS.adset : ROWS.campaign).filter(ok);
      const tr = (r, kid) => `<tr class="${kid ? "kid" : ""}"><td class="pin"><b class="nm" title="${r.name}">${kid ? r.short : r.name}</b></td>${vis.map((c) => `<td class="${c.n ? "n" : ""} ${c.fresh ? "new" : ""}">${c.cell(r, { kid, lvl }) ?? ""}</td>`).join("")}</tr>`;
      const body = top.map((r) => tr(r) + (st.view === "grouped" ? ROWS.kids.get(r.c).map((k) => tr(k, true)).join("") : "")).join("");
      const t = sum(top);
      const old = el.querySelector(".tbl-wrap")?.scrollLeft ?? 0, oldList = el.querySelector(".colpop .list")?.scrollTop;
      const opts = (items, on) => `<div class="opts">${items.map((o) => `<span class="pill ${on === o ? "on" : ""}">${o}</span>`).join("")}</div>`;
      el.innerHTML = `<div class="top"><h1>Campaigns</h1><button class="btn sm">${C.icon("plus", 14)} New ad set</button><button class="btn sm primary">${C.icon("plus", 14)} New campaign</button></div>
      <div class="fbar"><span class="search">${C.icon("search", 15)} Search ${lvl === "adset" ? "ad sets" : "campaigns"}…</span><span class="pill">${C.icon("calendar", 14)} Dec 25 – Dec 31</span><span class="pill">All platforms ${C.icon("down", 12)}</span>
        <button class="pill ${st.pick && filt ? "on" : ""}" style="border:0;font:inherit;font-weight:600" data-pop="filter">${C.icon("filter", 14)} Filters${st.pick && filt ? ` <span class="cnt">1</span>` : ""}</button>
        ${st.pick && filt ? `<button class="pill tag" style="border:0;font:inherit;font-size:13px;font-weight:600" data-pick="">Budget: ${label(st.pick)} <span class="x">${C.icon("x", 11)}</span></button>` : ""}
        ${st.pop === "filter" ? `<div class="pop fpop"><div><h4>Objectives</h4>${opts(["Sales", "Prospecting", "Retargeting", "Awareness", "Activation"])}</div><div><h4>Status</h4>${opts(["Active", "Inactive"])}</div>${filt ? `<div class="${ap.filterFresh ? "mark" : ""}"><h4>Budget</h4><div class="opts">${ap.filter.map(([v, l]) => `<button class="pill ${st.pick === v ? "on" : ""}" style="border:0;font:inherit;font-weight:600" data-pick="${v}">${l}</button>`).join("")}</div></div>` : ""}</div>` : ""}</div>
      <section class="card flush"><div class="card-head" style="margin-bottom:8px"><h3>${lvl === "adset" ? "Ad sets" : "Campaigns"} <span class="q">${top.length}</span></h3><span class="seg sm">${[["campaigns", "Campaigns"], ["grouped", "With ad sets"], ["adsets", "Ad sets only"]].map(([v, l]) => `<button data-view="${v}" class="${st.view === v ? "on" : ""}">${l}</button>`).join("")}</span></div>
        <div class="frame"><button class="colbtn ${st.pop === "columns" ? "on" : ""}" aria-label="Columns" title="Columns" data-pop="columns">${C.icon("columns", 16)}</button>
        ${st.pop === "columns" ? `<div class="pop colpop"><header><b>Columns</b><small>${vis.length} of ${mine.length} shown · drag or use ↑↓</small></header><div class="list"><div class="it off">${C.icon("lock", 13)} ${lvl === "adset" ? "Ad set" : "Campaign"}<small>pinned</small></div>${mine.map((c) => `<button class="it ${st.shown.has(c.key) ? "" : "off"} ${c.fresh ? "hl" : ""}" data-col="${c.key}">${C.icon("drag", 13)}${C.check("", st.shown.has(c.key))}${c.label}${c.fresh ? `<small>${c.fresh}</small>` : ""}</button>`).join("")}</div><footer>Reset to default</footer></div>` : ""}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="pin">${lvl === "adset" ? "Ad set" : "Campaign"}</th>${vis.map((c, i) => `<th class="${c.n ? "n" : ""} ${c.fresh ? "new" : ""}" ${i === vis.length - 1 ? 'style="padding-right:46px"' : ""}>${c.label}${c.info ? `<span class="i" title="${c.info}">${C.icon("info", 13)}</span>` : ""}</th>`).join("")}</tr></thead>
        <tbody>${body}${top.length ? `<tr class="total"><td class="pin">Total</td>${vis.map((c) => `<td class="${c.n ? "n" : ""}">${c.total && (top.length === (lvl === "adset" ? ROWS.adset : ROWS.campaign).length || c.key !== "cr") ? c.total(t, top, lvl) : ""}</td>`).join("")}</tr>` : ""}</tbody></table>${top.length ? "" : `<div class="empty">No ${lvl === "adset" ? "ad sets" : "campaigns"} match these filters.</div>`}</div></div></section>`;
      const w = el.querySelector(".tbl-wrap"), L = el.querySelector(".colpop .list");
      w.scrollLeft = old;
      if (Q.get("scroll") && !paint.done && !st.pop) { const th = el.querySelector("th.new"); const pin = el.querySelector("th.pin").offsetWidth, room = w.clientWidth - pin; if (th) w.scrollLeft = th.offsetWidth > room && th.classList.contains("n") ? th.offsetLeft + th.offsetWidth - w.clientWidth + 46 : th.offsetLeft - pin - 6; }
      if (L) { if (oldList != null) L.scrollTop = oldList; else { const h = L.querySelector(".hl"); if (h) L.scrollTop = h.offsetTop - L.offsetTop - 110; } }
      paint.done = true;
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-view],[data-pop],[data-pick],[data-col]"); if (!b) return; const d = b.dataset;
      if (d.view) st.view = d.view;
      if (d.pop) st.pop = st.pop === d.pop ? "" : d.pop;
      if (d.pick !== undefined) st.pick = st.pick === d.pick ? "" : d.pick;
      if (d.col) st.shown.has(d.col) ? st.shown.delete(d.col) : st.shown.add(d.col);
      paint();
    });
    paint();
    document.fonts.ready.then(() => { paint.done = false; paint(); });
  }
  const after = (list, key, ...add) => { const i = list.findIndex((c) => c.key === key); return [...list.slice(0, i + 1), ...add, ...list.slice(i + 1)]; };
  const needed = () => `<span class="chip amber">Setup needed</span>`;
  return { mount, after, needed, usd, usd0, usedCell, sumBudget, usedTotal, ROWS };
})();
