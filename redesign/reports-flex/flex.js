/* Shared pieces for the three "more freedom" mockups. Invented brand and numbers. */
const FX = (() => {
  const q = new URLSearchParams(location.search);
  const screen = q.get("screen") || "build";
  const SRC = { ads: "Ads", budget: "Budget", store: "Store", pricing: "Pricing" };
  /** The catalogue as proposed: every entry is a number a page already prints. */
  const CAT = [
    ["ads", "Ads", "USD", ["Spend", "Revenue (platforms)", "ROAS", "Purchases", "Cost per purchase", "CTR", "CPM", "CPC", "Impressions", "Clicks"]],
    ["budget", "Budget", "USD", ["Planned spend", "Spend against plan", "Extra costs", "Reserve used"]],
    ["store", "Store", "SAR", ["Orders", "Sales incl. VAT", "Average order", "Delivery rate"]],
    ["pricing", "Pricing · real", "SAR", ["Net revenue", "COGS", "CML", "CML %", "Ad spend % of net"]],
    ["pricing", "Pricing · plan", "SAR", ["Planned net revenue", "Planned CML", "Planned CML %"]],
  ];
  const dot = (s) => `<span class="src ${s}" title="${SRC[s]}"></span>`;
  const head = (v) => `<div class="rp-head"><small>Noor Home</small><h2>Weekly money view</h2><p>Dec 23 – Dec 29, 2026 <span>vs Dec 16 – Dec 22, 2026</span></p>${v ? "" : ""}</div>`;
  const fig = (s, lab, val, unit, sub, cls, extra) => `<div class="fig ${cls || ""}"><div class="lab">${dot(s)}${lab}</div><div class="val">${val}${unit ? `<small>${unit}</small>` : ""}</div><div class="sub">${sub || ""}</div>${extra || ""}</div>`;
  const three = (sel) => `<div class="figs">
    ${fig("ads", "Spend", "$4,355", "", `<span class="down">+16.2%</span> · $3,748`, sel === 0 ? "sel" : "")}
    ${fig("pricing", "Net revenue", "96,400", "SAR", `plan 104,000 · <span class="down">−7.3%</span>`, sel === 1 ? "sel" : "")}
    ${fig("pricing", "CML %", "22.7%", "", `plan 25.0% · <span class="down">−2.3 pts</span>`, sel === 2 ? "sel" : "")}</div>`;
  const picker = (on) => `<div class="input"><span class="ph">Search a figure</span></div>` + CAT.map(([s, name, unit, items]) => `<div class="grp"><b>${dot(s)}${name}<span class="chip outline" style="margin-left:auto">${unit}</span></b>${items.map((m) => {
      const k = on.includes(name.split(" ")[0] + ":" + m);
      return `<div class="opt ${k ? "on" : ""}"><span class="check ${k ? "on" : ""}"><i><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><path d="M5 12l5 5 9-10"/></svg></i></span>${m}</div>`;
    }).join("")}</div>`).join("");
  /** Two lines, two axes: spend (left, USD) and CML % (right). */
  const dual = () => {
    const sp = [470, 540, 520, 700, 796, 510, 820], cm = [24.1, 23.0, 23.4, 21.2, 20.4, 24.6, 22.3];
    const x = (i) => 46 + i * 84, y1 = (v) => 190 - (v / 1000) * 170, y2 = (v) => 190 - ((v - 15) / 15) * 170;
    const path = (a, y) => a.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v).toFixed(1)}`).join(" ");
    const days = ["Dec 23", "24", "25", "26", "27", "28", "Dec 29"];
    return `<svg class="ch" viewBox="0 0 600 220" role="img" aria-label="Spend and CML % by day">
      ${[0, 250, 500, 750, 1000].map((v) => `<line x1="46" x2="550" y1="${y1(v)}" y2="${y1(v)}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="40" y="${y1(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink-3)">$${v}</text>`).join("")}
      ${[15, 20, 25, 30].map((v) => `<text x="556" y="${y2(v) + 4}" font-size="11" fill="var(--ink-3)">${v}%</text>`).join("")}
      <path d="${path(sp, y1)}" fill="none" stroke="var(--m-ads)" stroke-width="2.5"/><path d="${path(cm, y2)}" fill="none" stroke="var(--m-pricing)" stroke-width="2.5" stroke-dasharray="6 4"/>
      ${days.map((d, i) => `<text x="${x(i)}" y="212" text-anchor="middle" font-size="11" fill="var(--ink-3)">${d}</text>`).join("")}</svg>
      <div class="legend2"><span><i style="background:var(--m-ads)"></i>Spend · left</span><span><i style="background:var(--m-pricing)"></i>CML % · right</span></div>`;
  };
  const bar = (title) => `<div class="fx-head"><h1>${title}</h1><span class="chip green">Saved</span><button class="btn sm">PDF</button><button class="btn sm">Share</button><button class="btn sm primary">Save version</button></div>`;
  const mount = (screens) => { document.getElementById("app").innerHTML = (screens[screen] || screens.build)(); };
  return { screen, CAT, SRC, dot, head, fig, three, picker, dual, bar, mount };
})();
