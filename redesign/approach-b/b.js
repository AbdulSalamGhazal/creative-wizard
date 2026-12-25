/* Approach B · Console — shell, icons, charts, helpers.  window.B
   ════════════════════════════════════════════════════════════════════════
   PAGE SKELETON
     <body data-page="04-ads">            id from shared/screens.js; picks the lit menu line
       <main id="main"> …panes… </main>   add class="fixed" for a full-height frame whose panes scroll
       <script> …fill innerHTML with the helpers… </script>
     optional body attributes: data-nav="03-library.html" (light another menu line, e.g. on a detail page),
     data-shell="bare" (no menu: system + states sheets), data-plist="collapsed" (start with the page list folded: detail pages with an inspector), data-crumb="extra / path" (appended to the breadcrumb).
     The shell (top strip, icon rail, page list, status bar) is injected on DOMContentLoaded; then every
     B.draw() chart is rendered at its container's real width (and again on resize).

   HELPERS (all return HTML strings unless noted)
     B.ico(name)                       inline icon. names: Object.keys(B.icons)
     B.usd(v,d) B.sar(v,d) B.num(v,d) B.pct(v,d) B.x(v) B.k(v)   formatters (k = 31.5k)
     B.delta(v, goodWhenDown, pts)     "+8%" in good/bad colour (period change). pts=true → "+0.3 pt"
     B.gap(v, pctv)                    budget verdict "−$710 (−22%)" in ahead/behind colour (never good/bad)
     B.plat(key, off)                  2-letter platform mark (instagram facebook tiktok snapchat google)
     B.pc(key)                         css colour of a platform, e.g. "var(--p-tiktok)"
     B.status(s)                       dot + word (new active paused terminated)
     B.rate(r)                         Rate chip (Good Decent Bad "Not rated")
     B.stars(n)                        priority ★★☆
     B.avatar(name, lg)                initials tile
     B.chip(text, tone)                tone: good bad warn ahead behind acc plain
     B.tok(key, val, cls)              query-bar token  key:val ×
     B.seg(items, onIndex, cls)        segmented control, numbered. items: strings
     B.sw(label, on)   B.chk(label, on, off)   B.radio(label, on)
     B.legend(series, offIdx[])        numbered toggle chips. series: [{name,color}]
     B.pane(title, body, {meta, tools, flush, style, cls, id})   a pane: 28px header + body
     B.table(cols, rows, {total, rowCls(row,i), sub(row)→rows, cls, style})
         col: {k, t, num, f(v,row)→html, pin, bar:true|"css colour", heat:(v,row)→"h1".."h5"|"", blk, w, cls}
     B.spark(data, {w,h,color,step})   tiny line (svg)
     B.pace({plan, actual, expected, projected, tone:"ahead"|"behind"|"", n})   block pace bar with ▾ expected, hatched projection
     B.hbars(rows, {fmt, color, max})  rows: [[label, value, color?]] horizontal bars
     B.stack(parts, h)                 parts: [[value, color, title]] one stacked bar
     B.funnel(steps)                   steps: [[label, value]] honest lengths, % lost between, biggest drop marked
     B.heat(rowLabels, colLabels, values[r][c] 0..1, fmt)   heat grid
   CHARTS (svg strings; give them the pixel width)
     B.line({w,h,series:[{name,color,data,dash,step,area}],labels,fmt,cross,yMax,yMin,ref:{y,label}})
     B.bars({w,h,data,labels,color,colors,fmt,cross,diverge,toneOf(v)})
     B.bubble({w,h,points:[{x,y,r,label,color}],xfmt,yfmt,refY,xLabel,yLabel})
     B.walk({w,h,steps:[[label,value]],fmt})      first and last are totals, the rest are moves
     B.draw(id, (w)=>svg)              render into #id now + on resize (use this for every chart)

   MAIN CSS CLASSES (b.css)
     layout   .tiles (grid, 1px seams; set grid-template-columns inline) > .pane > .pane-h(.lbl .meta .tools) + .pane-b(.flush)
              .toolbar (.page-t .sep .sp)  .tabsbar > .on   .kpis > .kpi(.on .sm) > .kpi-l .kpi-v .kpi-s
     controls .btn(.primary .quiet .danger .icon .sm [disabled])  .seg  .input  .select  .unit  .field  .check  .switch
              .qbar + .tok   .chip   .dot   .plat   .kbd   .avatar   .callout(.warn .bad .info)
     tables   .tbl-wrap > table.tbl  (th/td .num .pin .blk .barc ; tr.sub .sel .faded ; tfoot = pinned Total)  .pager
     overlays .pop(.pop-h .pop-f .mi .msep)  .dialog(.dh .db .df .hints; .danger)  .scrim  .toast  .tip  .empty  .skel
     text     .lbl (mono uppercase label) .mono .num .dim .dim3 .ahead .behind .good .bad .acc .trunc
     lists    .list > a|div (.go small)   .kv (dt/dd)   .cmt(.reply)   .hb   .stack   .pace   .legend .lg
     phone    .hide-phone .only-phone ; .tiles collapse to one column and .kpis to two under 760px
   ════════════════════════════════════════════════════════════════════════ */
(function () {
  const CW = window.CW, F = CW.fmt;
  const B = (window.B = {});

  // ── icons (16 × 16, 1.5 stroke, square caps) ──────────────────────────
  B.icons = {
    home: "M2 7.5 8 2.5l6 5V14H9.5v-4h-3v4H2z", ads: "M2 3h12v8H2zM6 14h4M6.5 5.5v3l3-1.5z", budget: "M8 1.5v13M11 4.5H6.5a2 2 0 0 0 0 4h3a2 2 0 0 1 0 4H5",
    store: "M2.5 6.5 3.5 2.5h9l1 4M2.5 6.5h11v7h-11zM6.5 13.5v-4h3v4", pricing: "M3 2h10v12H3zM5.5 4.5h5M5.5 8h1M9.5 8h1M5.5 11h1M9.5 11h1", admin: "M8 1.5 13 3.5v4c0 3.5-2.5 6-5 7-2.5-1-5-3.5-5-7v-4z",
    search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM11 11l3.5 3.5", bell: "M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3", filter: "M2 3h12L9.5 8.5V13l-3 1V8.5z", cols: "M2.5 2.5h11v11h-11zM6 2.5v11M10 2.5v11",
    down: "M8 2v8M4.5 7 8 10.5 11.5 7M2.5 13.5h11", up: "M8 11V3M4.5 6 8 2.5 11.5 6M2.5 13.5h11", x: "M3.5 3.5l9 9M12.5 3.5l-9 9", l: "M10 3 5 8l5 5", r: "M6 3l5 5-5 5", d: "M3 6l5 5 5-5", u: "M3 10l5-5 5 5",
    more: "M3.5 8h.01M8 8h.01M12.5 8h.01", max: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10", link: "M6.5 9.5l3-3M7 4.5l1.5-1.5a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.5 1.5A2.5 2.5 0 0 1 4 9.5L5.5 8",
    cmp: "M5 2v12M11 2v12M5 5h6M5 11h6", canvas: "M2 2.5h4v3H2zM10 6.5h4v3h-4zM2 10.5h4v3H2zM6 4h2v8H6M8 8h2", msg: "M2.5 3h11v8H7l-3 2.5V11H2.5z", clock: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.5V8l2.5 1.5",
    plus: "M8 3v10M3 8h10", check: "M3 8.5 6.5 12 13 4.5", warn: "M8 2 14.5 13.5h-13zM8 6.5v3.5M8 12h.01", undo: "M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6", trash: "M3 4.5h10M6 4.5V2.5h4v2M4.5 4.5l.5 9h6l.5-9",
    edit: "M2.5 13.5 3 10.5 10.5 3l2.5 2.5L5.5 13z", cal: "M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3", menu: "M2.5 4h11M2.5 8h11M2.5 12h11", eye: "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
    lock: "M4 7.5h8v6H4zM5.5 7.5v-2a2.5 2.5 0 0 1 5 0v2", star: "M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z", copy: "M5.5 5.5h8v8h-8zM3 10.5h-.5v-8h8V3", save: "M2.5 2.5h9l2 2v9h-11zM5 2.5v4h5v-4M5 13.5v-4h6v4",
    swap: "M3 5.5h10M10.5 3 13 5.5 10.5 8M13 10.5H3M5.5 8 3 10.5 5.5 13", user: "M8 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 8 8zM3 14c0-2.5 2-4 5-4s5 1.5 5 4", play: "M5 3v10l8-5z", img: "M2.5 3h11v10h-11zM2.5 10.5l3-3 3 3 2-2 3 3", grid: "M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z",
    wand: "M3 13 10 6M9 3v2M8 4h2M13 7v2M12 8h2M12.5 2.5v1.5M11.75 3.25h1.5", info: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5V11M8 5h.01", sidebar: "M2.5 2.5h11v11h-11zM6 2.5v11",
  };
  B.ico = (n) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="${B.icons[n] || ""}"/></svg>`;

  // ── logo ───────────────────────────────────────────────────────────────
  B.mark = (s) => `<svg width="${s || 20}" height="${s || 20}" viewBox="0 0 20 20" aria-label="Wizard"><rect x="1" y="1" width="18" height="18" fill="none" stroke="var(--acc)" stroke-width="1.5"/><path d="M4.5 6 7.5 13.5 10 8l2.5 5.5L15.5 6" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"/></svg>`;
  B.wordmark = (size) => `<span class="wm" style="font:600 ${size || 15}px/1 var(--f-mono);letter-spacing:-.02em;display:inline-flex;align-items:flex-end;gap:.12em;color:var(--ink)">wizard<i style="display:inline-block;width:.55em;height:1em;background:var(--acc)"></i></span>`;

  // ── formatters ─────────────────────────────────────────────────────────
  const nd = (d) => (typeof d === "number" ? d : undefined);
  B.usd = (v, d) => F.usd(v, nd(d)); B.sar = (v, d) => F.sar(v, nd(d)); B.num = (v, d) => F.num(v, nd(d)); B.pct = (v, d) => F.pct(v, nd(d)); B.x = (v) => F.x(v);
  B.k = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1000 ? (v / 1000).toFixed(v >= 1e5 ? 0 : 1) + "k" : String(Math.round(v * 10) / 10));
  const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
  B.delta = (v, goodWhenDown, pts) => {
    if (v == null) return `<span class="delta dim3">—</span>`;
    const up = v > 0, good = goodWhenDown ? !up : up;
    const txt = pts ? sign(v) + Math.abs(v).toFixed(1) + " pt" : sign(v) + Math.round(Math.abs(v) * 100) + "%";
    return `<span class="delta ${v === 0 ? "dim" : good ? "good" : "bad"}" title="${up ? "up" : "down"} against the previous period">${txt}</span>`;
  };
  B.gap = (v, p, unit) => {
    const tone = v > 0 ? "ahead" : v < 0 ? "behind" : "dim";
    const money = unit === "sar" ? F.num(Math.abs(v)) + " SAR" : unit === "x" ? Math.abs(v).toFixed(2) + "×" : F.usd(Math.abs(v));
    return `<span class="delta ${tone}" title="${v > 0 ? "ahead of" : "behind"} the plan">${sign(v)}${money}${p != null ? ` (${sign(p)}${Math.round(Math.abs(p) * 100)}%)` : ""}</span>`;
  };
  const P = Object.fromEntries(CW.platforms.map((p) => [p.key, p]));
  B.pc = (k) => `var(--p-${k})`;
  B.plat = (k, off) => `<span class="plat${off ? " off" : ""}" style="background:${B.pc(k)}" title="${P[k].label}">${P[k].short}</span>`;
  B.status = (s) => `<span class="st"><i class="dot ${s}"></i>${s}</span>`;
  B.rate = (r) => `<span class="chip ${{ Good: "good", Decent: "ahead", Bad: "bad" }[r] || ""}">${r === "Not rated" ? "n/r" : r}</span>`;
  B.stars = (n) => `<span class="stars" title="priority ${n} of 3">${"★".repeat(n)}<s>${"★".repeat(3 - n)}</s></span>`;
  B.avatar = (name, lg) => `<span class="avatar${lg ? " lg" : ""}" title="${name}">${name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>`;
  B.chip = (t, tone) => `<span class="chip ${tone || ""}">${t}</span>`;
  B.tok = (k, v, cls) => `<span class="tok ${cls || ""}">${k ? `<b>${k}:</b>` : "<b></b>"}<span>${v}</span><i class="x" title="remove">×</i></span>`;
  B.seg = (items, on, cls) => `<span class="seg ${cls || ""}">${items.map((t, i) => `<button class="${i === on ? "on" : ""}"><i>${i + 1}</i>${t}</button>`).join("")}</span>`;
  B.sw = (label, on) => `<label class="switch ${on ? "on" : ""}"><i></i>${label}</label>`;
  B.chk = (label, on, off) => `<label class="check ${on ? "on" : ""} ${off ? "off" : ""}"><i></i>${label}</label>`;
  B.radio = (label, on) => `<label class="check radio ${on ? "on" : ""}"><i></i>${label}</label>`;
  B.legend = (series, off) => `<div class="legend">${series.map((s, i) => `<span class="lg ${off && off.includes(i) ? "off" : ""}"><i>${i + 1}</i><u style="background:${s.color}"></u>${s.name}</span>`).join("")}</div>`;
  B.pane = (title, body, o) => {
    o = o || {};
    return `<section class="pane ${o.cls || ""}" ${o.id ? `id="${o.id}"` : ""} style="${o.style || ""}"><header class="pane-h"><span class="lbl">${title}</span>${o.meta ? `<span class="meta">${o.meta}</span>` : ""}${o.tools ? `<span class="tools">${o.tools}</span>` : ""}</header><div class="pane-b ${o.flush ? "flush" : ""}">${body}</div></section>`;
  };

  // ── table ──────────────────────────────────────────────────────────────
  B.table = (cols, rows, o) => {
    o = o || {};
    const maxOf = {};
    cols.forEach((c) => { if (c.bar) maxOf[c.k] = Math.max(1e-9, ...rows.map((r) => +r[c.k] || 0)); });
    const cell = (c, r, foot) => {
      const v = r[c.k];
      const cls = [c.num ? "num" : "", c.pin ? "pin" : "", c.blk ? "blk" : "", c.cls || ""];
      let st = "";
      if (c.bar && !foot && v) { cls.push("barc"); st = `--w:${Math.min(100, (v / maxOf[c.k]) * 100).toFixed(1)};${typeof c.bar === "string" ? `--bar:${c.bar};` : ""}`; }
      if (c.heat && !foot) cls.push(c.heat(v, r) || "");
      const html = v == null && !c.raw ? `<span class="dim3">—</span>` : c.f ? c.f(v, r, foot) : v;
      return `<td class="${cls.join(" ").trim()}" style="${st}">${html}</td>`;
    };
    const tr = (r, i, extra) => `<tr class="${(o.rowCls ? o.rowCls(r, i) || "" : "") + (extra || "")}">${cols.map((c) => cell(c, r)).join("")}</tr>`;
    const body = rows.map((r, i) => tr(r, i) + (o.sub && o.sub(r) ? o.sub(r).map((s) => tr(s, i, " sub")).join("") : "")).join("");
    const head = `<tr>${cols.map((c) => `<th class="${c.num ? "num" : ""} ${c.pin ? "pin" : ""} ${c.blk ? "blk" : ""}" style="${c.w ? `min-width:${c.w}px` : ""}">${c.t}${c.sorted ? `<span class="so">${c.sorted}</span>` : ""}</th>`).join("")}</tr>`;
    const foot = o.total ? `<tfoot><tr>${cols.map((c) => cell(c, o.total, true)).join("")}</tr></tfoot>` : "";
    return `<table class="tbl ${o.cls || ""}" style="${o.style || ""}"><thead>${o.head || ""}${head}</thead><tbody>${body}</tbody>${foot}</table>`;
  };

  // ── small charts (html) ────────────────────────────────────────────────
  B.spark = (data, o) => {
    o = o || {};
    const w = o.w || 64, h = o.h || 16, mx = Math.max(...data), mn = Math.min(...data), sp = mx - mn || 1;
    const X = (i) => (i / (data.length - 1)) * w, Y = (v) => h - 1 - ((v - mn) / sp) * (h - 2);
    let d = "";
    data.forEach((v, i) => { d += i === 0 ? `M0 ${Y(v).toFixed(1)}` : o.step ? `H${X(i).toFixed(1)}V${Y(v).toFixed(1)}` : `L${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; });
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:inline-block;vertical-align:middle"><path d="${d}" fill="none" stroke="${o.color || "var(--ink-2)"}" stroke-width="1"/><rect x="${w - 2}" y="${Y(data[data.length - 1]) - 1.5}" width="3" height="3" fill="${o.color || "var(--ink)"}"/></svg>`;
  };
  B.pace = (o) => {
    const n = o.n || 48, full = Math.max(o.plan, o.projected || 0, o.actual) * 1.02;
    const a = Math.round((o.actual / full) * n), p = o.projected ? Math.round((o.projected / full) * n) : a;
    const tone = o.tone ? `var(--${o.tone})` : "var(--ink-2)";
    let cells = "";
    for (let i = 0; i < n; i++) cells += `<i class="${i < a ? "f" : i < p ? "p" : ""}"></i>`;
    const car = (v, ch, t) => (v == null ? "" : `<span class="car" style="left:${((v / full) * 100).toFixed(1)}%" title="${t}">${ch}</span>`);
    return `<div class="pace" style="--tone:${tone}" role="img" aria-label="spent ${o.actual} of ${o.plan}, expected ${o.expected}, projected ${o.projected}"><div class="blocks">${cells}</div>${car(o.expected, "▾", "expected by now")}${car(o.plan, "◆", "the whole plan")}</div>`;
  };
  B.hbars = (rows, o) => {
    o = o || {};
    const mx = o.max || Math.max(...rows.map((r) => r[1]));
    return `<div class="hb">${rows.map((r) => `<span class="trunc">${r[0]}</span><span class="b"><i style="width:${((r[1] / mx) * 100).toFixed(1)}%;--c:${r[2] || o.color || "var(--acc)"}"></i></span><span class="v">${(o.fmt || B.num)(r[1])}</span>`).join("")}</div>`;
  };
  B.stack = (parts, h) => {
    const t = parts.reduce((s, p) => s + p[0], 0) || 1;
    return `<div class="stack" style="height:${h || 14}px">${parts.map((p) => `<i style="width:${((p[0] / t) * 100).toFixed(2)}%;background:${p[1]}" title="${p[2] || ""} ${Math.round((p[0] / t) * 100)}%"></i>`).join("")}</div>`;
  };
  B.funnel = (steps) => {
    const top = steps[0][1];
    const lost = steps.map((s, i) => (i ? 1 - s[1] / steps[i - 1][1] : 0));
    const worst = lost.indexOf(Math.max(...lost));
    return `<div class="col" style="gap:2px">${steps.map((s, i) => `${i ? `<div class="row mono" style="font-size:11px;padding-left:150px;color:${i === worst ? "var(--bad)" : "var(--ink-3)"}">↓ ${(lost[i] * 100).toFixed(1)}% lost${i === worst ? " · biggest drop" : ""}</div>` : ""}<div class="row"><span style="width:142px" class="trunc">${s[0]}</span><span style="flex:1;height:16px;background:var(--s3);position:relative"><i style="position:absolute;inset:0 auto 0 0;min-width:2px;width:${((s[1] / top) * 100).toFixed(2)}%;background:${i === worst ? "var(--bad)" : "var(--acc)"}"></i></span><span class="num mono" style="width:84px">${B.num(s[1])}</span></div>`).join("")}</div>`;
  };
  B.heat = (rl, cl, vals, fmt) => `<div style="display:grid;grid-template-columns:auto repeat(${cl.length},minmax(0,1fr));gap:1px;font:10px var(--f-mono);color:var(--ink-3)"><span></span>${cl.map((c) => `<span style="text-align:center">${c}</span>`).join("")}${rl.map((r, i) => `<span style="padding-right:6px;align-self:center">${r}</span>${vals[i].map((v) => `<span title="${fmt ? fmt(v) : v}" style="height:16px;background:color-mix(in srgb,var(--acc) ${Math.round(v * 92)}%,var(--s3))"></span>`).join("")}`).join("")}</div>`;

  // ── svg charts ─────────────────────────────────────────────────────────
  const nice = (mx) => { const p = Math.pow(10, Math.floor(Math.log10(mx || 1))); const n = mx / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  function frame(o, mn, mx, n) {
    const m = { l: 42, r: 10, t: 10, b: 20 }, w = o.w, h = o.h;
    const top = o.yMax != null ? o.yMax : nice(mx), bot = o.yMin != null ? o.yMin : Math.min(0, mn);
    const X = (i) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * (w - m.l - m.r)), Y = (v) => m.t + (1 - (v - bot) / (top - bot || 1)) * (h - m.t - m.b);
    const fmt = o.fmt || B.k;
    let g = "";
    for (let i = 0; i <= 4; i++) { const v = bot + ((top - bot) * i) / 4, y = Math.round(Y(v)) + 0.5; g += `<line class="${i === 0 ? "g-axis" : "g-grid"}" x1="${m.l}" x2="${w - m.r}" y1="${y}" y2="${y}"/><text class="g-t" x="${m.l - 6}" y="${y + 3}" text-anchor="end">${fmt(v)}</text>`; }
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - m.l) / 70))));
    for (let i = 0; i < n; i += every) { const x = Math.round(X(i)) + 0.5; g += `<line class="g-grid" x1="${x}" x2="${x}" y1="${m.t}" y2="${h - m.b}"/><text class="g-t" x="${x}" y="${h - 6}" text-anchor="middle">${o.labels ? String(o.labels[i]).replace(/^\d{4}-/, "") : i + 1}</text>`; }
    return { m, X, Y, g, fmt, top, bot };
  }
  const readout = (o, f, x, lines) => {
    const bw = 8 + Math.max(...lines.map((l) => l[0].length + l[1].length + 2)) * 6.1, bh = 8 + lines.length * 13;
    const bx = x + 8 + bw > o.w ? x - 8 - bw : x + 8;
    return `<rect class="g-box" x="${bx}" y="${f.m.t + 2}" width="${bw}" height="${bh}"/>${lines.map((l, i) => `<text class="g-t" x="${bx + 6}" y="${f.m.t + 15 + i * 13}" style="fill:${l[2] || "var(--ink-2)"}">${l[0]}</text><text class="g-t r" x="${bx + bw - 6}" y="${f.m.t + 15 + i * 13}" text-anchor="end">${l[1]}</text>`).join("")}`;
  };
  B.line = (o) => {
    const all = o.series.flatMap((s) => s.data), n = Math.max(...o.series.map((s) => s.data.length));
    const f = frame(o, Math.min(...all), Math.max(...all, o.ref ? o.ref.y : -Infinity), n);
    let s = f.g;
    if (o.ref) { const y = Math.round(f.Y(o.ref.y)) + 0.5; s += `<line x1="${f.m.l}" x2="${o.w - f.m.r}" y1="${y}" y2="${y}" stroke="var(--ink-2)" stroke-dasharray="6 3"/><text class="g-t" x="${o.w - f.m.r}" y="${y - 4}" text-anchor="end">${o.ref.label || ""}</text>`; }
    o.series.forEach((se) => {
      let d = "";
      se.data.forEach((v, i) => { const x = f.X(i).toFixed(1), y = (Math.round(f.Y(v)) + 0.5).toFixed(1); d += i === 0 ? `M${x} ${y}` : se.step ? `H${x}V${y}` : `L${x} ${y}`; });
      if (se.area) s += `<path d="${d}V${f.Y(f.bot)}H${f.X(0)}Z" fill="${se.color}" opacity=".12"/>`;
      s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="${se.w || 1.25}" ${se.dash ? `stroke-dasharray="${se.dash === true ? "4 3" : se.dash}"` : ""} shape-rendering="${se.step ? "crispEdges" : "auto"}"/>`;
    });
    if (o.cross != null) {
      const x = Math.round(f.X(o.cross)) + 0.5;
      s += `<line class="g-cross" x1="${x}" x2="${x}" y1="${f.m.t}" y2="${o.h - f.m.b}"/>`;
      o.series.forEach((se) => { if (se.data[o.cross] != null) s += `<rect x="${x - 2.5}" y="${f.Y(se.data[o.cross]) - 2.5}" width="5" height="5" fill="${se.color}" stroke="var(--s1)"/>`; });
      s += readout(o, f, x, [[o.labels ? String(o.labels[o.cross]) : "day " + (o.cross + 1), "", "var(--ink)"]].concat(o.series.map((se) => [se.name, f.fmt(se.data[o.cross]), se.color])));
    }
    return `<svg viewBox="0 0 ${o.w} ${o.h}" height="${o.h}">${s}</svg>`;
  };
  B.bars = (o) => {
    const vals = o.data.filter((v) => v != null), f = frame(o, Math.min(0, ...vals), Math.max(...vals, 0), o.data.length + 0);
    const n = o.data.length, bw = Math.max(2, ((o.w - f.m.l - f.m.r) / n) * 0.72), step = (o.w - f.m.l - f.m.r) / n;
    let s = f.g.replace(/<line class="g-grid" x1="(\d+\.5)" x2="\1"[^>]*\/>/g, "");
    const y0 = f.Y(0);
    o.data.forEach((v, i) => {
      if (v == null) return;
      const x = f.m.l + i * step + (step - bw) / 2, y = f.Y(v);
      const c = o.toneOf ? o.toneOf(v, i) : o.colors ? o.colors[i] : o.color || "var(--acc)";
      s += `<rect x="${x.toFixed(1)}" y="${Math.min(y, y0).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, Math.abs(y - y0)).toFixed(1)}" fill="${c}" shape-rendering="crispEdges"/>`;
    });
    if (o.cross != null && o.data[o.cross] != null) { const x = f.m.l + o.cross * step + step / 2; s += `<line class="g-cross" x1="${x}" x2="${x}" y1="${f.m.t}" y2="${o.h - f.m.b}"/>` + readout(o, f, x, [[o.labels ? String(o.labels[o.cross]) : "", f.fmt(o.data[o.cross]), "var(--ink)"]]); }
    return `<svg viewBox="0 0 ${o.w} ${o.h}" height="${o.h}">${s}</svg>`;
  };
  B.bubble = (o) => {
    const m = { l: 46, r: 14, t: 12, b: 30 }, xs = o.points.map((p) => p.x), ys = o.points.map((p) => p.y);
    const xm = nice(Math.max(...xs)), ym = nice(Math.max(...ys));
    const X = (v) => m.l + (v / xm) * (o.w - m.l - m.r), Y = (v) => m.t + (1 - v / ym) * (o.h - m.t - m.b);
    let s = "";
    for (let i = 0; i <= 4; i++) {
      const y = Math.round(Y((ym * i) / 4)) + 0.5, x = Math.round(X((xm * i) / 4)) + 0.5;
      s += `<line class="${i ? "g-grid" : "g-axis"}" x1="${m.l}" x2="${o.w - m.r}" y1="${y}" y2="${y}"/><text class="g-t" x="${m.l - 6}" y="${y + 3}" text-anchor="end">${(o.yfmt || B.k)((ym * i) / 4)}</text>`;
      s += `<line class="${i ? "g-grid" : "g-axis"}" x1="${x}" x2="${x}" y1="${m.t}" y2="${o.h - m.b}"/><text class="g-t" x="${x}" y="${o.h - m.b + 13}" text-anchor="middle">${(o.xfmt || B.k)((xm * i) / 4)}</text>`;
    }
    if (o.refY != null) { const y = Math.round(Y(o.refY)) + 0.5; s += `<line x1="${m.l}" x2="${o.w - m.r}" y1="${y}" y2="${y}" stroke="var(--behind)" stroke-dasharray="6 3"/><text class="g-t" x="${o.w - m.r}" y="${y - 4}" text-anchor="end" style="fill:var(--behind)">${o.refLabel || ""}</text>`; }
    o.points.forEach((p) => { const c = p.color || "var(--acc)"; s += `<rect x="${X(p.x) - p.r}" y="${Y(p.y) - p.r}" width="${p.r * 2}" height="${p.r * 2}" fill="${c}" fill-opacity=".18" stroke="${c}"/><text class="g-t r" x="${X(p.x) + p.r + 4}" y="${Y(p.y) + 3}">${p.label}</text>`; });
    s += `<text class="g-t" x="${o.w - m.r}" y="${o.h - 3}" text-anchor="end">${o.xLabel || ""} →</text><text class="g-t" x="${m.l}" y="9">↑ ${o.yLabel || ""}</text>`;
    return `<svg viewBox="0 0 ${o.w} ${o.h}" height="${o.h}">${s}</svg>`;
  };
  B.walk = (o) => {
    const m = { l: 46, r: 8, t: 14, b: 34 }, n = o.steps.length, fmt = o.fmt || B.k;
    let run = 0; const segs = o.steps.map((st, i) => { const tot = i === 0 || i === n - 1; const a = tot ? 0 : run, b = tot ? st[1] : run + st[1]; run = b; return { a, b, tot, v: st[1], label: st[0] }; });
    const mx = nice(Math.max(...segs.map((s) => Math.max(s.a, s.b)))), Y = (v) => m.t + (1 - v / mx) * (o.h - m.t - m.b), step = (o.w - m.l - m.r) / n, bw = step * 0.62;
    let s = "";
    for (let i = 0; i <= 4; i++) { const y = Math.round(Y((mx * i) / 4)) + 0.5; s += `<line class="${i ? "g-grid" : "g-axis"}" x1="${m.l}" x2="${o.w - m.r}" y1="${y}" y2="${y}"/><text class="g-t" x="${m.l - 6}" y="${y + 3}" text-anchor="end">${fmt((mx * i) / 4)}</text>`; }
    segs.forEach((g, i) => {
      const x = m.l + i * step + (step - bw) / 2, y1 = Y(Math.max(g.a, g.b)), y2 = Y(Math.min(g.a, g.b));
      const c = g.tot ? "var(--ink-2)" : g.v >= 0 ? "var(--ahead)" : "var(--behind)";
      s += `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y2 - y1).toFixed(1)}" fill="${c}" shape-rendering="crispEdges"/>`;
      if (i < n - 1) s += `<line class="g-cross" x1="${x + bw}" x2="${x + step}" y1="${Math.round(Y(g.b)) + 0.5}" y2="${Math.round(Y(g.b)) + 0.5}"/>`;
      s += `<text class="g-t r" x="${x + bw / 2}" y="${y1 - 4}" text-anchor="middle">${g.tot ? fmt(g.v) : (g.v > 0 ? "+" : "−") + fmt(Math.abs(g.v))}</text>`;
      const words = g.label.split(" "), half = Math.ceil(words.length / 2);
      s += `<text class="g-t" x="${x + bw / 2}" y="${o.h - m.b + 12}" text-anchor="middle">${words.slice(0, half).join(" ")}</text><text class="g-t" x="${x + bw / 2}" y="${o.h - m.b + 23}" text-anchor="middle">${words.slice(half).join(" ")}</text>`;
    });
    return `<svg viewBox="0 0 ${o.w} ${o.h}" height="${o.h}">${s}</svg>`;
  };
  const drawn = [];
  const paint = (d) => { const el = document.getElementById(d.id); if (el) { el.classList.add("ch"); el.innerHTML = d.fn(Math.max(160, Math.floor(el.clientWidth))); } };
  B.draw = (id, fn) => { const d = { id, fn }; drawn.push(d); if (B.ready) paint(d); };

  // ── shell ──────────────────────────────────────────────────────────────
  const KEYS = { "Home": "G H", "Overview": "G D", "Library": "G L", "Ads": "G A", "Campaigns": "G C", "Canvas": "G N", "Funnel": "G F", "Landing pages": "G P", "Analyzers · Compare": "T C", "Analyzers · Breakdown": "T B", "Analyzers · Fatigue": "T F", "Ads settings": "G E", "Daily": "B D", "Plan": "B P", "Extra costs": "B C", "Orders": "S O", "Insights": "S I", "Attribution": "S A", "Products": "S P", "Results": "P R", "Lab": "P L", "Brands": "A B", "Team": "A M", "Audit log": "A L" };
  const MOD_ICON = { home: "home", ads: "ads", budget: "budget", store: "store", pricing: "pricing", admin: "admin" };
  const ALIAS = { "05-creative": "03-library.html", "11-upload": "04-ads.html" };
  B.shell = function () {
    const body = document.body, page = body.dataset.page || "", main = document.querySelector("main");
    const bare = body.dataset.shell === "bare";
    const file = body.dataset.nav || ALIAS[page] || page + ".html";
    let mod = CW.nav.find((m) => m.pages.some((p) => p[1] === file)) || CW.nav[1];
    const cur = mod.pages.find((p) => p[1] === file);
    const app = document.createElement("div");
    app.className = "app" + (bare ? " bare" : "") + (body.dataset.plist === "collapsed" ? " collapsed" : "");
    app.style.setProperty("--brand", CW.brand.color);
    const scr = (window.CW_SCREENS || []).find((s) => s.id === page);
    const crumbTail = bare ? `<span>/</span><b>${scr ? scr.title.toLowerCase() : page}</b>` : `${cur && cur[0] === mod.label ? "" : `<span class="mid">/</span><span class="mid">${mod.label.toLowerCase()}</span>`}<span>/</span><b>${(cur ? cur[0] : "").toLowerCase().replace(" · ", " / ")}</b>${body.dataset.crumb ? `<span>/</span><b class="trunc">${body.dataset.crumb}</b>` : ""}`;
    const top = `<header class="top"><a class="mark" href="01-home.html" title="Wizard · Home">${bare ? B.wordmark(14) : B.mark(20)}</a>
      ${bare ? "" : `<button class="tb menu-btn" aria-label="Open the menu">${B.ico("menu")}</button>`}
      <div class="crumb"><button class="brand-sw" title="Switch brand"><i></i>${CW.brand.slug}<span class="dim3">▾</span></button>${crumbTail}</div>
      ${bare ? "" : `<div class="cmd" role="search">${B.ico("search")}<span>Search or jump…</span><span class="sp"></span><span class="kbd">⌘K</span></div>`}
      <div class="top-r">${bare ? `<a class="btn sm quiet" href="01-home.html">open the app →</a>` : `<button class="tb" aria-label="Notifications, 2 unread">${B.ico("bell")}<span class="pip">2</span></button><button class="tb" aria-label="Account: ${CW.user.name}">${B.avatar(CW.user.name)}</button>`}</div></header>`;
    const rail = bare ? "" : `<nav class="rail" aria-label="Modules">${CW.nav.map((m) => `<a href="${(m.pages.find((p) => p[1]) || [0, "#"])[1]}" class="${m === mod ? "on" : ""}" title="${m.label}" data-mod="${m.key}">${B.ico(MOD_ICON[m.key])}<span>${m.key === "ads" ? "ads" : m.label}</span></a>`).join("")}<span class="sp"></span><button title="Collapse the page list" data-collapse>${B.ico("sidebar")}</button></nav>`;
    const list = bare ? "" : `<aside class="plist" aria-label="${mod.label} pages"><div class="ph"><span class="lbl">${mod.label}</span><span class="kbd" title="first key of this module">${(KEYS[mod.pages[0][0]] || "G")[0]}</span></div>
      ${mod.pages.map((p) => { const sub = p[0].startsWith("Analyzers · "); const first = sub && p[0].endsWith("Compare"); return `${first ? `<div class="grp lbl">Analyzers</div>` : ""}<a href="${p[1] || "#"}" class="${p[1] === file ? "on" : ""} ${p[1] ? "" : "off"} ${sub ? "sub" : ""}" ${p[1] ? "" : `title="not in the mockup set"`}><span>${p[0].replace("Analyzers · ", "")}</span><span class="k">${KEYS[p[0]] || (mod.key === "pricing" && p[0] === "Plan" ? "P P" : "")}</span></a>`; }).join("")}
      <div class="pf"><span>? all shortcuts</span><span class="kbd">?</span></div></aside>`;
    const status = `<footer class="status"><span class="first"><i class="bdot"></i>${CW.brand.name}</span><span>Ad data through Dec 24 · Store through Dec 24</span><span class="hide-p">${body.dataset.range || CW.range.label}</span><span class="hide-p">Excluded: hidden</span><span class="r hide-p">B · Console</span><span class="${bare ? "r" : ""}"><span class="kbd" style="height:15px;border-bottom-width:1px">?</span> shortcuts</span></footer>`;
    app.innerHTML = top + rail + list;
    body.insertBefore(app, body.firstChild);
    app.appendChild(main);
    app.insertAdjacentHTML("beforeend", status);
    const col = app.querySelector("[data-collapse]");
    if (col) col.onclick = () => { app.classList.toggle("collapsed"); setTimeout(() => drawn.forEach(paint), 0); };
    const mb = app.querySelector(".menu-btn");
    if (mb) mb.onclick = () => app.classList.toggle("menu");
    B.ready = true;
    drawn.forEach(paint);
    let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => drawn.forEach(paint), 80); });
  };
  document.addEventListener("DOMContentLoaded", B.shell);
})();
