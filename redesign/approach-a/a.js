/* Approach A · Ledger — shell, icons, charts, small helpers. Everything is on
   `window.A`. Pages render themselves with template strings from `window.CW`.

   PAGE SKELETON
     <body data-page="04-ads">            file id; the shell finds its module and tab in CW.nav
       optional: data-module="ads" data-tab="Library"   for a page outside the menu (creative page)
       optional: data-shell="none"                      no masthead (vignette sheets)
       <div class="wrap"> <header class="page-head"><div><h1>…</h1><p class="standing">…</p></div><div class="actions">…</div></header>
         <div class="toolbar">…</div>  <section class="sec"><div class="sec-head"><span class="sec-label">…</span><div class="tools">…</div></div>…</section>
       </div>
     The masthead and the footer are injected on DOMContentLoaded.
     Wrap each page script in an IIFE: a top-level `const top` or `const name` clashes with window globals.

   HELPERS (all return HTML/SVG strings unless noted)
     A.icon(name, size=16)                  inline SVG; names: see ICONS below
     A.logo(size=26) / A.mark(size=28)      wordmark with star / star in a circle
     A.plat(key, short=false)               platform mark: dot + label
     A.status(s)   A.rate(r)   A.stars(n)   status dot, Rate word, priority stars
     A.delta(v, {good:true|false|null, pts:false, text})   change vs previous period; v is a fraction (0.08 = +8%)
                                            good=true means "this direction is good" → green; false → red; null → grey
     A.gap(amountText, pct)                 Budget verdict "+$1,530 (+5%)" coloured ahead (blue) / behind (amber)
     A.avatar(name, cls)   A.tag(label, value, removable=true)   A.thumb(type, n, cls)
     A.dateBtn(label, sub)                  ‹ [Last 30 days  Nov 25 – Dec 24] ›
     A.platPick(onKeys, withGoogle)         platform choice buttons
     A.switchEl(label, on)   A.check(label, state)   state: true | false | "mixed" | "dis"
     A.seg([labels], onIndex, cls)          segmented control
     A.toolbar({range, plats, filters:n, tags:[[k,v]], excluded:false, extra:"html"})   the standard filter row
     A.platMetrics(creative, key)           derived full metric row for a creative on one platform (or "total")
     A.fmtDay(iso)                          "Dec 4"

   CHARTS  — mount with A.chart(el, w => svgString): renders at the element's width and again on resize.
     A.line({w,h, series:[{name,color,data,dashed,area}], labels:[iso], fmt, dual, endLabels, notes:[{i,text}], ref:{v,label}, max})
          thin lines, labels at the line ends (no legend), horizontal gridlines only. dual: series[0] left axis, series[1] right axis.
     A.bars({w,h, data:[n], labels:[..], color, fmt, colors:fn(v,i)})      thin vertical bars; negative values hang below a zero line
     A.spark(data, {w:72,h:20,color})
     A.bubble({w,h, pts:[{x,y,r,label,color}], xfmt, yfmt, xlabel, ylabel, ref:{v,label}})
     A.walk({w,h, steps:[[label,value],…], fmt})    first and last are totals, the rest are moves
     HTML charts (no mount needed):
     A.hbars(rows:[{label,value,color,note}], {fmt,max})     labelled horizontal bars
     A.stack(parts:[{label,value,color}], {legend:true})     one stacked bar
     A.pace({plan, actual, expected, projected, tone})       Budget pace bar: rule, fill, tick = expected, hollow dot = projected
     A.funnel(steps:[[label,n],…])                           honest lengths, % lost between steps, biggest drop marked
     A.heat(rows:[label], cols:[label], valueFn(r,c)→0..1)   heat grid

   MAIN CSS CLASSES (a.css)
     layout: .wrap .page-head .standing .actions .crumb .sec .sec-head .sec-label .tools .grid .c3…c12 .ruled-l
             .margin-layout > .main + .margin-col (right-hand margin column: comments, order, day panel)
     modifiers: .row (.fw = wrap) .sp .muted .faint .num .tn .serif .ar .phone-hide .desk-hide · .stats.sm/.md · .tbl.compact/.snug
     controls: .btn (.primary .accent .quiet .danger .sm .icon [disabled]) .input .select .unit .searchfield .check .radio .switch .seg .tabs
               .toolbar .datebtn .platbtn .tag .chip (.accent .ahead .behind .good .bad .warn .out) .kbd .field .label .reason
     data: .stats > .stat (.k .v .d .more; .on) .split   .tbl-frame(.tall) > table.tbl (th/td.num, .pin, .blk, tr.sub, tr.child, tr.faded, tfoot)
           .tbl-meta .pager .list .dl .kv .hbars .stack .stackrows .pace .funnel .heat .cal
     overlays: .pop(.float) .scrim > .dialog(.danger) .toast .tip .callout(.warn .bad .info) .empty .skel .comment .composer
*/
(function () {
  const CW = window.CW, F = CW.fmt;
  const A = (window.A = {});

  A.tokens = {
    light: { paper: "#F7F4EE", raised: "#FFFDF8", sunk: "#F0ECE3", ink: "#1B1A17", "ink-2": "#5F5B52", "ink-3": "#8C877B", line: "#E2DCD0", "line-2": "#CFC7B8", accent: "#1F4D3A", "accent-soft": "#E4ECE6", ahead: "#2456A6", "ahead-soft": "#E3EAF5", behind: "#B26A00", "behind-soft": "#F6EAD4", good: "#2F6B3F", bad: "#A1352B", warn: "#8A6A12", instagram: "#A8457A", facebook: "#3E6FB8", tiktok: "#2B2A27", snapchat: "#B8930A", google: "#B4483A", "series-1": "#1F4D3A", "series-2": "#2456A6", "series-3": "#B26A00", "series-4": "#8A4B6E", "series-5": "#5F5B52", "series-6": "#A1352B" },
    dark: { paper: "#151412", raised: "#1D1B18", sunk: "#100F0E", ink: "#EFEAE0", "ink-2": "#B3AC9E", "ink-3": "#7F796D", line: "#2E2B26", "line-2": "#433F38", accent: "#7FB89A", "accent-soft": "#1E2B24", ahead: "#7FA8E8", "ahead-soft": "#1B2536", behind: "#E0A546", "behind-soft": "#33270F", good: "#7DBB8B", bad: "#E08A7E", warn: "#D9BC5A", instagram: "#D67FAE", facebook: "#7FA8E8", tiktok: "#D9D4C8", snapchat: "#E3C445", google: "#E08A7E", "series-1": "#7FB89A", "series-2": "#7FA8E8", "series-3": "#E0A546", "series-4": "#C792B4", "series-5": "#B3AC9E", "series-6": "#E08A7E" },
  };

  // ── Icons ───────────────────────────────────────────────────────────────
  const ICONS = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    down: '<path d="m6 9 6 6 6-6"/>', left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>', up: '<path d="m6 15 6-6 6 6"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    columns: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M9.5 5v14M14.5 5v14"/>',
    download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/>',
    upload: '<path d="M12 16V5m0 0-4 4m4-4 4 4M5 19h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    calendar: '<rect x="4" y="6" width="16" height="14" rx="1"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
    compare: '<path d="M8 4v16M16 4v16M3 8l5-4 5 4M11 16l5 4 5-4"/>',
    canvas: '<rect x="3" y="4" width="7" height="5" rx="1"/><rect x="14" y="15" width="7" height="5" rx="1"/><path d="M10 6.5h3a2 2 0 0 1 2 2V15"/>',
    comment: '<path d="M5 5h14v11H10l-5 4z"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    alert: '<path d="M12 4 3 19h18z"/><path d="M12 10v4M12 17v.01"/>',
    info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.01"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    more: '<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>',
    external: '<path d="M14 5h5v5M19 5l-8 8M11 7H6v11h11v-5"/>',
    undo: '<path d="M8 8H4V4M4 8a8 8 0 1 1-1 6"/>',
    lock: '<rect x="6" y="11" width="12" height="9" rx="1"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.5"/>',
    play: '<path d="M8 5v14l11-7z"/>', image: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="m4 16 5-5 4 4 3-3 4 4"/>',
    layers: '<path d="m12 4 9 5-9 5-9-5z"/><path d="m3 14 9 5 9-5"/>',
    bookmark: '<path d="M7 4h10v16l-5-4-5 4z"/>', sliders: '<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>',
    store: '<path d="M4 9 5.5 4h13L20 9M5 9v11h14V9M4 9h16"/>', user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 8-8M16 6l2 2"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', out: '<path d="M10 5H5v14h5M15 8l4 4-4 4M19 12H9"/>',
    spark: '<path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>', move: '<path d="M4 9h13l-3-3M20 15H7l3 3"/>',
  };
  A.icon = (n, s) => `<svg class="ic" width="${s || 16}" height="${s || 16}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ""}</svg>`;
  const STAR = "M12 1.5C12.9 8 16 11.1 22.5 12 16 12.9 12.9 16 12 22.5 11.1 16 8 12.9 1.5 12 8 11.1 11.1 8 12 1.5Z";
  A.star = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}" fill="currentColor"/></svg>`;
  A.mark = (s) => `<svg width="${s || 28}" height="${s || 28}" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="none" stroke="currentColor" stroke-width="1"/><path transform="translate(6 6) scale(.8333)" d="${STAR}" fill="currentColor"/></svg>`;
  A.logo = (s) => `<span class="logo" style="font-size:${s || 26}px">${A.star(Math.round((s || 26) * 0.62))}<span>Wizard</span></span>`;

  // ── Small helpers ───────────────────────────────────────────────────────
  const P = Object.fromEntries(CW.platforms.map((p) => [p.key, p]));
  A.plat = (k, short) => `<span class="plat" style="--c:var(--p-${k})"><i></i>${short ? P[k].short : P[k].label}</span>`;
  A.status = (s) => `<span class="st st-${s}"><i></i>${s[0].toUpperCase() + s.slice(1)}</span>`;
  A.rate = (r) => `<span class="rate rate-${r === "Good" ? "good" : r === "Decent" ? "decent" : r === "Bad" ? "bad" : "none"}">${r}</span>`;
  A.stars = (n) => `<span class="stars" title="Priority ${n} of 3">${"★".repeat(n)}<s>${"★".repeat(3 - n)}</s></span>`;
  A.delta = (v, o) => {
    o = o || {};
    if (v == null) return `<span class="delta flat">—</span>`;
    const up = v >= 0, txt = o.text || (up ? "+" : "−") + (o.pts ? Math.abs(v).toFixed(1) + " pt" : Math.round(Math.abs(v) * 100) + "%");
    const cls = o.good == null ? "flat" : (up ? o.good : !o.good) ? "good" : "bad";
    return `<span class="delta ${cls}" title="against the previous period">${up ? "▲" : "▼"} ${txt.replace(/^[+−]/, "")}</span>`;
  };
  A.gap = (txt, pct) => `<span class="tone-${pct >= 0 ? "ahead" : "behind"} tn" title="${pct >= 0 ? "ahead of" : "behind"} plan">${txt} (${pct >= 0 ? "+" : "−"}${Math.abs(Math.round(pct * 100))}%)</span>`;
  A.avatar = (name, cls) => `<span class="avatar ${cls || ""}${name === "System" || name === "—" ? " sys" : ""}">${name === "System" ? "✦" : name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>`;
  A.tag = (k, v, rm) => `<span class="tag">${v != null ? `<b>${k}</b>${v}` : k}${rm === false ? "" : `<span class="x">${A.icon("x", 11)}</span>`}</span>`;
  A.thumb = (type, n, cls) => `<span class="thumb t${(n % 4) + 1} ${cls || ""}">${A.icon(type === "video" ? "play" : type === "slides" ? "layers" : "image", cls ? 28 : 14)}</span>`;
  A.dateBtn = (label, sub) => `<span class="datebtn"><button title="Step back">${A.icon("left", 14)}</button><span class="main">${A.icon("calendar", 14)}${label}${sub ? `<small>${sub}</small>` : ""}${A.icon("down", 12)}</span><button title="Step forward">${A.icon("right", 14)}</button></span>`;
  A.platPick = (on, google) => `<span class="plats">${CW.platforms.filter((p) => google || p.key !== "google").map((p) => `<button class="platbtn${!on || on.includes(p.key) ? " on" : ""}" style="--c:var(--p-${p.key})" title="${p.label}"><i></i><span>${p.label}</span></button>`).join("")}</span>`;
  A.switchEl = (label, on) => `<span class="switch${on ? " on" : ""}"><i></i>${label}</span>`;
  A.check = (label, st) => `<span class="check${st === true ? " on" : st === "mixed" ? " mixed" : st === "dis" ? " dis" : ""}"><i></i>${label}</span>`;
  A.seg = (labels, on, cls) => `<span class="seg ${cls || ""}">${labels.map((l, i) => `<button class="${i === on ? "on" : ""}">${l}</button>`).join("")}</span>`;
  A.toolbar = (o) => `<div class="toolbar">${A.dateBtn(o.range || CW.range.label, o.sub === undefined ? "Nov 25 – Dec 24" : o.sub)}${o.plats === false ? "" : A.platPick(o.plats, o.google)}
    ${o.filters == null ? "" : `<button class="btn">${A.icon("filter", 14)}Filters${o.filters ? `<span class="count-pill">${o.filters}</span>` : ""}</button>`}
    ${(o.tags || []).map((t) => A.tag(t[0] + ": ", t[1])).join("")}${(o.tags || []).length ? `<a class="link muted" style="font-size:12px">Clear</a>` : ""}
    ${o.extra || ""}<span class="sp"></span>${o.excluded == null ? "" : A.switchEl("Excluded records", o.excluded)}</div>`;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  A.fmtDay = (iso) => MON[+iso.slice(5, 7) - 1] + " " + +iso.slice(8, 10);

  /** A creative's full metric row on one platform, or on "total". Derived, stable. */
  A.platMetrics = (c, key) => {
    const one = (k, p) => {
      const r = CW.rng(c.name.length * 131 + k.length * 17 + Math.round(p[0]));
      const cpm = 5 + r() * 4, impr = (p[0] / cpm) * 1000, clicks = impr * p[2], conv = p[0] / p[3], lpv = clicks * (0.62 + r() * 0.16);
      const vid = c.type === "video";
      return { spend: p[0], revenue: p[0] * p[1], impr, clicks, conv, lpv, hookN: vid ? impr * (0.24 + r() * 0.16) : 0, holdN: vid ? impr * (0.07 + r() * 0.06) : 0, compN: vid ? impr * (0.02 + r() * 0.03) : 0, vImpr: vid ? impr : 0 };
    };
    let t = null;
    const keys = key === "total" ? Object.keys(c.plats) : [key];
    for (const k of keys) {
      const p = c.plats[k];
      if (!p) continue;
      const m = one(k, p);
      if (!t) t = m; else for (const f in m) t[f] += m[f];
    }
    if (!t) return null;
    const roas = t.revenue / t.spend;
    return Object.assign(t, { roas, ctr: t.clicks / t.impr, cpm: (t.spend / t.impr) * 1000, cpc: t.spend / t.clicks, cpa: t.spend / t.conv, voc: t.lpv / t.clicks, cvr: t.conv / t.lpv,
      hook: t.vImpr ? t.hookN / t.vImpr : null, hold: t.vImpr ? t.holdN / t.vImpr : null, comp: t.vImpr ? t.compN / t.vImpr : null,
      rate: t.spend < 500 ? "Not rated" : roas >= 4 ? "Good" : roas >= 2 ? "Decent" : "Bad", status: key === "total" ? c.status : c.status });
  };

  // ── Charts ──────────────────────────────────────────────────────────────
  function nice(max) {
    if (!(max > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(max))), m = max / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 8 ? 8 : 10) * p;
  }
  const short = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(Math.abs(v) < 1e4 ? 1 : 0).replace(/\.0$/, "") + "k" : (Math.round(v * (Math.abs(v) < 10 ? 100 : Math.abs(v) < 100 ? 10 : 1)) / (Math.abs(v) < 10 ? 100 : Math.abs(v) < 100 ? 10 : 1)).toString());
  A.short = short;
  A.chart = (el, fn) => {
    if (typeof el === "string") el = document.querySelector(el);
    if (!el) return;
    el.classList.add("chart");
    const draw = () => { el.innerHTML = fn(Math.max(280, el.clientWidth)); };
    draw();
    let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 80); });
  };
  A.line = (o) => {
    const w = o.w || 800, h = o.h || 260, narrow = w < 520;
    const fmt = o.fmt || short, fmt2 = o.fmt2 || fmt;
    const endL = o.endLabels !== false && !o.dual;
    const padL = 40, padR = o.dual ? 44 : endL ? (narrow ? 74 : 124) : 8, padT = 14, padB = 24;
    const n = o.series[0].data.length;
    const groups = o.dual ? [[o.series[0]], [o.series[1]]] : [o.series];
    const max = groups.map((g) => nice(o.max || Math.max(...g.flatMap((s) => s.data)) * 1.05));
    const gi = (s) => (o.dual ? o.series.indexOf(s) : 0);
    const X = (i) => padL + ((w - padL - padR) * i) / Math.max(1, n - 1);
    const Y = (v, g) => padT + (h - padT - padB) * (1 - v / max[g || 0]);
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`;
    for (let t = 0; t <= 4; t++) {
      const y = Y((max[0] * t) / 4);
      s += `<line class="${t ? "ch-grid" : "ch-base"}" x1="${padL}" x2="${w - padR}" y1="${y}" y2="${y}"/>`;
      s += `<text class="ch-tick" x="${padL - 8}" y="${y + 4}" text-anchor="end" ${o.dual ? `style="fill:${o.series[0].color}"` : ""}>${fmt((max[0] * t) / 4)}</text>`;
      if (o.dual) s += `<text class="ch-tick" x="${w - padR + 8}" y="${y + 4}" style="fill:${o.series[1].color}">${fmt2((max[1] * t) / 4)}</text>`;
    }
    if (o.labels) {
      const k = narrow ? 3 : 6;
      for (let j = 0; j <= k; j++) {
        const i = Math.round(((n - 1) * j) / k);
        s += `<text class="ch-tick" x="${X(i)}" y="${h - 6}" text-anchor="${j === 0 ? "start" : j === k ? "end" : "middle"}">${A.fmtDay(o.labels[i])}</text>`;
      }
    }
    if (o.ref) { const y = Y(o.ref.v); s += `<line class="ch-ref" x1="${padL}" x2="${w - padR}" y1="${y}" y2="${y}"/><text class="ch-note" x="${padL + 6}" y="${y - 5}">${o.ref.label}</text>`; }
    (o.notes || []).forEach((nt) => { const x = X(nt.i); s += `<line class="ch-ref" x1="${x}" x2="${x}" y1="${padT}" y2="${h - padB}"/><text class="ch-note" x="${x + 6}" y="${padT + 12}">${nt.text}</text>`; });
    const ends = [];
    o.series.forEach((se) => {
      const g = gi(se), pts = se.data.map((v, i) => `${X(i).toFixed(1)},${Y(v, g).toFixed(1)}`);
      if (se.area) s += `<polygon points="${padL},${h - padB} ${pts.join(" ")} ${X(n - 1)},${h - padB}" style="fill:${se.color};opacity:.08"/>`;
      s += `<polyline points="${pts.join(" ")}" fill="none" style="stroke:${se.color}" stroke-width="${se.dashed ? 1.25 : 1.5}" ${se.dashed ? 'stroke-dasharray="4 3"' : ""} stroke-linejoin="round"/>`;
      s += `<circle cx="${X(n - 1)}" cy="${Y(se.data[n - 1], g)}" r="2.5" style="fill:${se.color}"/>`;
      ends.push({ y: Y(se.data[n - 1], g), se, g });
    });
    if (endL) {
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
      const over = ends.length ? ends[ends.length - 1].y - (h - padB) : 0;
      if (over > 0) ends.forEach((e) => (e.y -= over));
      ends.forEach((e) => { s += `<text class="ch-end" x="${w - padR + 8}" y="${e.y + 4}" style="fill:${e.se.color}">${e.se.name}${narrow || o.endValue === false ? "" : `<tspan style="fill:var(--ink-3);font-weight:400"> ${fmt(e.se.data[n - 1])}</tspan>`}</text>`; });
    } else if (o.dual) {
      o.series.forEach((se, i) => { const k = Math.round(n * (i ? 0.72 : 0.3)); s += `<text class="ch-end" x="${X(k)}" y="${Y(se.data[k], i) - 9}" text-anchor="middle" style="fill:${se.color}">${se.name}</text>`; });
    }
    return s + "</svg>";
  };
  A.bars = (o) => {
    const w = o.w || 800, h = o.h || 200, padL = 40, padR = 8, padT = 10, padB = 24, n = o.data.length;
    const fmt = o.fmt || short, vals = o.data.map((v) => (typeof v === "number" ? v : 0));
    const hi = nice(Math.max(0, ...vals)), lo = Math.min(0, ...vals) < 0 ? -nice(-Math.min(0, ...vals)) : 0;
    const Y = (v) => padT + (h - padT - padB) * (1 - (v - lo) / (hi - lo)), step = (w - padL - padR) / n, bw = Math.max(2, Math.min(10, step * 0.42));
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`;
    [hi, hi / 2, 0, ...(lo ? [lo] : [])].forEach((v) => { s += `<line class="${v === 0 ? "ch-base" : "ch-grid"}" x1="${padL}" x2="${w - padR}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ch-tick" x="${padL - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`; });
    o.data.forEach((v, i) => {
      const x = padL + step * i + step / 2;
      if (typeof v === "number") { const c = o.colors ? o.colors(v, i) : o.color || "var(--ink)"; s += `<rect x="${x - bw / 2}" y="${Math.min(Y(v), Y(0))}" width="${bw}" height="${Math.max(1, Math.abs(Y(v) - Y(0)))}" style="fill:${c}"/>`; }
      else s += `<circle cx="${x}" cy="${Y(0)}" r="1.5" style="fill:var(--ink-3)"/>`;
      if (o.labels && (n <= 12 || i % Math.ceil(n / (w < 520 ? 5 : 10)) === 0)) s += `<text class="ch-tick" x="${x}" y="${h - 6}" text-anchor="middle">${o.labels[i]}</text>`;
    });
    return s + "</svg>";
  };
  A.spark = (d, o) => {
    o = o || {}; const w = o.w || 72, h = o.h || 20, max = Math.max(...d), min = Math.min(...d), r = max - min || 1;
    const pts = d.map((v, i) => `${((w - 4) * i) / (d.length - 1) + 2},${(h - 4) * (1 - (v - min) / r) + 2}`);
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="vertical-align:middle"><polyline points="${pts.join(" ")}" fill="none" style="stroke:${o.color || "var(--ink-2)"}" stroke-width="1.25"/><circle cx="${w - 2}" cy="${pts[pts.length - 1].split(",")[1]}" r="1.8" style="fill:${o.color || "var(--ink)"}"/></svg>`;
  };
  A.bubble = (o) => {
    const w = o.w || 800, h = o.h || 320, padL = 46, padR = 16, padT = 14, padB = 34;
    const mx = nice(Math.max(...o.pts.map((p) => p.x)) * 1.1), my = nice(Math.max(...o.pts.map((p) => p.y)) * 1.1);
    const X = (v) => padL + ((w - padL - padR) * v) / mx, Y = (v) => padT + (h - padT - padB) * (1 - v / my);
    const xf = o.xfmt || short, yf = o.yfmt || short;
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`;
    for (let t = 0; t <= 4; t++) {
      s += `<line class="${t ? "ch-grid" : "ch-base"}" x1="${padL}" x2="${w - padR}" y1="${Y((my * t) / 4)}" y2="${Y((my * t) / 4)}"/><text class="ch-tick" x="${padL - 8}" y="${Y((my * t) / 4) + 4}" text-anchor="end">${yf((my * t) / 4)}</text>`;
      s += `<text class="ch-tick" x="${X((mx * t) / 4)}" y="${h - 16}" text-anchor="middle">${xf((mx * t) / 4)}</text>`;
    }
    if (o.xlabel) s += `<text class="ch-note" x="${w - padR}" y="${h - 2}" text-anchor="end">${o.xlabel}</text>`;
    if (o.ylabel) s += `<text class="ch-note" x="${padL + 6}" y="${padT + 8}">${o.ylabel}</text>`;
    if (o.ref) s += `<line class="ch-ref" x1="${padL}" x2="${w - padR}" y1="${Y(o.ref.v)}" y2="${Y(o.ref.v)}"/><text class="ch-note" x="${w - padR - 4}" y="${Y(o.ref.v) - 5}" text-anchor="end">${o.ref.label}</text>`;
    o.pts.forEach((p) => { s += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.r}" style="fill:${p.color || "var(--accent)"};fill-opacity:.14;stroke:${p.color || "var(--accent)"}" stroke-width="1.25"/><text class="ch-end" x="${X(p.x) + p.r + 5}" y="${Y(p.y) + 4}" style="fill:var(--ink)">${p.label}</text>`; });
    return s + "</svg>";
  };
  A.walk = (o) => {
    const w = o.w || 800, h = o.h || 280, padL = 46, padR = 8, padT = 22, padB = 40, st = o.steps, n = st.length, fmt = o.fmt || short;
    let run = 0; const segs = st.map(([label, v], i) => { const total = i === 0 || i === n - 1; const a = total ? 0 : run, b = total ? v : run + v; run = total ? v : b; return { label, v, a, b, total }; });
    const my = nice(Math.max(...segs.map((g) => Math.max(g.a, g.b))) * 1.05), Y = (v) => padT + (h - padT - padB) * (1 - v / my), step = (w - padL - padR) / n, bw = Math.min(46, step * 0.5);
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`;
    for (let t = 0; t <= 4; t++) s += `<line class="${t ? "ch-grid" : "ch-base"}" x1="${padL}" x2="${w - padR}" y1="${Y((my * t) / 4)}" y2="${Y((my * t) / 4)}"/><text class="ch-tick" x="${padL - 8}" y="${Y((my * t) / 4) + 4}" text-anchor="end">${fmt((my * t) / 4)}</text>`;
    segs.forEach((g, i) => {
      const x = padL + step * i + step / 2, top = Y(Math.max(g.a, g.b)), ht = Math.max(1, Math.abs(Y(g.a) - Y(g.b)));
      const c = g.total ? "var(--ink)" : g.v >= 0 ? "var(--ahead)" : "var(--behind)";
      s += `<rect x="${x - bw / 2}" y="${top}" width="${bw}" height="${ht}" style="fill:${c}" ${g.total ? "" : 'fill-opacity=".85"'}/>`;
      if (i < n - 1) s += `<line class="ch-ref" x1="${x + bw / 2}" x2="${x + step - bw / 2}" y1="${Y(g.b)}" y2="${Y(g.b)}"/>`;
      s += `<text class="ch-tick" x="${x}" y="${top - 6}" text-anchor="middle" style="fill:${g.total ? "var(--ink)" : c}">${g.total ? fmt(g.v) : (g.v >= 0 ? "+" : "−") + fmt(Math.abs(g.v))}</text>`;
      const words = g.label.split(" "), half = Math.ceil(words.length / 2), l1 = w < 700 && words.length > 1 ? words.slice(0, half).join(" ") : g.label, l2 = w < 700 && words.length > 1 ? words.slice(half).join(" ") : "";
      s += `<text class="ch-tick" x="${x}" y="${h - 22}" text-anchor="middle" style="fill:var(--ink-2)">${l1}</text>` + (l2 ? `<text class="ch-tick" x="${x}" y="${h - 9}" text-anchor="middle" style="fill:var(--ink-2)">${l2}</text>` : "");
    });
    return s + "</svg>";
  };
  A.hbars = (rows, o) => {
    o = o || {}; const max = o.max || Math.max(...rows.map((r) => r.value)), fmt = o.fmt || short;
    return `<div class="hbars">${rows.map((r) => `<span>${r.label}</span><span class="tr" style="--c:${r.color || "var(--ink)"}"><u style="width:${Math.max(0.5, (r.value / max) * 100)}%"></u></span><span class="val">${fmt(r.value)}${r.note ? `<small>${r.note}</small>` : ""}</span>`).join("")}</div>`;
  };
  A.stack = (parts, o) => {
    o = o || {}; const tot = parts.reduce((a, p) => a + p.value, 0) || 1;
    return `<div class="stack">${parts.map((p) => `<u style="--c:${p.color};flex:${p.value}" title="${p.label} ${Math.round((p.value / tot) * 100)}%"></u>`).join("")}</div>` +
      (o.legend ? `<div class="stack-legend">${parts.map((p) => `<span><i style="--c:${p.color}"></i>${p.label} <span class="tn">${Math.round((p.value / tot) * 100)}%</span></span>`).join("")}</div>` : "");
  };
  A.pace = (o) => {
    const max = Math.max(o.plan, o.projected || 0, o.actual) * 1.04, pc = (v) => ((v / max) * 100).toFixed(1) + "%";
    const tone = o.tone === "ahead" ? "var(--ahead)" : o.tone === "behind" ? "var(--behind)" : "var(--ink)";
    return `<div class="pace" style="--tone:${tone}" role="img" aria-label="pace against plan"><span class="rule" style="right:${(100 - (o.plan / max) * 100).toFixed(1)}%"></span><span class="planend" style="left:${pc(o.plan)}" title="Plan"></span><span class="fill" style="width:${pc(o.actual)}" title="So far"></span>${o.expected != null ? `<span class="exp" style="left:${pc(o.expected)}" title="Expected by now"></span>` : ""}${o.projected != null ? `<span class="proj" style="left:${pc(o.projected)}" title="Projected month end"></span>` : ""}</div>`;
  };
  A.paceKey = () => `<div class="pace-key"><span>▬ so far</span><span>│ expected by now</span><span>○ projected</span><span>╵ plan</span></div>`;
  A.funnel = (steps) => {
    const max = steps[0][1]; let worst = 0, wi = -1;
    steps.forEach((s, i) => { if (i) { const lost = 1 - s[1] / steps[i - 1][1]; if (lost > worst) { worst = lost; wi = i; } } });
    return `<div class="funnel">${steps.map((s, i) => (i ? `<span></span><span class="lost${i === wi ? " max" : ""}">↓ ${((s[1] / steps[i - 1][1]) * 100).toFixed(1)}% pass · ${(100 - (s[1] / steps[i - 1][1]) * 100).toFixed(1)}% lost${i === wi ? " — the biggest drop" : ""}</span>` : "") + `<span>${s[0]}</span><span><span class="bar" style="display:block;width:${Math.max(0.3, (s[1] / max) * 100)}%"></span></span><span class="num">${F.num(s[1])}</span>`).join("")}</div>`;
  };
  A.heat = (rows, cols, fn) => `<div class="heat" style="grid-template-columns:max-content repeat(${cols.length}, minmax(0,1fr))"><span></span>${cols.map((c) => `<span style="text-align:center">${c}</span>`).join("")}${rows.map((r, ri) => `<span style="padding-right:8px">${r}</span>` + cols.map((c, ci) => `<i style="opacity:${(0.06 + 0.94 * fn(ri, ci)).toFixed(2)}" title="${r} ${c}"></i>`).join("")).join("")}</div>`;

  // ── Shell ───────────────────────────────────────────────────────────────
  A.shell = () => {
    const b = document.body, file = (b.dataset.page || "") + ".html";
    let mod = CW.nav.find((m) => m.pages.some((p) => p[1] === file));
    if (!mod && b.dataset.module) mod = CW.nav.find((m) => m.key === b.dataset.module);
    const tabOn = b.dataset.tab || (mod && (mod.pages.find((p) => p[1] === file) || [])[0]) || "";
    const first = (m) => (m.pages.find((p) => p[1]) || [0, "#"])[1];
    const mods = CW.nav.map((m) => `<a href="${first(m)}" class="${mod && m.key === mod.key ? "on" : ""}">${m.label}</a>`).join("");
    let tabs = "";
    if (mod && mod.pages.length > 1) {
      const seen = new Set();
      tabs = mod.pages.map((p) => {
        const hub = p[0].includes(" · ") ? p[0].split(" · ")[0] : null;
        if (hub) {
          if (seen.has(hub)) return "";
          seen.add(hub);
          const kids = mod.pages.filter((q) => q[0].startsWith(hub + " · "));
          return `<a href="${(kids.find((q) => q[1]) || [0, "#"])[1]}" class="${tabOn.startsWith(hub) ? "on" : ""}" title="${kids.map((k) => k[0].split(" · ")[1]).join(" · ")}">${hub}${A.icon("down", 11)}</a>`;
        }
        return `<a href="${p[1] || "#"}" class="${p[0] === tabOn ? "on" : ""}">${p[0]}</a>`;
      }).join("");
    }
    const index = CW.nav.map((m) => `<h5>${m.label}</h5>` + m.pages.map((p) => `<a class="pg${p[0] === tabOn && mod && mod.key === m.key ? " on" : ""}" href="${p[1] || "#"}"><span>${p[0]}</span>${A.icon("right", 14)}</a>`).join("")).join("");
    b.insertAdjacentHTML("afterbegin", `
      <header class="mast" style="--brand:${CW.brand.color}"><div class="mast-in">
        <div class="mast-row1">
          <a href="01-home.html">${A.logo(26)}</a>
          <nav class="mods" aria-label="Modules">${mods}</nav>
          <div class="mast-tools">
            <button class="brandsw" title="Switch brand"><i></i>${CW.brand.name}<span class="ar">${CW.brand.ar}</span>${A.icon("down", 12)}</button>
            <button class="searchbtn" title="Search (⌘K)">${A.icon("search", 15)}<span>Search or jump to…</span><span class="kbd">⌘K</span></button>
            <button class="iconbtn" title="Notifications">${A.icon("bell", 17)}<span class="badge">2</span></button>
            <button class="iconbtn" title="Account">${A.avatar(CW.user.name)}</button>
            <button class="iconbtn menubtn" title="Menu" onclick="document.body.classList.add('menu-open')">${A.icon("menu", 18)}</button>
          </div>
        </div>
        ${tabs ? `<nav class="mast-row2" aria-label="${mod.label} pages">${tabs}</nav>` : ""}
      </div></header>
      <div class="mindex"><div class="top">${A.logo(22)}<button class="iconbtn" onclick="document.body.classList.remove('menu-open')">${A.icon("x", 18)}</button></div>
        <div class="row" style="margin:6px 0 2px"><span class="brandsw"><i></i>${CW.brand.name}${A.icon("down", 12)}</span><span class="searchfield" style="flex:1"><span style="position:absolute;left:9px;color:var(--ink-3)">${A.icon("search", 15)}</span><input class="input" style="padding-left:30px;min-width:0" placeholder="Search"></span></div>${index}</div>`);
    if (!b.dataset.nofoot) b.insertAdjacentHTML("beforeend", `<footer class="foot"><span>Ad data through ${CW.brand.adsThrough}</span><span>Store data through Dec 24</span><span class="sp"></span><span>Days follow Saudi time</span><span>Press <span class="kbd">?</span> for shortcuts</span></footer>`);
  };
  document.addEventListener("DOMContentLoaded", () => { if (document.body.dataset.shell !== "none") A.shell(); });
})();
