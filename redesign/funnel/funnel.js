/* Shared engine for the three Funnel mockups. Invented brand, campaigns and
   numbers. One record = one ad set on one platform on one day, like the app's
   table. EVERY rate on every page is worked out here from sums, over only the
   records that report both sides of the step; nothing is typed in by hand.
   Live: dates, comparison, platforms, steps, days, grouping, campaign/ad set.
   ?state=cmp|none|day|unreported|empty   ?theme=light|dark */
const FN = (() => {
  const Q = new URLSearchParams(location.search), I = C.icon;
  const DAYS = CW.days(84, "2026-12-31"), LAST = DAYS.length - 1;
  const at = (iso) => Math.min(LAST, Math.max(0, DAYS.indexOf(iso) < 0 ? (iso < DAYS[0] ? 0 : LAST) : DAYS.indexOf(iso)));
  const STAGE = { imp: "Impressions", clk: "Clicks", lp: "LP views", atc: "Add to cart", ap: "Add payment", conv: "Conversions" };
  const ONE = { imp: "1,000 impressions", clk: "click", lp: "LP view", atc: "add to cart", ap: "add payment", conv: "conversion" };
  const RATE = { "imp>clk": "CTR", "clk>lp": "VOC", "lp>atc": "ATC rate", "atc>ap": "AP rate", "ap>conv": "CvR (AP)", "lp>conv": "CvR (LP)" };
  const PLATS = ["instagram", "facebook", "tiktok", "snapchat"], PNAME = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", snapchat: "Snapchat" };
  const NOUP = DAYS.indexOf("2026-12-09"); // a day nobody uploaded

  /* ── Records ────────────────────────────────────────────────────────────── */
  // campaign, ad set, platform, impressions a day, CPM, then the five step rates, average order
  const SETS = [
    ["Winter sale", "Broad 25-44", "instagram", 34000, 6.1, .0262, .825, .149, .482, .571, 52], ["Winter sale", "Broad 25-44", "facebook", 27500, 5.7, .0231, .803, .137, .476, .548, 50],
    ["Winter sale", "Lookalike buyers", "instagram", 15800, 7.4, .0284, .841, .171, .494, .602, 55], ["Musk set launch", "Broad women", "instagram", 13200, 6.6, .0247, .816, .139, .463, .541, 58],
    ["Musk set launch", "Broad women", "facebook", 9800, 5.9, .0216, .794, .128, .459, .522, 56], ["Musk set launch", "Perfume interest", "instagram", 8100, 7.1, .0253, .829, .144, .471, .563, 57],
    ["Gift season", "Spark videos", "tiktok", 31000, 4.3, .0151, .713, .102, .421, .463, 46], ["Gift season", "Cart visitors", "tiktok", 9200, 6.8, .0213, .762, .168, .498, .587, 49],
    ["New year box", "Saudi 18-34", "snapchat", 38000, 2.9, .0108, .668, .091, .4, .44, 44],
  ];
  const r = CW.rng(4171), RECS = [];
  const wob = (k) => 1 + (r() - .5) * 2 * k;
  DAYS.forEach((d, i) => {
    const wd = new Date(d + "T00:00:00Z").getUTCDay(), week = [1, .97, .94, .98, 1.08, 1.17, 1.13][wd];
    const dayC = wob(.05), dayV = wob(.018), dayA = wob(.045), dayP = wob(.025), dayB = wob(.045);
    SETS.forEach((s) => {
      const n = wob(.1), c = wob(.05), v = wob(.02), a = wob(.07), pp = wob(.04), b = wob(.07);
      if (i === NOUP) return;
      const late = i - at("2026-12-27"), grow = 1 + Math.max(0, i - 50) * .007;
      // The story: from Dec 27 fewer people add to cart, mostly on Instagram.
      const dip = late < 0 ? 1 : s[2] === "instagram" ? .69 : s[2] === "facebook" ? .93 : 1;
      const imp = Math.round(s[3] * week * grow * n), clk = Math.round(imp * s[5] * dayC * c * (late >= 0 ? 1.05 : 1)), lp = Math.round(clk * s[6] * dayV * v), atc = Math.round(lp * s[7] * dayA * a * dip), ap = Math.round(atc * s[8] * dayP * pp), conv = Math.round(ap * Math.min(.95, s[9] * dayB * b));
      RECS.push({ i, camp: s[0], set: s[1], p: s[2], imp, clk, lp, atc, ap: s[2] === "snapchat" ? null : ap, conv, spend: imp / 1000 * s[4] * wob(.05), rev: conv * s[10] * wob(.06) });
    });
  });

  /* ── State ──────────────────────────────────────────────────────────────── */
  const st = { from: LAST - 6, to: LAST, cmp: "before", cf: LAST - 20, ct: LAST - 14, plats: new Set(PLATS), step: null, level: "campaign", group: true, open: new Set(["instagram"]), pop: null, state: Q.get("state") || "cmp" };
  if (st.state === "none") st.cmp = "none";
  if (st.state === "day") { st.from = st.to = LAST; st.cmp = "weekday"; }
  const len = (w) => w.to - w.from + 1;
  const cmpWin = (kind = st.cmp) => {
    const n = len(st), k = Math.ceil(n / 7) * 7;
    if (kind === "none") return null;
    if (kind === "before") return { from: st.from - n, to: st.from - 1 };
    if (kind === "weekday") return { from: st.from - k, to: st.to - k };
    return { from: st.cf, to: st.ct };
  };

  /* ── Sums. A step counts only records that report BOTH sides. ───────────── */
  const KEYS = ["imp", "clk", "lp", "atc", "ap", "conv"];
  const raw = () => st.state === "empty" ? [] : st.state === "unreported" ? RECS.map((x) => ({ ...x, atc: null, ap: null })) : RECS;
  let POOL = raw();
  const rows = (w, f) => !w ? [] : POOL.filter((x) => x.i >= w.from && x.i <= w.to && st.plats.has(x.p) && (!f || f(x)));
  const sum = (rs, k) => rs.reduce((t, x) => t + (x[k] ?? 0), 0);
  const step = (rs, a, b) => { const ok = rs.filter((x) => x[a] != null && x[b] != null); const ins = sum(ok, a), out = sum(ok, b); return { key: `${a}>${b}`, a, b, ins, out, lost: ins - out, rate: ins > 0 ? out / ins : null, by: [...new Set(ok.map((x) => x.p))], all: [...new Set(rs.map((x) => x.p))] }; };
  const stages = () => { const rs = rows(st); return KEYS.filter((k) => ["imp", "clk", "conv"].includes(k) || rs.some((x) => x[k] != null)); };
  const pairs = (sg = stages()) => sg.slice(1).map((b, i) => [sg[i], b]);
  const agg = (rs) => {
    if (!rs.length) return null;
    const t = { spend: sum(rs, "spend"), rev: sum(rs, "rev"), n: new Set(rs.map((x) => x.i)).size, steps: {} };
    for (const k of KEYS) { const ok = rs.filter((x) => x[k] != null); t[k] = ok.length ? sum(ok, k) : null; t["c_" + k] = ok.length && t[k] ? sum(ok, "spend") / t[k] * (k === "imp" ? 1000 : 1) : null; }
    for (const [a, b] of pairs()) t.steps[`${a}>${b}`] = step(rs, a, b);
    t.steps["lp>conv"] = step(rs, "lp", "conv");
    t.cpm = t.spend / t.imp * 1000; t.cpa = t.conv ? t.spend / t.conv : null; t.roas = t.rev / t.spend;
    return t;
  };
  const chg = (a, b) => a == null || !b ? null : a / b - 1;
  /** The step whose rate fell most against the comparison; under 3% is noise. */
  const fell = (cur, prev) => { if (!cur || !prev) return null; let w = null; for (const [a, b] of pairs()) { const k = `${a}>${b}`, c = chg(cur.steps[k]?.rate, prev.steps[k]?.rate); if (c != null && c < -.03 && (!w || c < w.c)) w = { k, a, b, c }; } return w; };
  /** Which platform took the most people away at that step. */
  const culprit = (k, w, c) => { const [a, b] = k.split(">"); let m = null; for (const p of st.plats) { const x = step(rows(w, (q) => q.p === p), a, b), y = step(rows(c, (q) => q.p === p), a, b); if (x.rate == null || y.rate == null) continue; const gone = x.ins * (y.rate - x.rate); if (gone > 0 && (!m || gone > m.gone)) m = { p, gone, now: x.rate, was: y.rate }; } return m; };
  const series = (w, get, f) => { const out = []; for (let i = w.from; i <= w.to; i++) { const t = agg(rows({ from: i, to: i }, f)); out.push(t ? get(t) : null); } return out; };
  const stepSeries = (w, k, f) => { const [a, b] = k.split(">"), out = []; for (let i = w.from; i <= w.to; i++) out.push(step(rows({ from: i, to: i }, f), a, b).rate); return out; };
  /** A one-day (or very short) range still gets a line: the two weeks it sits in. */
  const ctx = (w = st) => len(w) >= 7 ? { from: w.from, to: w.to, same: true } : { from: Math.max(0, w.to - 13), to: w.to, same: false };

  /* ── Words ──────────────────────────────────────────────────────────────── */
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const day = (i) => { const d = DAYS[i]; return d ? `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}` : "—"; };
  const wday = (i) => WD[new Date(DAYS[i] + "T00:00:00Z").getUTCDay()];
  const win = (w) => !w ? "" : w.from === w.to ? `${wday(w.from)} ${day(w.from)}` : DAYS[w.from].slice(0, 7) === DAYS[w.to].slice(0, 7) ? `${day(w.from)} – ${+DAYS[w.to].slice(8)}` : `${day(w.from)} – ${day(w.to)}`;
  const n0 = (v) => v == null ? "—" : Math.round(v).toLocaleString("en-US");
  const pct = (v) => v == null ? "—" : (v * 100).toFixed(v < .1 ? 2 : 1) + "%";
  const usd = (v, d = 2) => v == null ? "—" : "$" + v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const cost = (v) => v == null ? "—" : usd(v, v < .1 ? 3 : 2);
  const sg = (c) => c == null ? "—" : (c >= 0 ? "+" : "−") + (Math.abs(c) * 100).toFixed(Math.abs(c) < .0995 ? 1 : 0) + "%";
  const tone = (c, o = {}) => c == null || Math.abs(c) < .005 || o.flat ? "flat" : (o.invert ? c < 0 : c > 0) ? "good" : "bad";
  const delta = (c, o = {}) => c == null ? "" : `<span class="delta ${o.fell ? "behind" : tone(c, o)}">${sg(c)}</span>`;
  const dtext = (c, o = {}) => c == null ? `<small class="q">—</small>` : `<small class="dt ${o.fell ? "behind" : tone(c, o)}">${sg(c)}</small>`;
  const name = (k) => { const [a, b] = k.split(">"); return `${STAGE[a]} → ${STAGE[b]}`; };
  const tip = (t) => `<button class="tip" aria-label="${t}" data-tip="${t}">i</button>`;
  const partial = (s) => { const miss = s.all.filter((p) => !s.by.includes(p)); return miss.length && s.by.length ? tip(`${miss.map((p) => PNAME[p]).join(", ")} does not report this step, so it is left out of both sides.`) : ""; };
  const miss = () => KEYS.filter((k) => !stages().includes(k));

  /* ── Filter bar ─────────────────────────────────────────────────────────── */
  const PRE = [[1, "Last day"], [7, "Last 7 days"], [14, "Last 14 days"], [30, "Last 30 days"]];
  const rangeName = () => (st.to === LAST && PRE.find((p) => p[0] === len(st))?.[1]) || "Dates";
  const dates = (a, f, t) => `<div class="dates"><input type="date" aria-label="From" data-date="${a}f" value="${DAYS[f]}" min="${DAYS[0]}" max="${DAYS[LAST]}"><span>to</span><input type="date" aria-label="To" data-date="${a}t" value="${DAYS[t]}" min="${DAYS[0]}" max="${DAYS[LAST]}"></div>`;
  const KIND = () => [["before", len(st) === 1 ? "The day before" : "The period before"], ["weekday", len(st) === 1 ? "The same day last week" : "The same weekdays before"], ["other", "Other dates"], ["none", "Nothing"]];
  const pops = {
    range: () => PRE.map(([n, l]) => `<button class="menu-item ${st.to === LAST && len(st) === n ? "on" : ""}" data-act="range:${n}">${l}<span class="right">${win({ from: LAST - n + 1, to: LAST })}</span></button>`).join("") + `<div class="divider"></div>` + dates("r", st.from, st.to),
    cmp: () => KIND().map(([k, l]) => `<button class="menu-item ${st.cmp === k ? "on" : ""}" data-act="cmp:${k}">${l}<span class="right">${k === "none" || k === "other" ? "" : win(cmpWin(k))}</span></button>`).join("") + (st.cmp === "other" ? dates("c", st.cf, st.ct) : ""),
  };
  pops.plats = () => PLATS.map((p) => `<button class="menu-item ${st.plats.has(p) ? "on" : ""}" aria-pressed="${st.plats.has(p)}" data-act="plat:${p}">${C.pg(p, "sm")}&ensp;${PNAME[p]}<span class="right">${st.plats.has(p) ? I("check", 14) : ""}</span></button>`).join("");
  const bar = (o = {}) => { const c = cmpWin(); return `<div class="bar">
    <span class="datepill"><button aria-label="Earlier" data-act="shift:-1">${I("left", 15)}</button><button class="lab" data-pop="range">${I("calendar", 15)}${rangeName()}<small>${win(st)}</small></button><button aria-label="Later" data-act="shift:1">${I("right", 15)}</button></span>
    ${o.noCmp ? "" : `<button class="pill ${c ? "on" : ""}" data-pop="cmp">${I("compare", 15)}${c ? `against <b>${win(c)}</b>` : "Compare"} ${I("down", 12)}</button>`}
    <button class="pill" data-pop="plats">${I("target", 15)}Platforms <b>${st.plats.size === PLATS.length ? "All" : [...st.plats].map((p) => PNAME[p]).join(", ")}</b> ${I("down", 12)}</button>
    <button class="pill" title="Product, type, angle: as today">${I("filter", 15)}Filters</button><span class="pill right" title="As today">${I("eyeoff", 15)}Excluded hidden</span></div>`; };
  const head = () => `<div class="page-head"><div><h1>Funnel</h1></div><div class="actions"><span class="note">${C.pg("google", "sm")}Google is left out: it doesn’t report these steps.</span></div></div>`;
  const notes = () => { const m = miss(), c = cmpWin(), out = []; if (m.length && st.state !== "empty") out.push(`${m.map((k) => STAGE[k]).join(" and ")} ${m.length > 1 ? "are" : "is"} not reported in these uploads, so LP views lead straight to Conversions.`); if (c && !rows(c).length && st.state !== "empty") out.push(`Nothing was recorded on ${win(c)}, so there is nothing to compare with.`); else if (st.state !== "empty") for (const w of [st, c]) if (w && len(w) > 1 && NOUP >= w.from && NOUP <= w.to) out.push(`${day(NOUP)} has no upload: ${win(w)} holds ${len(w) - 1} days of results, not ${len(w)}${c ? ", so counts are compared per day" : ""}.`); return out.map((t) => `<p class="quiet">${I("info", 14)}${t}</p>`).join(""); };
  const empty = () => `<section class="card empty"><span class="eic">${I("filter", 22)}</span><b>No ad results on ${win(st)} for these filters</b><p>The last day with results is Dec 24, 2026.</p><div class="row g8" style="justify-content:center"><button class="btn primary" data-act="demo:full">Go to Dec 18 – 24</button><button class="btn" data-act="demo:full">Clear the filters</button></div></section>`;

  /* ── Chart: one rate on its own axis, volume under it ───────────────────── */
  let charts = [];
  const nice = (lo, hi) => { const span = hi - lo || hi || 1, rawS = span / 3, mag = 10 ** Math.floor(Math.log10(rawS)), s = [1, 2, 2.5, 5, 10].find((m) => m * mag >= rawS) * mag; const a = Math.max(0, Math.floor(lo / s) * s), t = []; for (let v = a; v < hi + s * .999; v += s) t.push(v); return t; };
  const chart = (o) => { charts.push(o); return `<div class="ch" style="height:${o.h || 240}px" data-ch="${charts.length - 1}"></div>`; };
  const path = (pts) => { let d = "", on = false; for (const p of pts) { if (p == null) { on = false; continue; } d += `${on ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; on = true; } return d; };
  const drawOne = (el) => {
    const o = charts[+el.dataset.ch], W = el.clientWidth, H = o.h || 240; if (!W || !o) return;
    const n = o.series[0].vals.length, L = 44, R = 10, T = 12, VH = o.vol ? (o.volH || 44) : 0, B = H - 22, PB = B - (VH ? VH + 12 : 0);
    const all = o.series.flatMap((s) => s.vals).filter((v) => v != null); if (!all.length) { el.innerHTML = `<div class="noline">No results on these days</div>`; return; }
    const pad = (Math.max(...all) - Math.min(...all)) * .12 || Math.max(...all) * .1, t = nice(Math.max(0, Math.min(...all) - pad), Math.max(...all) + pad), lo = t[0], hi = t[t.length - 1];
    const bw = (W - L - R) / n, x = (i) => L + bw * (i + .5), y = (v) => T + (PB - T) * (1 - (v - lo) / (hi - lo));
    const vm = o.vol ? Math.max(1, ...o.vol.vals.filter((v) => v != null), ...(o.vol.cmp || []).filter((v) => v != null)) : 1;
    let s = `<svg width="${W}" height="${H}" role="img" aria-label="${o.label || ""}">`;
    if (o.shade) s += `<rect x="${x(o.shade[0]) - bw / 2}" y="${T - 6}" width="${bw * (o.shade[1] - o.shade[0] + 1)}" height="${B - T + 6}" rx="8" fill="var(--module-soft-2)"/>`;
    for (const v of t) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-dasharray="3 5"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${o.axis ? o.axis(v) : (v * 100).toFixed(hi - lo < .01 ? 2 : hi - lo < .06 ? 1 : 0) + "%"}</text>`;
    if (o.vol) o.vol.vals.forEach((v, i) => { const c = o.vol.cmp?.[i], w = Math.min(26, bw * .62); if (c != null) s += `<rect x="${x(i) - w / 2}" y="${B - VH * c / vm}" width="${w}" height="${VH * c / vm}" rx="2" fill="none" stroke="var(--ink-3)" stroke-dasharray="2 2"/>`; if (v != null) s += `<rect x="${x(i) - w / 2}" y="${B - Math.max(1, VH * v / vm)}" width="${w}" height="${Math.max(1, VH * v / vm)}" rx="2" fill="color-mix(in srgb, var(--module) 30%, var(--card))"/>`; });
    for (const q of [...o.series].reverse()) { const pts = q.vals.map((v, i) => v == null ? null : [x(i), y(v)]); s += `<path d="${path(pts)}" fill="none" stroke="${q.color}" stroke-width="${q.w || 2.4}" ${q.dash ? `stroke-dasharray="5 4"` : ""} stroke-linejoin="round" stroke-linecap="round"/>`; if (!q.dash && n <= 31 && !q.thin) pts.forEach((p) => { if (p) s += `<circle cx="${p[0]}" cy="${p[1]}" r="${n > 16 ? 2.2 : 3.2}" fill="var(--card)" stroke="${q.color}" stroke-width="2"/>`; }); }
    o.series[0].vals.forEach((v, i) => { if (v == null && (o.from ?? -99) + i === NOUP) s += `<text x="${x(i)}" y="${PB - 6}" text-anchor="middle" class="gap" transform="rotate(-90 ${x(i)} ${PB - 6})" dx="26" dy="4">no upload</text>`; });
    (o.marks || []).forEach((m) => { if (m.i < 0 || m.i >= n) return; s += `<line x1="${x(m.i)}" x2="${x(m.i)}" y1="${T - 4}" y2="${B}" stroke="var(--ink-2)" stroke-dasharray="2 3"/><rect x="${x(m.i) - 9}" y="${T - 10}" width="18" height="18" rx="6" fill="${m.c || "var(--ink)"}"/><text x="${x(m.i)}" y="${T + 3}" text-anchor="middle" class="mk">${m.t}</text>`; });
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - L) / 62)))); for (let i = n - 1; i >= 0; i -= every) s += `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${o.x(i)}</text>`;
    s += `<g class="hv" visibility="hidden"><line y1="${T}" y2="${B}" stroke="var(--ink-3)"/></g></svg><div class="tt" hidden></div>`;
    el.innerHTML = s; const hv = el.querySelector(".hv"), tt = el.querySelector(".tt");
    el._show = (i, lead) => { if (i == null) { hv.setAttribute("visibility", "hidden"); tt.hidden = true; return; } hv.setAttribute("visibility", "visible"); hv.firstChild.setAttribute("x1", x(i)); hv.firstChild.setAttribute("x2", x(i)); if (o.tip && (lead || !o.sync)) { tt.hidden = false; tt.innerHTML = o.tip(i); const w = tt.offsetWidth; tt.style.left = Math.max(0, Math.min(W - w, x(i) < W / 2 ? x(i) + 12 : x(i) - w - 12)) + "px"; } };
    const idx = (e) => { const b = el.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor((e.clientX - b.left - L) / bw))); };
    el.onpointermove = (e) => { const i = idx(e); if (o.sync) { document.querySelectorAll(".ch").forEach((c) => charts[+c.dataset.ch]?.sync === o.sync && c._show?.(i, c === el)); FN.onHover?.(i); } else el._show(i, true); };
    el.onpointerleave = () => { if (o.sync) { document.querySelectorAll(".ch").forEach((c) => c._show?.(null)); FN.onHover?.(null); } else el._show(null); };
    if (o.pick) { el.style.cursor = "pointer"; el.onclick = (e) => o.pick(idx(e)); }
  };
  const draw = () => document.querySelectorAll(".ch").forEach(drawOne);
  const spark = (vals, c = "var(--module)", w = 110, h = 30, prev) => { const a = [...vals, ...(prev || [])].filter((v) => v != null); if (a.length < 2) return ""; const lo = Math.min(...a), hi = Math.max(...a), f = (q) => path(q.map((v, i) => v == null ? null : [3 + i / Math.max(1, q.length - 1) * (w - 6), h - 4 - (v - lo) / (hi - lo || 1) * (h - 8)])); return `<svg class="spk" width="${w}" height="${h}" aria-hidden="true">${prev ? `<path d="${f(prev)}" fill="none" stroke="var(--ink-3)" stroke-width="1.4" stroke-dasharray="3 3"/>` : ""}<path d="${f(vals)}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`; };
  /** The chart card for one step: its rate now and before, people who arrived under it. */
  const stepChart = (k, o = {}) => {
    const c0 = ctx(), cw = cmpWin(), cmp = c0.same && cw && rows(cw).length ? cw : null, a = k.split(">")[0];
    const now = stepSeries(c0, k), was = cmp ? stepSeries(cmp, k).slice(0, now.length) : null, vol = series(c0, (t) => t.steps[k]?.ins ?? null), volC = cmp ? series(cmp, (t) => t.steps[k]?.ins ?? null).slice(0, now.length) : null;
    const marks = []; if (!c0.same && cw && cw.from === cw.to && cw.from >= c0.from) marks.push({ i: cw.from - c0.from, t: "vs", c: "var(--ink-2)" });
    return chart({ h: o.h || 260, volH: o.volH, from: c0.from, label: `${RATE[k]} by day`, shade: c0.same ? null : [st.from - c0.from, st.to - c0.from], marks: o.marks ? o.marks(c0) : marks, pick: o.pick && ((i) => o.pick(c0.from + i)), sync: o.sync,
      series: [{ vals: now, color: o.color || "var(--module)" }, ...(was ? [{ vals: was, color: "var(--ink-3)", dash: true, w: 1.8 }] : [])], vol: { vals: vol, cmp: volC }, x: (i) => day(c0.from + i),
      tip: (i) => `<b>${wday(c0.from + i)} ${day(c0.from + i)}</b><span><i style="background:var(--module)"></i>${RATE[k]}<em>${pct(now[i])}</em></span>${was ? `<span><i style="background:var(--ink-3)"></i>${day(cmp.from + i)}<em>${pct(was[i])}</em></span>` : ""}<span>${STAGE[a]}<em>${n0(vol[i])}</em></span>` });
  };
  const legend = (k) => { const cw = cmpWin(), c0 = ctx(), on = c0.same && cw && rows(cw).length; return `<div class="lgd"><span><i class="ln"></i>${win(c0)}</span>${on ? `<span><i class="ln dash"></i>${win(cw)}</span>` : ""}<span><i class="bx"></i>${STAGE[k.split(">")[0]]}</span></div>`; };

  /* ── The table by platform / campaign / ad set ──────────────────────────── */
  const breakdown = (w, c, o = {}) => {
    const cur = agg(rows(w)), prev = c && agg(rows(c)), f = fell(cur, prev), ps = pairs().map((p) => p.join(">")); if (!ps.includes("lp>conv")) ps.push("lp>conv");
    const keyOf = st.level === "campaign" ? (x) => x.camp : (x) => `${x.camp} ➤ ${x.set}`, list = (fl) => [...new Set(rows(w, fl).map(keyOf))].map((k) => ({ k, f: (x) => keyOf(x) === k && (!fl || fl(x)) })).sort((a, b) => sum(rows(w, b.f), "spend") - sum(rows(w, a.f), "spend"));
    const nd = prev ? cur.n / prev.n : 1;
    const cells = (fl) => { const t = agg(rows(w, fl)), p = c && agg(rows(c, fl)); if (!t) return ""; return `<td class="n"><b>${usd(t.spend, 0)}</b>${p ? dtext(chg(t.spend, p.spend * nd), { flat: 1 }) : ""}</td><td class="n">${usd(t.cpm)}${p ? dtext(chg(t.cpm, p.cpm), { invert: 1 }) : ""}</td>${ps.map((k) => { const s = t.steps[k], q = p?.steps[k], d = chg(s?.rate, q?.rate), hot = f?.k === k && d != null && d < -.1; return `<td class="n st ${f?.k === k ? "hot" : ""}" title="${s?.rate == null ? "Not reported" : `${n0(s.out)} of ${n0(s.ins)}${q?.rate != null ? ` · was ${pct(q.rate)}` : ""}`}"><b>${pct(s?.rate)}</b>${s?.rate == null ? "" : p ? dtext(d, { fell: hot }) : ""}${o.spark && s?.rate != null ? spark(stepSeries(ctx(w), k, fl), hot ? "var(--behind)" : "var(--module)", 84, 22) : ""}</td>`; }).join("")}<td class="n"><b>${n0(t.conv)}</b>${p ? dtext(chg(t.conv, p.conv * nd)) : ""}</td><td class="n">${usd(t.cpa)}${p ? dtext(chg(t.cpa, p.cpa), { invert: 1 }) : ""}</td><td class="n">${t.roas.toFixed(2)}×${p ? dtext(chg(t.roas, p.roas)) : ""}</td>`; };
    const logos = (fl) => [...new Set(rows(w, fl).map((x) => x.p))].map((p) => C.pg(p, "sm")).join(" ");
    const body = st.group ? PLATS.filter((p) => rows(w, (x) => x.p === p).length).map((p) => { const kids = list((x) => x.p === p), op = st.open.has(p); return `<tr><td class="pin"><button class="exp" aria-expanded="${op}" data-act="open:${p}"><span class="caret">${I(op ? "down" : "right", 13)}</span>${C.pg(p, "sm")}<b>${PNAME[p]}</b><small class="q hide-phone">${kids.length}</small></button></td>${cells((x) => x.p === p)}</tr>${op ? kids.map((q) => `<tr class="kid"><td class="pin"><a href="#" class="nm" title="${q.k}">${q.k}</a></td>${cells(q.f)}</tr>`).join("") : ""}`; }).join("") : list().map((q) => `<tr><td class="pin"><a href="#" class="nm" title="${q.k}"><b>${q.k}</b></a> ${logos(q.f)}</td>${cells(q.f)}</tr>`).join("");
    const seg2 = (act, v, opts) => `<span class="seg sm">${opts.map(([k, l]) => `<button class="${v === k ? "on" : ""}" aria-pressed="${v === k}" data-act="${act}:${k}">${l}</button>`).join("")}</span>`;
    return `<section class="card flush"><div class="card-head"><h3>${st.group ? "By platform" : st.level === "campaign" ? "By campaign" : "By ad set"}</h3>${c && prev ? `<span class="q">${win(w)} against ${win(c)}</span>` : ""}<div class="tools"><span class="q">Group by platform</span>${seg2("group", st.group ? "1" : "0", [["1", "On"], ["0", "Off"]])}${seg2("level", st.level, [["campaign", "Campaign"], ["adset", "Ad set"]])}<button class="iconbtn flat sm" aria-label="Columns" title="Columns">${I("columns", 15)}</button><button class="iconbtn flat sm" aria-label="Download" title="Download">${I("download", 15)}</button></div></div>
      <div class="tbl-wrap"><table class="tbl two"><thead><tr><th class="pin">${st.group ? "Platform" : st.level === "campaign" ? "Campaign" : "Ad set"}</th><th class="n">Spend</th><th class="n">CPM</th>${ps.map((k) => `<th class="n ${f?.k === k ? "hot" : ""}">${RATE[k]}</th>`).join("")}<th class="n">Conv.</th><th class="n">CPA</th><th class="n">ROAS</th></tr></thead><tbody>${body}<tr class="total"><td class="pin">Total</td>${cells()}</tr></tbody></table></div></section>`;
  };

  /* ── The days ───────────────────────────────────────────────────────────── */
  const daysTable = (o = {}) => {
    const c0 = o.win || ctx(), ps = pairs().map((p) => p.join(">")), tot = agg(rows(st)), norm = agg(rows(c0)), last = !ps.includes("lp>conv");
    const mx = {}; for (let i = c0.from; i <= c0.to; i++) { const t = agg(rows({ from: i, to: i })); if (t) for (const k of ["spend", ...KEYS]) mx[k] = Math.max(mx[k] || 1, t[k] || 0); }
    const heat = (v, base) => { const d = chg(v, base); return d == null ? "" : d <= -.1 ? "lo" : d >= .1 ? "hi" : ""; };
    let out = "";
    for (let i = c0.to; i >= c0.from; i--) {
      const t = agg(rows({ from: i, to: i })), lw = i >= 7 ? agg(rows({ from: i - 7, to: i - 7 })) : null, inR = i >= st.from && i <= st.to;
      const wd = wday(i), cls = `${inR ? "" : "outr"} ${o.rowCls?.(i) || ""} ${wd === "Sun" ? "wk" : ""}`;
      const lead = `<td class="pin"><span class="dn">${o.lead ? o.lead(i) : ""}<button class="dayb" data-act="day:${i}" title="Show only this day"><b>${wd}</b> ${day(i)}</button></span></td>`;
      if (!t) { out += `<tr class="${cls}">${lead}<td colspan="${ps.length + 4}" class="q">Nothing uploaded for this day</td></tr>`; continue; }
      const bar1 = (k) => o.bars ? `<i class="vb"><u style="width:${(t[k] || 0) / mx[k] * 100}%"></u></i>` : "";
      out += `<tr class="${cls}">${lead}<td class="n">${usd(t.spend, 0)}${bar1("spend")}</td><td class="n">${n0(t.imp)}${bar1("imp")}</td>${ps.map((k) => { const s = t.steps[k], b = k.split(">")[1]; return `<td class="n st ${heat(s.rate, norm?.steps[k]?.rate)}" title="${s.rate == null ? "Not reported" : `${n0(s.out)} of ${n0(s.ins)}`}"><b>${pct(s.rate)}</b><small class="q">${n0(t[b])}</small>${bar1(b)}</td>`; }).join("")}${last || o.week ? `<td class="n"><b>${last ? pct(t.steps["lp>conv"].rate) : ""}</b>${o.week ? dtext(chg(t.steps["lp>conv"].rate, lw?.steps["lp>conv"].rate)) : ""}</td>` : ""}<td class="n">${usd(t.cpa)}</td></tr>`;
    }
    const total = tot ? `<tr class="total"><td class="pin">${win(st)}</td><td class="n">${usd(tot.spend, 0)}</td><td class="n">${n0(tot.imp)}</td>${ps.map((k) => `<td class="n"><b>${pct(tot.steps[k].rate)}</b><small class="q">${n0(tot[k.split(">")[1]])}</small></td>`).join("")}${last || o.week ? `<td class="n">${last ? pct(tot.steps["lp>conv"].rate) : ""}</td>` : ""}<td class="n">${usd(tot.cpa)}</td></tr>` : "";
    return `<div class="tbl-wrap days"><table class="tbl two"><thead><tr><th class="pin">Day</th><th class="n">Spend</th><th class="n">Impressions</th>${ps.map((k) => `<th class="n ${o.stepHead && st.step === k ? "sel" : ""}">${o.stepHead ? `<button data-act="step:${k}">${RATE[k]}<small>${STAGE[k.split(">")[1]]}</small></button>` : `${RATE[k]}<small>${STAGE[k.split(">")[1]]}</small>`}</th>`).join("")}${last || o.week ? `<th class="n">${last ? "CvR (LP)" : "Change"}${o.week ? `<small>vs a week before</small>` : ""}</th>` : ""}<th class="n">CPA</th></tr></thead><tbody>${out}${total}</tbody></table></div>`;
  };

  /* ── Mount ──────────────────────────────────────────────────────────────── */
  let view, acts = {};
  const clampWin = () => { if (st.from > st.to) [st.from, st.to] = [st.to, st.from]; if (st.cf > st.ct) [st.cf, st.ct] = [st.ct, st.cf]; };
  const base = {
    range: (n) => { st.to = LAST; st.from = LAST - n + 1; if (+n === 1 && st.cmp === "before") st.cmp = "weekday"; st.pop = null; },
    cmp: (k) => { st.cmp = k; if (k !== "other") st.pop = null; }, shift: (d) => { const n = len(st) * +d; if (st.to + n <= LAST && st.from + n >= 0) { st.from += n; st.to += n; } },
    plat: (p) => { st.plats.has(p) ? st.plats.size > 1 && st.plats.delete(p) : st.plats.add(p); }, step: (k) => { st.step = k; }, level: (v) => { st.level = v; }, group: (v) => { st.group = v === "1"; }, open: (p) => { st.open.has(p) ? st.open.delete(p) : st.open.add(p); },
    day: (i) => { st.from = st.to = +i; if (st.cmp === "before") st.cmp = "weekday"; scrollTo({ top: 0 }); }, demo: () => { st.state = "cmp"; POOL = raw(); },
  };
  const paint = () => {
    const app = document.getElementById("app"), sx = app.querySelector(".bar")?.scrollLeft || 0; charts = [];
    const sgs = pairs().map((p) => p.join(">")); if (!sgs.includes(st.step) && st.step !== "lp>conv") st.step = fell(agg(rows(st)), agg(rows(cmpWin())))?.k || sgs[2] || sgs[0];
    app.innerHTML = view(); const b = app.querySelector(".bar"); if (b) b.scrollLeft = sx;
    draw();
    let pop = document.getElementById("pop"); pop?.remove();
    if (st.pop) { const btn = app.querySelector(`[data-pop="${st.pop}"]`).getBoundingClientRect(); pop = document.createElement("div"); pop.id = "pop"; pop.className = "pop fpop"; pop.innerHTML = pops[st.pop](); document.body.append(pop); pop.style.left = Math.max(10, Math.min(btn.left, innerWidth - pop.offsetWidth - 10)) + "px"; pop.style.top = btn.bottom + 6 + "px"; }
  };
  const mount = (v, a = {}) => {
    view = v; acts = { ...base, ...a };
    CW.brand.adsThrough = "Dec 31"; C.shell(); paint();
    document.addEventListener("click", (e) => {
      if (e.target.closest(".sb a, .hd a, .dock a, #app a")) { e.preventDefault(); return; }
      const tp = e.target.closest("[data-tip]"); document.querySelector(".tipbox2")?.remove(); if (tp) { const d = document.createElement("div"), b = tp.getBoundingClientRect(); d.className = "tipbox2"; d.textContent = tp.dataset.tip; document.body.append(d); d.style.left = Math.max(10, Math.min(b.left, innerWidth - d.offsetWidth - 10)) + "px"; d.style.top = b.bottom + 6 + "px"; return; }
      const p = e.target.closest("[data-pop]"); if (p) { st.pop = st.pop === p.dataset.pop ? null : p.dataset.pop; paint(); return; }
      const t = e.target.closest("[data-act]"); if (t) { const [k, ...v] = t.dataset.act.split(":"); acts[k]?.(v.join(":"), e); paint(); return; }
      if (st.pop && !e.target.closest("#pop")) { st.pop = null; paint(); }
    });
    document.addEventListener("change", (e) => { const k = e.target.dataset?.date; if (!k || !e.target.value) return; const i = at(e.target.value), set = { rf: "from", rt: "to", cf: "cf", ct: "ct" }[k]; if (set) st[set] = i; else acts.date?.(k, i); clampWin(); paint(); });
    addEventListener("scroll", () => { if (st.pop) { st.pop = null; document.getElementById("pop")?.remove(); } }, { passive: true });
    let w = innerWidth; addEventListener("resize", () => { if (w !== innerWidth) { w = innerWidth; draw(); } }); document.fonts?.ready.then(draw);
  };
  return { st, I, DAYS, LAST, STAGE, ONE, RATE, PLATS, PNAME, KEYS, len, cmpWin, rows, agg, step, stages, pairs, chg, fell, culprit, series, stepSeries, ctx, day, wday, win, n0, pct, usd, cost, sg, tone, delta, dtext, name, tip, partial, bar, head, notes, empty, chart, spark, stepChart, legend, breakdown, daysTable, mount, paint, dates, at };
})();
