/* Shared pieces for the three "deeper reports" mockups. Invented brand and numbers. */
const DX = (() => {
  const q = new URLSearchParams(location.search);
  const screen = q.get("screen") || "build";
  const DAYS = ["Dec 23", "Dec 24", "Dec 25", "Dec 26", "Dec 27", "Dec 28", "Dec 29"];
  const D = {
    spend: [470, 540, 520, 700, 796, 510, 820], spendB: [430, 505, 560, 610, 640, 480, 523],
    orders: [96, 104, 99, 131, 148, 92, 110], ordersB: [88, 97, 108, 112, 119, 90, 85],
    net: [11900, 12800, 12300, 16100, 18200, 11400, 13700], netB: [11100, 12000, 13300, 13900, 14600, 11200, 10500],
    cml: [24.1, 23.0, 23.4, 21.2, 20.4, 24.6, 22.3], cmlB: [24.8, 24.2, 22.9, 23.5, 23.1, 24.9, 25.2],
    plan: [600, 600, 600, 650, 650, 600, 600],
  };
  const PLAT = [["Meta", 0.5, "var(--m-ads)"], ["TikTok", 0.3, "var(--m-store)"], ["Snapchat", 0.2, "var(--m-budget)"]];
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const usd = (v) => "$" + Math.round(v).toLocaleString("en-US");
  const usd2 = (v) => "$" + v.toFixed(2);
  const sar = (v) => Math.round(v).toLocaleString("en-US") + " SAR";
  const int = (v) => Math.round(v).toLocaleString("en-US");
  const pct = (v) => v.toFixed(1) + "%";
  /** A change, coloured by whether it is good for that number (spend up is not "good", so it stays ink). */
  const chg = (now, before, good) => {
    const c = ((now - before) / before) * 100;
    const cls = good === 0 ? "" : (c >= 0) === (good > 0) ? "up" : "down";
    return `<span class="${cls}">${c >= 0 ? "+" : "−"}${Math.abs(c).toFixed(1)}%</span>`;
  };
  const pts = (now, before) => `<span class="${now >= before ? "up" : "down"}">${now >= before ? "+" : "−"}${Math.abs(now - before).toFixed(1)} pts</span>`;
  const dot = (s) => `<span class="src ${s}"></span>`;
  const head = (title) => `<div class="rp-head"><small>Noor Home</small><h2>${title || "Weekly money view"}</h2><p>Dec 23 – Dec 29, 2026 <span>vs Dec 16 – Dec 22, 2026</span></p></div>`;
  const bar = (title, extra) => `<div class="fx-head"><h1>${title}</h1>${extra || ""}<span class="chip green">Saved</span><button class="btn sm">PDF</button><button class="btn sm">Share</button><button class="btn sm primary">Save version</button></div>`;

  /** The columns a day table can carry. each: key, page, heading, how it prints, whether up is good (1), bad (-1) or neither (0). */
  const COLS = {
    spend: { s: "ads", l: "Spend", f: usd, a: D.spend, b: D.spendB, good: 0, total: (a) => sum(a) },
    orders: { s: "store", l: "Orders", f: int, a: D.orders, b: D.ordersB, good: 1, total: (a) => sum(a) },
    net: { s: "pricing", l: "Net revenue", f: sar, a: D.net, b: D.netB, good: 1, total: (a) => sum(a) },
    cml: { s: "pricing", l: "CML %", f: pct, a: D.cml, b: D.cmlB, good: 1, share: true, total: (a) => sum(a) / a.length },
    cpo: { s: "calc", l: "Spend per order", f: usd2, a: D.spend.map((v, i) => v / D.orders[i]), b: D.spendB.map((v, i) => v / D.ordersB[i]), good: -1, total: null },
  };
  COLS.cpo.total = () => sum(D.spend) / sum(D.orders);
  const totalOf = (c, which) => (c === COLS.cpo ? (which === "b" ? sum(D.spendB) / sum(D.ordersB) : sum(D.spend) / sum(D.orders)) : c.total(c[which]));

  /**
   * A table with one row per day. `cols` = keys; `cmp` = per key, what stands
   * beside it: "b" the period before, "c" the change. `heat` shades a column.
   */
  const dayTable = (cols, cmp, opt) => {
    const o = opt || {};
    const cell = (c, i, which) => (i === null ? totalOf(c, which) : c[which][i]);
    const change = (c, i) => (c.share ? pts(cell(c, i, "a"), cell(c, i, "b")) : chg(cell(c, i, "a"), cell(c, i, "b"), c.good));
    const group = cols.map((k) => { const c = COLS[k], n = 1 + (cmp[k] || "").length; return `<th colspan="${n}" class="grp-h">${c.s === "calc" ? `<span class="fx-badge">fx</span>` : dot(c.s)} ${c.l}</th>`; }).join("");
    const sub = cols.map((k) => `<th>${o.short ? "now" : "Dec 23–29"}</th>` + [...(cmp[k] || "")].map((x) => `<th class="q">${x === "b" ? "before" : "change"}</th>`).join("")).join("");
    const row = (label, i, cls) => `<tr class="${cls || ""}"><td>${label}</td>` + cols.map((k) => {
      const c = COLS[k], v = cell(c, i, "a");
      const shade = o.heat === k && i !== null ? ` style="background:color-mix(in srgb, var(--module) ${Math.round(((v - Math.min(...c.a)) / (Math.max(...c.a) - Math.min(...c.a))) * 26)}%, transparent)"` : "";
      return `<td${shade}>${c.f(v)}</td>` + [...(cmp[k] || "")].map((x) => `<td class="q">${x === "b" ? c.f(cell(c, i, "b")) : change(c, i)}</td>`).join("");
    }).join("") + "</tr>";
    return `<div class="scrollx"><table class="stmt day"><thead><tr><th rowspan="2">${o.rowName || "Day"}</th>${group}</tr><tr>${sub}</tr></thead><tbody>
      ${DAYS.map((d, i) => row(d, i, o.sel === i ? "hl" : "")).join("")}${row("Total", null, "total")}</tbody></table></div>`;
  };

  /** One chart drawer, five looks: line · bars (now beside before) · stacked (by platform) · combo (bars + line) · area. */
  const chart = (type, o) => {
    const opt = o || {}, W = 600, H = 230, L = 46, R = 554, T = 14, B = 190, n = 7;
    const x = (i) => L + 36 + i * ((R - L - 72) / (n - 1)), y = (v, max) => B - (v / max) * (B - T);
    const path = (a, max) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v, max).toFixed(1)}`).join(" ");
    const grid = [0, 250, 500, 750, 1000].map((v) => `<line x1="${L}" x2="${R}" y1="${y(v, 1000)}" y2="${y(v, 1000)}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="${L - 6}" y="${y(v, 1000) + 4}" text-anchor="end" font-size="11" fill="var(--ink-3)">$${v}</text>`).join("");
    const xs = DAYS.map((d, i) => `<text x="${x(i)}" y="${B + 20}" text-anchor="middle" font-size="11" fill="var(--ink-3)">${d.replace("Dec ", "")}</text>`).join("");
    let body = "", legend = "";
    const lg = (c, t, dash) => `<span><i style="background:${c}${dash ? ";opacity:.45" : ""}"></i>${t}</span>`;
    if (type === "line" || type === "area") {
      const area = type === "area" ? `<path d="${path(D.spend, 1000)} L${x(6)},${B} L${x(0)},${B} Z" fill="var(--module)" opacity=".12"/>` : "";
      body = `${area}<path d="${path(D.spendB, 1000)}" fill="none" stroke="var(--ink-3)" stroke-width="2" stroke-dasharray="5 5"/><path d="${path(D.spend, 1000)}" fill="none" stroke="var(--module)" stroke-width="2.6"/>${D.spend.map((v, i) => `<circle cx="${x(i)}" cy="${y(v, 1000)}" r="3.2" fill="var(--module)"/>`).join("")}`;
      legend = lg("var(--module)", "Spend · Dec 23–29") + lg("var(--ink-3)", "Dec 16–22", true);
    } else if (type === "bars") {
      body = D.spend.map((v, i) => `<rect x="${x(i) - 17}" y="${y(D.spendB[i], 1000)}" width="15" height="${B - y(D.spendB[i], 1000)}" rx="3" fill="var(--ink-3)" opacity=".4"/><rect x="${x(i) + 2}" y="${y(v, 1000)}" width="15" height="${B - y(v, 1000)}" rx="3" fill="var(--module)"/>`).join("");
      legend = lg("var(--module)", "Spend · Dec 23–29") + lg("var(--ink-3)", "Dec 16–22", true);
    } else if (type === "stacked") {
      body = D.spend.map((v, i) => { let base = 0; return PLAT.map(([, share, c]) => { const h = (v * share / 1000) * (B - T); const r = `<rect x="${x(i) - 15}" y="${B - base - h}" width="30" height="${h - 1.5}" rx="3" fill="${c}"/>`; base += h; return r; }).join(""); }).join("")
        + (opt.planLine ? `<path d="${path(D.plan, 1000)}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="2 5"/>` : "");
      legend = PLAT.map(([p, , c]) => lg(c, p)).join("") + (opt.planLine ? lg("var(--ink)", "Planned spend") : "");
    } else if (type === "combo") {
      const y2 = (v) => B - ((v - 15) / 15) * (B - T);
      body = D.spend.map((v, i) => `<rect x="${x(i) - 15}" y="${y(v, 1000)}" width="30" height="${B - y(v, 1000)}" rx="3" fill="var(--m-ads)" opacity=".8"/>`).join("")
        + `<path d="${D.cml.map((v, i) => `${i ? "L" : "M"}${x(i)},${y2(v).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--m-pricing)" stroke-width="2.6"/>` + D.cml.map((v, i) => `<circle cx="${x(i)}" cy="${y2(v)}" r="3.2" fill="var(--m-pricing)"/>`).join("")
        + [15, 20, 25, 30].map((v) => `<text x="${R + 4}" y="${y2(v) + 4}" font-size="11" fill="var(--ink-3)">${v}%</text>`).join("");
      legend = lg("var(--m-ads)", "Spend · USD, left") + lg("var(--m-pricing)", "CML % · right");
    }
    return `<svg class="ch" viewBox="0 0 ${W} ${H - 10}" role="img" aria-label="${opt.label || "Chart by day"}">${grid}${body}${xs}</svg><div class="legend2">${legend}</div>`;
  };
  /** A small picture of a chart look, for the "which chart" choices. */
  const thumb = (type) => {
    const b = [9, 13, 11, 17, 20, 12, 18];
    const bars = (w, op) => b.map((v, i) => `<rect x="${4 + i * 8}" y="${26 - v}" width="${w}" height="${v}" rx="1" fill="currentColor" opacity="${op}"/>`).join("");
    const line = (dash) => `<path d="${b.map((v, i) => `${i ? "L" : "M"}${6 + i * 8},${26 - v}`).join(" ")}" fill="none" stroke="currentColor" stroke-width="2" ${dash || ""}/>`;
    const pic = { line: line(), area: `<path d="${b.map((v, i) => `${i ? "L" : "M"}${6 + i * 8},${26 - v}`).join(" ")} L54,26 L6,26 Z" fill="currentColor" opacity=".25"/>` + line(), bars: bars(5, 1),
      stacked: b.map((v, i) => `<rect x="${4 + i * 8}" y="${26 - v}" width="5" height="${v * 0.5}" fill="currentColor"/><rect x="${4 + i * 8}" y="${26 - v * 0.5}" width="5" height="${v * 0.5}" fill="currentColor" opacity=".4"/>`).join(""),
      combo: bars(5, 0.35) + `<path d="M6,10 L14,12 L22,11 L30,15 L38,17 L46,9 L54,13" fill="none" stroke="currentColor" stroke-width="2"/>`,
      table: [6, 12, 18, 24].map((yy) => `<rect x="4" y="${yy - 3}" width="52" height="3" rx="1" fill="currentColor" opacity="${yy === 6 ? 1 : 0.35}"/>`).join(""),
      heat: b.map((v, i) => `<rect x="${4 + i * 8}" y="8" width="6" height="14" rx="2" fill="currentColor" opacity="${v / 22}"/>`).join("") };
    return `<svg viewBox="0 0 60 30" width="60" height="30">${pic[type]}</svg>`;
  };
  const looks = (on, list) => `<div class="looks">${list.map(([k, t]) => `<button class="${k === on ? "on" : ""}">${thumb(k)}<span>${t}</span></button>`).join("")}</div>`;
  const opt = (label, on, note) => `<div class="opt ${on ? "on" : ""}"><span class="check ${on ? "on" : ""}"><i><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><path d="M5 12l5 5 9-10"/></svg></i></span>${label}${note ? `<small>${note}</small>` : ""}</div>`;
  const mount = (screens) => { document.getElementById("app").innerHTML = (screens[screen] || screens.build)(); };
  return { screen, DAYS, D, PLAT, COLS, sum, usd, sar, int, pct, dot, head, bar, dayTable, chart, thumb, looks, opt, mount };
})();
