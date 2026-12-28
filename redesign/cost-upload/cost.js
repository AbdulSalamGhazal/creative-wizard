/* Shared by a.html, b.html and c.html: Store → Products as built (simplified),
   a sample cost file per state, and the mockup chrome.
   ?state=few|many|errors|empty   ?step=place|check|done|waiting   ?theme=light|dark
   Invented SKUs and numbers. Money is SAR. */
(function () {
  const I = (n, s) => (C.ICONS[n] ? C.icon(n, s) : "");
  const q = new URLSearchParams(location.search);
  const pick = (k, list) => (list.includes(q.get(k)) ? q.get(k) : list[0]);
  const state = pick("state", ["few", "many", "errors", "empty"]);
  const step = pick("step", ["place", "check", "done", "waiting"]);
  const m2 = (v) => Number(v).toFixed(2);
  const n = (v) => Number(v).toLocaleString("en-US");

  /* Store → Products is a real page with no mockup of its own: give the menu a file to mark. */
  const here = location.pathname.split("/").pop();
  const store = CW.nav.find((x) => x.key === "store");
  store.pages = store.pages.map((p) => (p[0] === "Products" ? ["Products", `../cost-upload/${here}`] : p));
  document.body.dataset.page = `../cost-upload/${here.replace(".html", "")}`;

  /* ── The brand's products today ───────────────────────────────────────── */
  const PRODUCTS = [
    { name: "Royal Oud Incense", cost: 38, units: 412, sales: 61400, skus: ["ROI-50G", "ROI-100G", "ROI-GIFT"] },
    { name: "Smart Burner", cost: 84.5, units: 268, sales: 88900, skus: ["SB-BLK", "SB-WHT", "SB-GLD"] },
    { name: "Night Musk", cost: null, units: 190, sales: 27300, skus: ["NM-30ML", "NM-50ML"] },
    { name: "Hospitality Set", cost: 121, units: 64, sales: 30100, skus: ["HS-6PC"] },
    { name: "Linen Mist", cost: null, units: 51, sales: 5200, skus: ["LM-250"] },
  ];

  /* ── The file, row by row. kind: apply · wait · same · refused ─────────── */
  const FEW = [
    { sku: "NM-30ML", cost: "22.00", kind: "apply", product: "Night Musk", was: null },
    { sku: "NM-50ML", cost: "31.50", kind: "apply", product: "Night Musk", was: null },
    { sku: "LM-250", cost: "17.25", kind: "apply", product: "Linen Mist", was: null },
    { sku: "SB-GLD", cost: "96.00", kind: "apply", product: "Smart Burner", was: 84.5 },
    { sku: "RA-TRAVEL-KIT", cost: "44.00", kind: "wait" },
    { sku: "OUD-RSV-2027", cost: "310.00", kind: "wait" },
  ];
  const BAD = [
    { sku: "NM-50ML", cost: "33.00", kind: "refused", product: "Night Musk", code: "S072", why: "NM-50ML is already on row 3 with another cost (31.50). One cost per SKU." },
    { sku: "HS-6PC", cost: "12O", kind: "refused", product: "Hospitality Set", was: 121, code: "S073", why: "“12O” is not a cost in SAR, like 84 or 84.50." },
    { sku: "", cost: "55.00", kind: "refused", code: "S078", why: "A cost with no SKU beside it." },
    { sku: "sb-blk", cost: "84.50", kind: "wait", code: "S079", why: "Looks like SB-BLK but the capitals differ, so it waits as a new SKU." },
  ];
  const FAMILIES = ["ROI", "SB", "NM", "HS", "LM", "AMB", "BKH", "MSK", "GFT", "RSV"];
  const MANY = (() => {
    const out = [];
    for (let i = 0; i < 214; i++) {
      const f = FAMILIES[i % FAMILIES.length], sku = `${f}-${String(100 + i * 7).slice(-3)}${"ABC"[i % 3]}`;
      const kind = i % 21 === 20 ? "same" : i % 5 === 3 ? "wait" : "apply";
      const cost = m2(14 + ((i * 37) % 290) + (i % 4) * 0.25);
      out.push({ sku, cost, kind, product: kind === "wait" ? undefined : PRODUCTS[i % 5].name, was: kind === "same" ? Number(cost) : i % 3 ? null : Number(cost) + 4 });
    }
    return out;
  })();
  const rowsOf = { few: FEW, errors: [...FEW, ...BAD], many: MANY, empty: FEW.map((r) => ({ sku: r.sku, cost: r.cost, kind: "wait" })) };
  const rows = rowsOf[state].map((r, i) => ({ ...r, row: i + 2 }));
  const by = (k) => rows.filter((r) => r.kind === k);
  const cnt = { rows: rows.length, apply: by("apply").length, wait: by("wait").length, same: by("same").length, refused: by("refused").length };
  const file = { few: "costs-december.xlsx", errors: "costs-december.xlsx", many: "all-skus-2027.csv", empty: "opening-costs.xlsx" }[state];
  /* After a save: in A and B a file with refused rows saves nothing, so "done" shows it once fixed. */
  const saved = { apply: cnt.apply, wait: cnt.wait };
  const waiting = by("wait").map((r, i) => ({ ...r, since: state === "many" ? `Dec ${28 - (i % 9)}` : "Today 14:20", by: "Salma" }));

  /* ── Pieces ───────────────────────────────────────────────────────────── */
  const code = (c) => `<span class="code">${c}</span>`;
  const skuT = (s) => (s ? `<span class="sku" dir="ltr">${s}</span>` : `<span class="faint">no SKU</span>`);
  const change = (r) => r.kind === "refused" ? `<span class="bad tn">${r.cost}</span>`
    : `${r.was != null && r.kind !== "same" ? `<s class="faint tn">${m2(r.was)}</s> ` : ""}<b class="tn">${r.cost}</b>`;
  const KIND = { apply: ["green", "Applies now"], wait: ["blue", "Waits"], same: ["", "Same as saved"], refused: ["red", "Refused"] };
  const kchip = (k) => `<span class="chip ${KIND[k][0]}">${KIND[k][1]}</span>`;
  /** One file row: row number · SKU (+ product or reason) · cost. */
  const fileRow = (r, o) => `<div class="fr ${r.kind}"><span class="rn tn">${r.row}</span>
    <span class="who">${skuT(r.sku)}<small>${r.kind === "refused" || r.code ? `${code(r.code)} ${r.why}` : r.kind === "wait" ? "No order carries it yet" : r.product}</small></span>
    <span class="amt">${change(r)}</span>${o && o.chip ? `<span class="st">${kchip(r.kind)}</span>` : ""}</div>`;
  const more = (list, cap) => (list.length > cap ? `<a class="morerow" href="#">Show all ${n(list.length)}</a>` : "");
  const drop = (o) => o && o.file
    ? `<div class="drop has"><span class="fic">${I("list", 18)}</span><span class="grow"><b>${file}</b><small class="tn">${n(cnt.rows)} rows · first sheet</small></span><a class="btn sm quiet" href="#">Replace</a></div>`
    : `<div class="drop ${o && o.slim ? "slim" : ""}"><span class="fic">${I("upload", 20) || I("download", 20)}</span><span class="grow"><b>Drop a file, or choose one</b><small>CSV or Excel · column 1 the SKU, column 2 the cost in SAR</small></span><a class="btn sm" href="#">Choose file</a></div>`;
  const three = () => `<div class="three3"><div class="t3 good"><b class="tn">${n(cnt.apply)}</b><span>apply now</span></div>
    <div class="t3 wait"><b class="tn">${n(cnt.wait)}</b><span>wait for their first order</span></div>
    <div class="t3 ${cnt.refused ? "bad" : ""}"><b class="tn">${n(cnt.refused)}</b><span>refused</span></div></div>`;

  /** Store → Products, as it is today: products, their SKUs, the cost cell. */
  const grid = (o) => {
    o = o || {};
    const after = !!o.after, newCost = new Map(by("apply").map((r) => [r.sku, r.cost]));
    const list = state === "empty" ? [] : PRODUCTS;
    const body = list.map((p, pi) => {
      const own = after ? p.skus.filter((s) => newCost.has(s)) : [];
      const allOwn = own.length === p.skus.length && p.cost == null;
      const costCell = p.cost != null ? `<span class="cc tn">${m2(p.cost)}</span>` : allOwn ? `<span class="cc by">By SKU</span>` : `<span class="cc warn">Add cost</span>`;
      const head = `<tr class="prod"><td class="pin"><div class="name-cell"><span class="tw">${I("down", 14)}</span><b>${p.name}</b><span class="faint tn">${p.skus.length}</span></div></td>
        <td class="n">${costCell}</td><td class="n tn">${n(p.units)}</td><td class="n tn hide-phone">${n(p.sales)}</td></tr>`;
      const open = pi < 3 || after;
      const sk = !open ? "" : p.skus.map((s) => `<tr class="sub"><td class="pin"><span class="sku" dir="ltr">${s}</span></td>
        <td class="n">${after && newCost.has(s) ? `<span class="cc tn flash">${newCost.get(s)}</span>` : `<span class="cc ghost">${p.cost != null ? "Product’s" : "—"}</span>`}</td><td class="n tn"></td><td class="n hide-phone"></td></tr>`).join("");
      return head + sk;
    }).join("");
    return `<section class="card flush c12 pgrid"><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th class="pin">Product</th><th class="n">Cost · SAR</th><th class="n">Units · 30 days</th><th class="n hide-phone">Sales before VAT</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
  };
  const noCost = (after) => (state === "empty" ? 0 : after ? 0 : 3);
  const tabs = (o) => { o = o || {}; const t = [["All", state === "empty" ? 0 : PRODUCTS.length], ["No cost", noCost(o.after)], ["Unassigned", state === "empty" ? 0 : 1], ...(o.extra || [])];
    return `<div class="tabs">${t.filter((x, i) => !i || x[1] > 0 || x[2]).map((x, i) => `<a class="tab ${(o.on ?? 0) === x[0] || (!o.on && !i) ? "on" : ""}" href="#">${x[0]}<span class="cnt">${n(x[1])}</span></a>`).join("")}</div>`; };
  const head = (o) => { o = o || {};
    return `<div class="page-head"><div><h1>Products</h1><div class="sub">Sidra <span class="ar" dir="auto">سدرة</span> · costs are per unit, in SAR</div></div><div class="actions">${o.actions || ""}</div></div>`; };
  const views = (on, extra) => `<span class="seg">${["Products", "Ad costs", ...(extra || [])].map((v) => `<button class="${v === on ? "on" : ""}">${v}</button>`).join("")}</span>`;
  const toast = (text, undo) => `<div class="toastwrap"><span class="toast"><span class="ic">${I("check", 14)}</span>${text}${undo ? `<button>Undo</button>` : ""}</span></div>`;

  /** The switcher every mockup carries at the top (mockup chrome, not part of the design). */
  const chrome = (letter, name) => { if (q.get("frame")) return "";
    const th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (label, s, p, t, on) => `<a class="${on ? "on" : ""}" href="../cost-upload/${here}?state=${s}&step=${p}&theme=${t}">${label}</a>`;
    return `<div class="mockbar"><b>${letter} · ${name}</b>
      <span class="seg sm">${[["1 Where it lives", "place"], ["2 The check", "check"], ["3 After saving", "done"], ["4 Waiting costs", "waiting"]].map(([l, p]) => link(l, state, p, th, step === p)).join("")}</span>
      <span class="seg sm">${[["A few rows", "few"], ["Many rows", "many"], ["Errors", "errors"], ["New brand, nothing yet", "empty"]].map(([l, s]) => link(l, s, step, th, state === s)).join("")}</span>
      <span class="seg sm">${link("Light", state, step, "light", th === "light")}${link("Dark", state, step, "dark", th === "dark")}</span><a class="go" href="../cost-upload/index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.K = { I, q, state, step, rows, by, cnt, file, saved, waiting, PRODUCTS, m2, n, code, skuT, change, kchip, fileRow, more, drop, three, grid, tabs, head, views, toast, chrome, noCost };
})();
