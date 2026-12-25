/* Approach C · Studio — shell, icons, charts and component helpers.
   Everything hangs off `window.C`. Every helper RETURNS AN HTML/SVG STRING.

   PAGE SKELETON
     <body data-page="04-ads">            (optional data-module="ads|budget|store|pricing|admin|home",
                                           data-dock="ads" draws the dock popover open for that module)
       <main class="page" id="app"></main>
       <script> app.innerHTML = `…`; C.shell(); </script>
   C.shell()                        injects the left menu (logo, brand switcher, modules that open to their pages; any number
                                    open at once), the header (Module › Page, search, bell, avatar) and, on the phone, the bottom tab bar. Sets body[data-module].
                                    Entity pages not in CW.nav (e.g. 05-creative): add data-parent="03-library"
                                    data-title="Entity name" → crumb "Module › Library › Entity name", Library pill on.
                                    data-entity="1" adds a Comments button to the header on phone.

   ICONS / IDENTITY
   C.icon(name, size=18)            inline SVG, stroke = currentColor. Names: see ICONS below.
   C.logo(size=32, word=true)       the mark (+ wordmark)

   SMALL PARTS
   C.chip(text, tone)               tone: violet|blue|amber|green|red|orange|outline|mod|"" (grey)
   C.status(s)                      new|active|paused|terminated (any case) → chip with dot
   C.rate(r)                        Good|Decent|Bad|Not rated → chip
   C.stars(n)                       priority 1–3
   C.plat(key, {sm, label})         platform mark (+ label unless label:false). key: instagram|facebook|tiktok|snapchat|google|meta
   C.pg(key, "sm")                  the platform's logo tile alone (it goes before EVERY platform name; C.plat, platform pills,
                                    legends and hbars add it themselves, and shell() adds it to a bare name in a cell)
   C.pcolor(key)                    "var(--p-…)" for a platform
   C.delta(v, {invert, tone})       v = fraction (0.08 → "+8%"). invert: a drop is good (costs). tone: force "ahead"|"behind"|"flat"
   C.deltaText(text, tone)          delta pill with your own text; tone good|bad|ahead|behind|flat
   C.avatar(name, cls)              initials on a colour; cls: sm|lg
   C.thumb(creative|{type,product}, cls)   creative thumbnail tile; cls: sm|lg
   C.tipIcon(title)                 the ⓘ mark
   C.switch(label, on, cls)  C.check(label, on, cls)  C.radio(label, on)
   C.seg([labels], activeIndex, cls)        segmented control
   C.field(label, innerHtml)        label + control; controls are <div class="input|select|textarea">
   C.dateBar(label, sub)            date-range pill with ‹ › steppers
   C.platPills(onKeys[], withGoogle)        platform toggle pills
   C.kpi({icon,label,value,unit,delta,sub,spark,cls,extra})   KPI card body (wrap it in .card yourself)
   C.card(title, body, {tools, cls, sub})   a .card with a .card-head
   C.table({cols, rows, total, hover, cls}) cols: [{k, label, n:true (number), fmt:(v,row)=>html, pin:true, th:html}]
                                            rows: objects; total: object; hover: index of the row drawn hovered
   C.vig(caption, note, html, stageCls)     framed vignette (states sheet / system page)
   C.callout(tone, title, text, actionHtml) tone: ""(amber)|info|bad|ok
   C.pager(text, page, pages)

   CHARTS (all SVG unless noted; colours are CSS vars so both themes work)
   C.line({series:[{name,color,data,dash}], labels, w=760, h=260, area:"first"|"all"|false, fmt, tip:index, min, max, ref:{v,label}})
   C.spark(data, color, w=96, h=32, area=true)
   C.bars({items:[{label,value,color}], w=520, h=200, fmt, signed})      vertical, rounded tops; signed draws ± around a zero line
   C.donut({parts:[{label,value,color}], size=148, thick=20, center:html})
   C.bubble({items:[{label,x,y,r,color}], w, h, xfmt, yfmt, ref:{y,label}, xlabel, ylabel})
   C.heat({rows:[labels], cols:[labels], values:[[0..1]], color})       HTML grid
   C.walk({steps:[[label,value]], w, h, fmt})                           plan → actual waterfall; first/last are totals
   C.funnel({steps:[[label,value]], fmt})                               HTML, honest bar lengths + % lost between steps
   C.stack(parts:[{label,value,color}], h=16)                           HTML stacked bar (no legend)
   C.legend(parts:[{label,color,value}], plain)                         legend pills
   C.hbars(items:[{label,value,color,right}], {fmt, max})               HTML horizontal bars
   C.pace({plan, actual, expected, projected, tone:"ahead"|"behind"|"mod", sm})   HTML pace bar

   MAIN CSS CLASSES (c.css)
   layout: .page .page-head(.actions) .grid + .c3/.c4/.c5/.c6/.c7/.c8/.c12  .grid5  .row/.col(+ .g8 .wrap .between)  .bar (filter row)
   surfaces: .card(.flush .tint) .card-head(.tools)  .vig  .pop  .modal(.modal-center .scrim)  .sheet(.sheet-head .sheet-body)
   controls: .btn(.primary .soft .quiet .danger .danger-soft .sm [disabled])  .iconbtn(.flat .sm .on)  .pill(.on .add .tag .plat)
             .datepill  .seg(.sm)  .tabs>.tab(.on)  .switch(.on .sm)  .check(.on .dis)  .radio  .field  .input(.focus .err) .select .textarea  .search
   data: table.tbl inside .tbl-wrap (th/td .n numbers, .pin sticky name, tr.total, tr.hover, tr.sub, tr.dim, .grp/.g0/.gs column groups)
         .kpi(.md .sm .sel) .delta .chip .plat .stars .avatar .thumb .legend>.lg .hbar .stack .pace .cal .lrow .cmt .tl>.ev .callout .empty .sk .toast .tooltip
   text: .muted .faint .ahead .behind .good .bad .tn (tabular) .num (right + tabular) .trunc  .section-title  .eyebrow  .go (link with arrow)
   phone (≤760px): .grid collapses to one column, .bar scrolls sideways, .sheet becomes a stacked bottom sheet, dock → tab bar; .hide-phone / .hide-desktop
*/
(function () {
  const CW = window.CW, F = CW.fmt;
  let uid = 0;

  /* ── Icons ─────────────────────────────────────────────────────────────── */
  const ICONS = {
    home: "M3 11l9-7 9 7v8a2 2 0 0 1-2 2h-4v-6h-6v6H5a2 2 0 0 1-2-2z",
    ads: "M3 5h18v12H3zM8 21h8M12 17v4M10 8.5v5l4.5-2.5z",
    budget: "M12 3v18M16.5 7.5c-.8-1.2-2.4-2-4.5-2-2.5 0-4.5 1.2-4.5 3.2 0 4.4 9.5 2 9.5 6.4 0 2-2.2 3.4-5 3.4-2.300 0-4.200-.9-5-2.300",
    store: "M4 9l1.500-5h13L20 9M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9M4 9h16M9 20v-6h6v6",
    pricing: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8.500 7h7M8.500 12h.01M12 12h.01M15.500 12h.01M8.500 16h.01M12 16h.01M15.500 16h.01",
    admin: "M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6z",
    search: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4",
    bell: "M6 9a6 6 0 1 1 12 0c0 6 2.500 7 2.500 7h-17S6 15 6 9zM10 20a2.200 2.200 0 0 0 4 0",
    left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7", down: "M5 9l7 7 7-7", up: "M5 15l7-7 7 7",
    plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18", check: "M5 12.500l4.500 4.500L19 7.500",
    filter: "M4 6h16M7 12h10M10 18h4", columns: "M4 4h16v16H4zM9.500 4v16M14.500 4v16",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14", upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", star: "M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1 5.900L12 16.900 6.800 19.700l1-5.900L3.500 9.700l5.900-.800z",
    comment: "M4 5h16v11H9l-5 4z", clock: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7.500V12l3 2",
    compare: "M8 4v16M16 4v16M3 8l5-4 5 4M11 16l5 4 5-4", canvas: "M4 4h6v6H4zM14 14h6v6h-6zM10 7h4a3 3 0 0 1 3 3v4",
    link: "M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1",
    dots: "M5 12h.01M12 12h.01M19 12h.01", sort: "M8 5v14M4.500 8.500L8 5l3.500 3.500M16 19V5M12.500 15.500L16 19l3.500-3.500",
    expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
    edit: "M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4", eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z",
    eyeoff: "M4 4l16 16M9.900 5.800A9.300 9.300 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a16 16 0 0 1-3 3.700M6.300 7.400A15.500 15.500 0 0 0 2.500 12S6 18.500 12 18.500c1.300 0 2.500-.300 3.500-.700",
    info: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.500h.01", alert: "M12 4l9 16H3zM12 10v4.500M12 17.500h.01",
    user: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.500 20c1-3.500 4-5 7.500-5s6.500 1.500 7.500 5", users: "M9 5a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM2.500 20c.800-3 3.300-4.500 6.500-4.500s5.700 1.500 6.500 4.500M16 5.200a3.500 3.500 0 0 1 0 6.600M18 15.800c1.800.600 3 2 3.500 4.200",
    sun: "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400",
    moon: "M20 14.500A8 8 0 1 1 9.500 4a6.500 6.500 0 0 0 10.500 10.500z", camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 10.500a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
    key: "M8 12a4 4 0 1 1 0 .01M12 12h9M17 12v3.500M20 12v2.500", logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
    sparkle: "M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01", drag: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
    external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
    swap: "M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4", reserve: "M12 3l8 3v6c0 4.5-3.2 8-8 9-4.800-1-8-4.500-8-9V6zM12 8v8M9 10.500h4.500a1.500 1.500 0 0 1 0 3H9", trendUp: "M3 17l6-6 4 4 8-8M15 7h6v6", trendDown: "M3 7l6 6 4-4 8 8M15 17h6v-6",
    arrowR: "M5 12h14M13 6l6 6-6 6", arrowU: "M12 19V5M6 11l6-6 6 6", arrowD: "M12 5v14M6 13l6 6 6-6",
    refresh: "M20 11a8 8 0 0 0-14.500-4.500L4 8M4 4v4h4M4 13a8 8 0 0 0 14.500 4.500L20 16M20 20v-4h-4", lock: "M6 11h12v9H6zM8.500 11V7.500a3.500 3.500 0 0 1 7 0V11",
    image: "M4 5h16v14H4zM4 15l4.500-4.500 4 4 3-3L20 16M9 9.500h.01", video: "M4 6h12v12H4zM16 10l4.500-2.500v9L16 14", slides: "M7 4h13v13H7zM4 8v12h12",
    undo: "M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2", bolt: "M13 3L5 13.500h6L10 21l9-11h-6.500z", wallet: "M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7V6a2 2 0 0 1 2-2h10M16 13.500h.01",
    target: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7.500a4.500 4.500 0 1 1 0 9 4.500 4.500 0 0 1 0-9zM12 11.500h.01", cart: "M3 4h2.500l2 11h10.500l2-8H7M9.500 19.500h.01M17 19.500h.01",
    chart: "M4 20V5M4 20h16M8 16v-4M12 16V8M16 16v-6", box: "M4 8l8-4.500L20 8v8l-8 4.500L4 16zM4 8l8 4.500L20 8M12 12.500V20.500", play: "M7 4.500v15l12-7.500z", pause: "M8 5v14M16 5v14",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1", save: "M5 4h11l4 4v12H5zM8 4v5h7M8 20v-6h8v6", minus: "M5 12h14", fit: "M4 4h16v16H4zM9 9h6v6H9z", pin: "M12 21s-6.500-6-6.500-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11zM12 8a2.200 2.200 0 1 1 0 4.400A2.200 2.200 0 0 1 12 8z",
    truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7.500 19a1.800 1.800 0 1 1 0-3.600 1.800 1.800 0 0 1 0 3.600zM17.500 19a1.800 1.800 0 1 1 0-3.600 1.800 1.800 0 0 1 0 3.600z", tag: "M4 4h8l8 8-8 8-8-8zM8.500 8.500h.01", ai: "M12 3l1.800 4.700L18.500 9.500l-4.700 1.800L12 16l-1.800-4.700L5.500 9.500l4.700-1.800zM18.500 15l.9 2.100 2.100.9-2.100.9-.9 2.100-.9-2.100-2.100-.9 2.100-.9z",
  };
  const icon = (name, size) => `<svg width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ICONS.dots}"/></svg>`;
  /* The approved mark (2026-12-25): seven bars of data whose tops draw a W, running from analytics blue to creative orange. */
  const LOGO_H = [28, 18, 9, 17, 9, 18, 28], LOGO_C = ["#2F7BF6", "#4C63FA", "#6D4AFF", "#A54AE0", "#E5488F", "#EC5F5C", "#F2762E"];
  const logo = (size, word) => {
    const s = size || 32;
    const mark = `<svg width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true"><rect x=".750" y=".750" width="46.500" height="46.500" rx="14.500" fill="var(--logo-tile, #fff)" stroke="var(--logo-edge, #E3E5EA)" stroke-width="1.500"/>${LOGO_H.map((h, i) => `<rect x="${(5.500 + i * 5.500).toFixed(3)}" y="${38 - h}" width="4" height="${h}" rx="2" fill="${LOGO_C[i]}"/>`).join("")}</svg>`;
    return word === false ? mark : `${mark}<span>wizard</span>`;
  };

  /* ── Small parts ───────────────────────────────────────────────────────── */
  const chip = (text, tone) => `<span class="chip ${tone || ""}">${text}</span>`;
  const STATUS = { new: "blue", active: "green", paused: "amber", terminated: "" };
  const status = (s) => { const k = String(s).toLowerCase(); return `<span class="chip ${STATUS[k] ?? ""}"><i class="d"></i>${k[0].toUpperCase() + k.slice(1)}</span>`; };
  const RATE = { Good: "green", Decent: "amber", Bad: "red", "Not rated": "outline" };
  const rate = (r) => r ? `<span class="chip ${RATE[r] ?? ""}">${r}</span>` : `<span class="faint">—</span>`;
  const starPath = `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="${ICONS.star}"/></svg>`;
  const stars = (n) => `<span class="stars" title="Priority ${n} of 3">${[1, 2, 3].map((i) => `<span class="${i <= n ? "" : "o"}">${starPath}</span>`).join("")}</span>`;
  const PL = { instagram: ["IG", "Instagram"], facebook: ["FB", "Facebook"], tiktok: ["TT", "TikTok"], snapchat: ["SC", "Snapchat"], google: ["G", "Google"], meta: ["M", "Meta"] };
  const pcolor = (k) => `var(--p-${k === "meta" ? "facebook" : k})`;
  const PG = {
    instagram: `<rect x="4.500" y="4.500" width="15" height="15" rx="4.600" fill="none" stroke="currentColor" stroke-width="2.100"/><circle cx="12" cy="12" r="3.500" fill="none" stroke="currentColor" stroke-width="2.100"/><circle cx="16.500" cy="7.500" r="1.200" fill="currentColor"/>`,
    facebook: `<path fill="currentColor" d="M13.600 21v-7.200h2.500l.400-3h-2.900V8.900c0-.900.300-1.500 1.600-1.500h1.500V4.700c-.300 0-1.200-.100-2.200-.100-2.200 0-3.700 1.300-3.700 3.800v2.400H8.300v3h2.500V21z"/>`,
    tiktok: `<path fill="none" stroke="currentColor" stroke-width="2.700" stroke-linecap="round" stroke-linejoin="round" d="M13.400 4.300v10.400a3.400 3.400 0 1 1-3.100-3.400M13.400 4.300c.400 2.300 2 3.900 4.600 4.200"/>`,
    snapchat: `<path fill="#fff" stroke="#16181D" stroke-width="1.500" stroke-linejoin="round" d="M12 3.800c2.500 0 4 1.800 4 4.200v2.200c.500.300 1.200.100 1.600.500.500.500-.300 1.100-1.300 1.500.500 1.300 1.500 2.200 2.900 2.700-.300.800-1.500.900-2.300 1.100-.200.500-.100 1-.800 1-.800 0-1.300-.300-2.100.200-.700.400-1.100 1.100-2 1.100s-1.300-.700-2-1.100c-.800-.500-1.300-.200-2.100-.200-.700 0-.600-.500-.800-1-.800-.200-2-.300-2.300-1.100 1.400-.500 2.400-1.400 2.900-2.700-1-.400-1.800-1-1.300-1.500.400-.400 1.100-.200 1.600-.500V8c0-2.400 1.500-4.200 4-4.200z"/>`,
    google: `<path fill="none" stroke="currentColor" stroke-width="2.700" stroke-linecap="round" d="M19.300 12h-6.800M19.300 12a7.300 7.300 0 1 1-2.200-5.200"/>`,
    meta: `<path fill="none" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" d="M4.500 14.500c0-6.500 4.200-7.500 7.500-2 3.300 5.500 7.500 4.500 7.500-2"/>`,
  };
  /* The platform's own logo on its colour: the small tile that goes before every platform name. */
  const pg = (key, cls) => { const k = String(key).toLowerCase(); if (!PG[k]) return "";
    return `<i class="pg ${cls || ""}" style="background:${pcolor(k)};${k === "tiktok" ? "color:var(--card)" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true">${PG[k]}</svg></i>`; };
  const plat = (key, o) => { const k = String(key).toLowerCase(); const p = PL[k] || [k.slice(0, 2).toUpperCase(), key]; o = o || {};
    return `<span class="plat ${o.sm ? "sm" : ""}">${pg(k) || `<i style="background:${pcolor(k)}">${p[0]}</i>`}${o.label === false ? "" : p[1]}</span>`; };
  const PNAME = { instagram: "instagram", facebook: "facebook", tiktok: "tiktok", snapchat: "snapchat", google: "google", meta: "meta" };
  const pkey = (label) => PNAME[String(label).trim().toLowerCase()];
  const pct = (v, d) => (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(d ?? 0) + "%";
  const deltaText = (text, tone) => `<span class="delta ${tone || "flat"}">${text}</span>`;
  const delta = (v, o) => { o = o || {}; if (v == null) return deltaText("—", "flat");
    const tone = o.tone || (v === 0 ? "flat" : (v > 0) !== !!o.invert ? "good" : "bad");
    return `<span class="delta ${tone}" title="vs previous period">${v > 0 ? "↑" : v < 0 ? "↓" : ""} ${pct(v).slice(1)}</span>`; };
  const AV = ["#6D4AFF", "#F2762E", "#12A27A", "#2F7BF6", "#D6409F", "#475569"];
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const avatar = (name, cls) => name === "System" || name === "—"
    ? `<span class="avatar ${cls || ""}" style="background:var(--ink)">${icon("bolt", 14)}</span>`
    : `<span class="avatar ${cls || ""}" style="background:${AV[hash(name) % AV.length]}" title="${name}">${name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>`;
  const PCOL = { "Royal Oud Incense": "var(--s4)", "Smart Burner": "var(--s1)", "Night Musk": "var(--s2)", "Hospitality Set": "var(--s3)", "Linen Mist": "var(--s5)" };
  const prodColor = (p) => PCOL[p] || "var(--s8)";
  const thumb = (c, cls) => `<span class="thumb ${cls || ""}" style="background:linear-gradient(145deg, ${prodColor(c.product)}, color-mix(in srgb, ${prodColor(c.product)} 55%, #16181D))">${icon(c.type === "image" ? "image" : c.type === "slides" ? "slides" : "play", cls === "lg" ? 30 : cls === "sm" ? 14 : 18)}</span>`;
  const tipIcon = (title) => `<span class="tip" title="${title}" tabindex="0">i</span>`;
  const sw = (label, on, cls) => `<span class="switch ${on ? "on" : ""} ${cls || ""}" role="switch" aria-checked="${!!on}"><i></i>${label || ""}</span>`;
  const check = (label, on, cls) => `<span class="check ${on ? "on" : ""} ${cls || ""}"><i>${icon("check", 13)}</i>${label || ""}</span>`;
  const radio = (label, on) => `<span class="check radio ${on ? "on" : ""}"><i></i>${label || ""}</span>`;
  const seg = (labels, active, cls) => `<span class="seg ${cls || ""}">${labels.map((l, i) => `<button class="${i === (active ?? 0) ? "on" : ""}">${l}</button>`).join("")}</span>`;
  const field = (label, inner) => `<div class="field"><label>${label}</label>${inner}</div>`;
  const dateBar = (label, sub) => `<span class="datepill"><button aria-label="Earlier">${icon("left", 15)}</button><span>${icon("calendar", 15)}${label}${sub ? `<small>${sub}</small>` : ""}${icon("down", 13)}</span><button aria-label="Later">${icon("right", 15)}</button></span>`;
  const platPills = (on, withGoogle) => CW.platforms.filter((p) => withGoogle || p.key !== "google").map((p) =>
    `<span class="pill plat ${!on || on.includes(p.key) ? "on" : ""}">${pg(p.key, "sm")}${p.label}</span>`).join("");
  const kpi = (o) => `<div class="kpi ${o.cls || ""}"><div class="top">${o.icon ? `<span class="bubble">${icon(o.icon, 18)}</span>` : ""}<span class="label">${o.label}</span>${o.delta ? `<span class="right">${o.delta}</span>` : ""}</div>
    <div class="row between" style="align-items:flex-end"><div class="value">${o.value}${o.unit ? `<small>${o.unit}</small>` : ""}</div>${o.spark || ""}</div>${o.sub ? `<div class="yday">${o.sub}</div>` : ""}${o.extra || ""}</div>`;
  const card = (title, body, o) => { o = o || {}; return `<section class="card ${o.cls || ""}"><div class="card-head"><h3>${title}</h3>${o.sub ? `<span class="muted">${o.sub}</span>` : ""}${o.tools ? `<div class="tools">${o.tools}</div>` : ""}</div>${body}</section>`; };
  const table = (o) => {
    const th = o.cols.map((c) => `<th class="${c.n ? "n" : ""} ${c.pin ? "pin" : ""} ${c.cls || ""}">${c.th ?? c.label ?? ""}</th>`).join("");
    const cell = (r, c) => `<td class="${c.n ? "n" : ""} ${c.pin ? "pin" : ""} ${c.cls || ""}">${c.fmt ? c.fmt(r[c.k], r) : (r[c.k] ?? "—")}</td>`;
    const body = o.rows.map((r, i) => `<tr class="${i === o.hover ? "hover" : ""} ${r._cls || ""}">${o.cols.map((c) => cell(r, c)).join("")}</tr>`).join("");
    const tot = o.total ? `<tr class="total">${o.cols.map((c) => cell(o.total, c)).join("")}</tr>` : "";
    return `<div class="tbl-wrap"><table class="tbl ${o.cls || ""}"><thead><tr>${th}</tr></thead><tbody>${body}${tot}</tbody></table></div>`;
  };
  const vig = (caption, note, html, stageCls) => `<section class="vig"><div class="cap">${caption}${note ? `<span>${note}</span>` : ""}</div><div class="stage ${stageCls || ""}">${html}</div></section>`;
  const callout = (tone, title, text, action) => `<div class="callout ${tone || ""}"><span class="ic">${icon(tone === "ok" ? "check" : tone === "info" ? "info" : "alert", 16)}</span><div class="grow"><b>${title}</b>${text ? `<p>${text}</p>` : ""}</div>${action || ""}</div>`;
  const pager = (text, page, pages) => `<div class="pager"><span>${text}</span><span class="right row g4"><a class="pg">${icon("left", 14)}</a>${Array.from({ length: Math.min(pages, 4) }, (_, i) => `<a class="pg ${i + 1 === page ? "on" : ""}">${i + 1}</a>`).join("")}${pages > 4 ? `<span class="pg">…</span><a class="pg">${pages}</a>` : ""}<a class="pg">${icon("right", 14)}</a></span></div>`;

  /* ── Charts ────────────────────────────────────────────────────────────── */
  const smooth = (pts) => pts.map((p, i) => { if (!i) return `M${p[0].toFixed(1)},${p[1].toFixed(1)}`; const q = pts[i - 1], mx = (q[0] + p[0]) / 2; return `C${mx.toFixed(1)},${q[1].toFixed(1)} ${mx.toFixed(1)},${p[1].toFixed(1)} ${p[0].toFixed(1)},${p[1].toFixed(1)}`; }).join("");
  const nice = (v) => { if (v <= 0) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))); const m = v / e; return (m <= 1 ? 1 : m <= 1.2 ? 1.2 : m <= 1.6 ? 1.6 : m <= 2 ? 2 : m <= 2.4 ? 2.4 : m <= 3 ? 3 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 6 ? 6 : m <= 8 ? 8 : 10) * e; };
  const short = (v) => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(".0", "") + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(Math.abs(v) < 1e4 ? 1 : 0).replace(".0", "") + "k" : (Math.abs(v) < 10 && v % 1 ? v.toFixed(1) : Math.round(v) + "");

  function line(o) {
    const w = o.w || 760, h = o.h || 260, L = 46, R = 14, T = 14, B = 28, id = "g" + (++uid);
    const n = o.series[0].data.length, all = o.series.flatMap((s) => s.data).filter((v) => v != null);
    const min = o.min ?? 0, max = o.max ?? nice(Math.max(...all, o.ref ? o.ref.v : 0) * 1.08), fmt = o.fmt || short;
    const X = (i) => L + (w - L - R) * (n === 1 ? 0.5 : i / (n - 1)), Y = (v) => T + (h - T - B) * (1 - (v - min) / (max - min));
    let g = "";
    for (let t = 0; t <= 4; t++) { const v = min + (max - min) * t / 4, y = Y(v); g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1" ${t ? 'stroke-dasharray="3 5"' : ""}/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
    if (o.labels) { const step = Math.max(1, Math.ceil(n / 7)); for (let i = 0; i < n; i += step) g += `<text x="${X(i)}" y="${h - 8}" text-anchor="middle">${o.labels[i]}</text>`; }
    if (o.ref) { const y = Y(o.ref.v); g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="6 5"/><text x="${w - R}" y="${y - 6}" text-anchor="end" fill="var(--ink-2)" font-weight="700">${o.ref.label}</text>`; }
    let defs = "", paths = "";
    o.series.forEach((s, si) => {
      const pts = s.data.map((v, i) => [X(i), Y(v)]), d = smooth(pts);
      if (o.area === "all" || (o.area !== false && si === 0 && !s.dash)) {
        defs += `<linearGradient id="${id}${si}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${s.color};stop-opacity:${o.area === "all" ? .16 : .26}"/><stop offset="1" style="stop-color:${s.color};stop-opacity:0"/></linearGradient>`;
        paths += `<path d="${d}L${pts[n - 1][0]},${Y(min)}L${pts[0][0]},${Y(min)}Z" fill="url(#${id}${si})"/>`;
      }
      paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 2 : 2.6}" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="2 6"' : ""}/>`;
    });
    let tip = "";
    if (o.tip != null) {
      const i = o.tip, x = X(i), bw = 168, bh = 30 + o.series.length * 18, bx = Math.min(Math.max(x + 12, L), w - R - bw), by = T + 4;
      tip += `<line x1="${x}" x2="${x}" y1="${T}" y2="${h - B}" stroke="var(--ink-3)" stroke-width="1.2" stroke-dasharray="3 4"/>`;
      o.series.forEach((s) => { tip += `<circle cx="${x}" cy="${Y(s.data[i])}" r="5" fill="var(--card)" stroke="${s.color}" stroke-width="2.6"/>`; });
      tip += `<g filter="drop-shadow(0 8px 16px rgba(16,24,40,.18))"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="14" fill="var(--card)" stroke="var(--line)"/></g><text x="${bx + 14}" y="${by + 20}" fill="var(--ink)" font-weight="800" font-size="12">${o.tipLabel || (o.labels ? o.labels[i] : "")}</text>`;
      o.series.forEach((s, si) => { const y = by + 38 + si * 18; tip += `<circle cx="${bx + 18}" cy="${y - 4}" r="4" fill="${s.color}"/><text x="${bx + 30}" y="${y}" fill="var(--ink-2)" font-size="12">${s.name}</text><text x="${bx + bw - 14}" y="${y}" text-anchor="end" fill="var(--ink)" font-weight="800" font-size="12">${(o.tipFmt || fmt)(s.data[i])}</text>`; });
    }
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font:600 11px var(--font);fill:var(--ink-3);font-variant-numeric:tabular-nums" role="img"><defs>${defs}</defs>${g}${paths}${tip}</svg>`;
  }
  function spark(data, color, w, h, area) {
    w = w || 96; h = h || 32; if (data.length > 16) data = data.map((v, i) => (data[Math.max(0, i - 1)] + v + data[Math.min(data.length - 1, i + 1)]) / 3).filter((_, i) => i % 2 === 0); const id = "s" + (++uid), mx = Math.max(...data), mn = Math.min(...data), r = mx - mn || 1;
    const pts = data.map((v, i) => [2 + (w - 4) * i / (data.length - 1), 3 + (h - 6) * (1 - (v - mn) / r)]), d = smooth(pts);
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${color};stop-opacity:.3"/><stop offset="1" style="stop-color:${color};stop-opacity:0"/></linearGradient></defs>${area === false ? "" : `<path d="${d}L${w - 2},${h}L2,${h}Z" fill="url(#${id})"/>`}<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  }
  function bars(o) {
    const w = o.w || 520, h = o.h || 200, L = 40, R = 8, T = 12, B = 26, n = o.items.length, fmt = o.fmt || short;
    const vals = o.items.map((i) => i.value), max = nice(Math.max(...vals.map(Math.abs)) * 1.05), min = o.signed ? -max : 0;
    const Y = (v) => T + (h - T - B) * (1 - (v - min) / (max - min)), bw = Math.min(34, (w - L - R) / n * 0.62), step = (w - L - R) / n;
    let g = "";
    for (let t = 0; t <= (o.signed ? 4 : 3); t++) { const v = min + (max - min) * t / (o.signed ? 4 : 3), y = Y(v); g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" ${v === 0 ? "" : 'stroke-dasharray="3 5"'}/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`; }
    const lab = Math.max(1, Math.ceil(n / 12));
    o.items.forEach((it, i) => {
      const x = L + step * i + (step - bw) / 2, y0 = Y(0), y1 = Y(it.value), top = Math.min(y0, y1), hh = Math.max(2, Math.abs(y1 - y0)), r = Math.min(bw / 2, 7, hh);
      const d = it.value >= 0 ? `M${x},${y0}V${top + r}a${r},${r} 0 0 1 ${r},-${r}h${bw - 2 * r}a${r},${r} 0 0 1 ${r},${r}V${y0}Z` : `M${x},${y0}V${top + hh - r}a${r},${r} 0 0 0 ${r},${r}h${bw - 2 * r}a${r},${r} 0 0 0 ${r},-${r}V${y0}Z`;
      g += `<path d="${d}" fill="${it.color || "var(--module)"}" opacity="${it.opacity ?? 1}"/>`;
      if (it.label != null && i % lab === 0) g += `<text x="${x + bw / 2}" y="${h - 8}" text-anchor="middle">${it.label}</text>`;
    });
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font:600 11px var(--font);fill:var(--ink-3);font-variant-numeric:tabular-nums" role="img">${g}</svg>`;
  }
  function donut(o) {
    const s = o.size || 148, t = o.thick || 20, r = (s - t) / 2, c = 2 * Math.PI * r, tot = o.parts.reduce((a, p) => a + p.value, 0); let off = 0, g = "";
    o.parts.forEach((p) => { const len = c * p.value / tot; g += `<circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="${p.color}" stroke-width="${t}" stroke-dasharray="${Math.max(0, len - 4)} ${c}" stroke-dashoffset="${-off - 2}" stroke-linecap="butt"/>`; off += len; });
    return `<div style="position:relative;width:${s}px;height:${s}px;flex:none"><svg width="${s}" height="${s}" style="transform:rotate(-90deg)"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="var(--card-3)" stroke-width="${t}"/>${g}</svg><div style="position:absolute;inset:0;display:grid;place-items:center;text-align:center;line-height:1.2">${o.center || ""}</div></div>`;
  }
  function bubble(o) {
    const w = o.w || 720, h = o.h || 320, L = 52, R = 20, T = 16, B = 40, xf = o.xfmt || short, yf = o.yfmt || short;
    const xm = nice(Math.max(...o.items.map((i) => i.x)) * 1.12), ym = nice(Math.max(...o.items.map((i) => i.y)) * 1.15), rm = Math.max(...o.items.map((i) => i.r));
    const X = (v) => L + (w - L - R) * v / xm, Y = (v) => T + (h - T - B) * (1 - v / ym); let g = "";
    for (let t = 0; t <= 4; t++) { const y = Y(ym * t / 4), x = X(xm * t / 4); g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" ${t ? 'stroke-dasharray="3 5"' : ""}/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${yf(ym * t / 4)}</text><text x="${x}" y="${h - B + 16}" text-anchor="middle">${xf(xm * t / 4)}</text>`; }
    if (o.ref) g += `<line x1="${L}" x2="${w - R}" y1="${Y(o.ref.y)}" y2="${Y(o.ref.y)}" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="6 5"/><text x="${w - R}" y="${Y(o.ref.y) - 6}" text-anchor="end" fill="var(--ink-2)" font-weight="700">${o.ref.label}</text>`;
    o.items.forEach((i) => { const rr = 8 + 26 * Math.sqrt(i.r / rm); g += `<circle cx="${X(i.x)}" cy="${Y(i.y)}" r="${rr}" fill="${i.color || "var(--module)"}" fill-opacity=".22" stroke="${i.color || "var(--module)"}" stroke-width="2"/><text x="${X(i.x)}" y="${Y(i.y) - rr - 5}" text-anchor="middle" fill="var(--ink)" font-weight="700">${i.label}</text>`; });
    g += `<text x="${(L + w - R) / 2}" y="${h - 4}" text-anchor="middle" font-weight="700">${o.xlabel || ""}</text><text x="12" y="${(T + h - B) / 2}" text-anchor="middle" font-weight="700" transform="rotate(-90 12 ${(T + h - B) / 2})">${o.ylabel || ""}</text>`;
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font:600 11px var(--font);fill:var(--ink-3);font-variant-numeric:tabular-nums" role="img">${g}</svg>`;
  }
  const heat = (o) => `<div style="display:grid;grid-template-columns:auto repeat(${o.cols.length},minmax(0,1fr));gap:3px;font-size:11px;align-items:center" class="tn"><span></span>${o.cols.map((c) => `<span class="faint" style="text-align:center">${c}</span>`).join("")}${o.rows.map((r, ri) => `<span class="muted" style="padding-right:8px;font-weight:700">${r}</span>` + o.values[ri].map((v) => `<i title="${Math.round(v * 100)}" style="display:block;height:22px;border-radius:6px;background:color-mix(in srgb, ${o.color || "var(--module)"} ${Math.round(6 + v * 88)}%, var(--card-2))"></i>`).join("")).join("")}</div>`;
  function walk(o) {
    const w = o.w || 760, h = o.h || 280, L = 52, R = 10, T = 22, B = 44, n = o.steps.length, fmt = o.fmt || short, step = (w - L - R) / n, bw = step * 0.6;
    let run = 0; const segs = o.steps.map(([label, v], i) => { const tot = i === 0 || i === n - 1; const a = tot ? 0 : run, b = tot ? v : run + v; if (tot) run = v; else run += v; return { label, v, a, b, tot }; });
    const max = nice(Math.max(...segs.map((s) => Math.max(s.a, s.b))) * 1.08), Y = (v) => T + (h - T - B) * (1 - v / max); let g = "";
    for (let t = 0; t <= 4; t++) { const y = Y(max * t / 4); g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" ${t ? 'stroke-dasharray="3 5"' : ""}/><text x="${L - 8}" y="${y + 4}" text-anchor="end">${fmt(max * t / 4)}</text>`; }
    segs.forEach((s, i) => { const x = L + step * i + (step - bw) / 2, top = Y(Math.max(s.a, s.b)), hh = Math.max(3, Math.abs(Y(s.a) - Y(s.b))), col = s.tot ? "var(--module)" : s.v >= 0 ? "var(--ahead)" : "var(--behind)";
      g += `<rect x="${x}" y="${top}" width="${bw}" height="${hh}" rx="${Math.min(7, hh / 2)}" fill="${col}" ${s.tot ? "" : 'fill-opacity=".85"'}/><text x="${x + bw / 2}" y="${top - 6}" text-anchor="middle" fill="var(--ink)" font-weight="800">${s.tot ? fmt(s.v) : (s.v > 0 ? "+" : "−") + fmt(Math.abs(s.v))}</text>`;
      if (i < n - 1) g += `<line x1="${x + bw}" x2="${x + step}" y1="${Y(s.b)}" y2="${Y(s.b)}" stroke="var(--ink-3)" stroke-dasharray="2 3"/>`;
      const words = s.label.split(" "); g += `<text x="${x + bw / 2}" y="${h - B + 16}" text-anchor="middle" fill="var(--ink-2)">${words[0]}</text>${words.length > 1 ? `<text x="${x + bw / 2}" y="${h - B + 29}" text-anchor="middle" fill="var(--ink-2)">${words.slice(1).join(" ")}</text>` : ""}`; });
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="font:600 11px var(--font);fill:var(--ink-3);font-variant-numeric:tabular-nums" role="img">${g}</svg>`;
  }
  const funnel = (o) => { const max = o.steps[0][1], fmt = o.fmt || F.num; let worst = 0, wi = 1; o.steps.forEach((s, i) => { if (i) { const lost = 1 - s[1] / o.steps[i - 1][1]; if (lost > worst) { worst = lost; wi = i; } } });
    return `<div class="col g4">${o.steps.map((s, i) => `${i ? `<div class="row g8" style="padding-left:150px;font-size:12px"><span class="${i === wi ? "chip amber" : "faint"}">${i === wi ? "Biggest drop · " : ""}${((1 - s[1] / o.steps[i - 1][1]) * 100).toFixed(1)}% lost</span></div>` : ""}<div class="row"><span style="width:138px;flex:none;font-weight:700">${s[0]}</span><div class="grow"><i style="display:block;height:26px;border-radius:9px;min-width:3px;width:${Math.max(0.3, s[1] / max * 100)}%;background:color-mix(in srgb, var(--module) ${100 - i * 11}%, var(--card))"></i></div><b class="tn" style="width:90px;text-align:right">${fmt(s[1])}</b></div>`).join("")}</div>`; };
  const stack = (parts, h) => { const tot = parts.reduce((a, p) => a + p.value, 0) || 1; return `<div class="stack" style="height:${h || 16}px">${parts.filter((p) => p.value > 0).map((p) => `<i style="width:${p.value / tot * 100}%;background:${p.color}" title="${p.label}"></i>`).join("")}</div>`; };
  const legend = (parts, plain) => `<div class="legend">${parts.map((p) => `<span class="lg ${plain ? "plain" : ""} ${p.off ? "off" : ""}">${pkey(p.label) ? pg(pkey(p.label), "sm") : `<i style="background:${p.color}"></i>`}${p.label}${p.value != null ? ` <b>${p.value}</b>` : ""}</span>`).join("")}</div>`;
  const hbars = (items, o) => { o = o || {}; const max = o.max || Math.max(...items.map((i) => i.value)); return `<div class="col g4">${items.map((i) => `<div class="hbar"><span class="trunc" style="font-weight:600">${pkey(i.label) ? pg(pkey(i.label), "sm") + " " : ""}${i.label}</span><span class="track"><i style="width:${i.value / max * 100}%;background:${i.color || "var(--module)"}"></i></span><span class="v">${i.right ?? (o.fmt ? o.fmt(i.value) : i.value)}</span></div>`).join("")}</div>`; };
  const pace = (o) => { const max = Math.max(o.plan, o.projected || 0, o.actual) * 1.04, p = (v) => (v / max * 100).toFixed(1) + "%", tone = o.tone === "mod" ? "var(--module)" : `var(--${o.tone || "ahead"})`;
    return `<div class="pace ${o.sm ? "sm" : ""}" style="--tone:${tone}" role="img" aria-label="Pace bar"><i class="fill" style="width:${p(o.actual)}"></i>${o.projected && o.projected > o.actual ? `<i class="proj" style="left:${p(o.actual)};width:${((o.projected - o.actual) / max * 100).toFixed(1)}%"></i>` : ""}<i class="planend" style="left:${p(o.plan)}" title="Plan"></i>${o.expected != null ? `<i class="exp" style="left:${p(o.expected)}" title="Expected by now"></i>` : ""}</div>`; };

  /* ── Shell ─────────────────────────────────────────────────────────────── */
  const MOD = { home: ["home", "Home", "--m-home"], ads: ["ads", "Advertisements", "--m-ads"], budget: ["budget", "Budget", "--m-budget"], store: ["store", "Store", "--m-store"], pricing: ["pricing", "Pricing", "--m-pricing"], admin: ["admin", "Admin", "--m-admin"] };
  const KEYS = { Home: "G H", Overview: "G D", Library: "G L", Ads: "G A", Campaigns: "G C", Canvas: "G N", Funnel: "G F", "Landing pages": "G P", "Analyzers · Compare": "T C", "Analyzers · Breakdown": "T B", "Analyzers · Fatigue": "T F", "Ads settings": "G E", Daily: "B D", Plan: "B P", "Extra costs": "B C", Orders: "S O", Insights: "S I", Attribution: "S A", Products: "S P", Results: "P R", Lab: "P L", Team: "A M", Brands: "A B", "Audit log": "A L" };
  function shell() {
    const b = document.body, page = b.dataset.page || "", file = (b.dataset.parent || page) + ".html", child = b.dataset.parent ? b.dataset.title : "";
    let mod = CW.nav.find((m) => m.pages.some((p) => p[1] === file));
    const special = !mod; if (special) mod = CW.nav.find((m) => m.key === (b.dataset.module || "home"));
    b.dataset.module = b.dataset.module || mod.key;
    const cur = special ? null : mod.pages.find((p) => p[1] === file), m = MOD[mod.key], brand = CW.brand;
    const short = (l) => l.replace("Analyzers · ", "");
    const title = special ? `<b>${b.dataset.title || document.title}</b>` : `<span class="mod"><i>${icon(m[0], 15)}</i><span>${m[1]}</span></span>${mod.key === "home" ? "" : `<span class="sep">›</span>${child ? `<a href="${cur[1]}" class="crumb">${short(cur[0])}</a><span class="sep hide-phone">›</span><b class="hide-phone">${child}</b>` : `<b>${short(cur[0])}</b>`}`}`;
    const pills = special || mod.pages.length < 2 ? "" : `<nav class="hd-pages" aria-label="${m[1]} pages">${mod.pages.map((p) => `<a class="pgpill ${p === cur ? "on" : ""} ${p[1] ? "" : "off"}" href="${p[1] || "#"}">${p[0].startsWith("Analyzers") ? `<span class="sub">Analyzers ·</span>` : ""}${short(p[0])}</a>`).join("")}</nav>`;
    const hd = document.createElement("header"); hd.className = "hd";
    hd.innerHTML = `<div class="hd-in"><div class="hd-top"><a class="logo" href="01-home.html" aria-label="Wizard home">${logo(32)}</a><div class="hd-title">${title}</div>
      <div class="hd-right"><button class="brandchip" style="border:0;cursor:pointer" aria-label="Switch brand"><span class="dot" style="background:${brand.color}">${brand.name[0]}</span><b>${brand.name}</b>${icon("down", 14)}</button>
      <span class="searchpill" role="button">${icon("search", 17)}<span>Search or jump to…</span><kbd>⌘K</kbd></span>
      ${b.dataset.entity ? `<button class="iconbtn hide-desktop" aria-label="Comments">${icon("comment", 18)}</button>` : ""}
      <button class="iconbtn" aria-label="Notifications">${icon("bell", 18)}<span class="badge">2</span></button>${avatar(CW.user.name, "lg")}</div></div>${pills}</div>`;
    b.prepend(hd);
    const dock = document.createElement("nav"); dock.className = "dock"; dock.setAttribute("aria-label", "Modules");
    const peek = b.dataset.dock;
    dock.innerHTML = CW.nav.map((n) => { const first = n.pages.find((p) => p[1]); return `<a href="${first ? first[1] : "#"}" data-k="${n.key}" class="${!special && n.key === mod.key ? "on" : ""} ${peek === n.key && n.key !== mod.key ? "peek" : ""}" style="--mc:var(${MOD[n.key][2]})" title="${n.label}">${icon(MOD[n.key][0], 20)}<span class="lbl">${n.key === "ads" ? "Ads" : n.label}</span></a>`; }).join("");
    b.append(dock);
    if (peek) {
      const pm = CW.nav.find((n) => n.key === peek), pop = document.createElement("div"); pop.className = "dockpop"; pop.style.setProperty("--mc", `var(${MOD[peek][2]})`);
      pop.innerHTML = `<h4>${icon(MOD[peek][0], 15)}${pm.label}</h4>${pm.pages.map((p) => `<a href="${p[1] || "#"}" class="${p === cur ? "on" : ""} ${p[1] ? "" : "off"}">${p[0]}<kbd>${KEYS[p[0]] || ""}</kbd></a>`).join("")}`;
      b.append(pop);
      const place = () => { if (innerWidth <= 760) { pop.style.left = ""; return; } const a = dock.querySelector(`[data-k="${peek}"]`).getBoundingClientRect(), cx = a.left + a.width / 2, half = 150, left = Math.min(Math.max(cx, half + 12), innerWidth - half - 12); pop.style.left = left + "px"; pop.style.setProperty("--tail", (50 + (cx - left) / 3) + "%"); };
      place(); addEventListener("resize", place);
    }

    /* The menu is on the left (approved 2026-12-25). ?nav=dock shows the earlier dock; the phone keeps the bottom tab bar.
       Groups open and close on their own: any number can be open at once, and the choice is remembered. */
    const q = new URLSearchParams(location.search);
    if (q.get("nav") !== "dock" && b.dataset.nav !== "dock") {
      b.classList.add("nav-side");
      let openSet; try { openSet = JSON.parse(localStorage.getItem("cw-sb-open") || "null"); } catch (e) { openSet = null; }
      if (!Array.isArray(openSet)) openSet = ["ads"];
      if (!special && mod.key !== "home" && !openSet.includes(mod.key)) openSet.push(mod.key);
      const sb = document.createElement("aside"); sb.className = "sb"; sb.setAttribute("aria-label", "Menu");
      const home = CW.nav[0];
      sb.innerHTML = `<a class="logo" href="01-home.html">${logo(32)}</a>
        <button class="sb-brand" aria-label="Switch brand"><span class="dot" style="background:${brand.color}">${brand.name[0]}</span><span class="col g4" style="gap:0;align-items:flex-start"><b>${brand.name}</b><small dir="auto">${brand.ar}</small></span>${icon("down", 14)}</button>
        <nav class="sb-nav"><a class="sb-mh ${!special && mod.key === "home" ? "on" : ""}" href="${home.pages[0][1]}" style="--mc:var(--m-home)"><i>${icon("home", 17)}</i>Home<kbd>G H</kbd></a>
        ${CW.nav.slice(1).map((n) => { const here = !special && n.key === mod.key;
          return `<div class="sb-mod ${openSet.includes(n.key) ? "open" : ""} ${here ? "here" : ""}" data-k="${n.key}" style="--mc:var(${MOD[n.key][2]})"><button class="sb-mh" aria-expanded="${openSet.includes(n.key)}"><i>${icon(MOD[n.key][0], 17)}</i>${n.label}<span class="chev">${icon("down", 14)}</span></button>
            <div class="sb-pages">${n.pages.map((p) => `<a class="${p === cur ? "on" : ""} ${p[1] ? "" : "off"}" href="${p[1] || "#"}">${p[0].startsWith("Analyzers") ? `<span class="sub">Analyzers ·</span> ` : ""}${short(p[0])}<kbd>${KEYS[p[0]] || ""}</kbd></a>`).join("")}</div></div>`; }).join("")}</nav>
        <div class="sb-foot"><span>Ad data through ${brand.adsThrough}</span><span class="row g6"><kbd>?</kbd> shortcuts</span></div>`;
      b.prepend(sb);
      sb.querySelectorAll(".sb-mod > .sb-mh").forEach((h) => h.addEventListener("click", () => { const m = h.parentElement, on = m.classList.toggle("open"); h.setAttribute("aria-expanded", on);
        try { localStorage.setItem("cw-sb-open", JSON.stringify([...sb.querySelectorAll(".sb-mod.open")].map((x) => x.dataset.k))); } catch (e) {} }));
    }
    if (q.toString()) document.querySelectorAll('a[href$=".html"]').forEach((a) => a.setAttribute("href", a.getAttribute("href") + "?" + q.toString()));
    /* A platform name standing alone in a cell or label gets its logo in front. */
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), hits = [];
    while (tw.nextNode()) { const n = tw.currentNode, k = pkey(n.nodeValue), el = n.parentElement;
      if (k && el && !el.closest("svg,.plat,.pill.plat,.lg,option,script,style,kbd") && !(el.querySelector && el.querySelector(".pg"))) hits.push([n, k]); }
    hits.forEach(([n, k]) => { const t = document.createElement("template"); t.innerHTML = pg(k, "sm") + " "; n.parentNode.insertBefore(t.content, n); });
  }

  window.C = { icon, logo, pg, chip, status, rate, stars, plat, pcolor, delta, deltaText, avatar, thumb, prodColor, tipIcon, switch: sw, check, radio, seg, field, dateBar, platPills, kpi, card, table, vig, callout, pager,
    line, spark, bars, donut, bubble, heat, walk, funnel, stack, legend, hbars, pace, shell, short, ICONS };
})();
