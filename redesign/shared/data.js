/* Shared sample content for every mockup. Invented brand, people and numbers:
   no customer data. All three approaches read this file, so a screen shows
   the same facts in A, B and C and only the design differs. */
(function () {
  // Deterministic pseudo-random, so charts look the same on every load.
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  /** n daily values around `base`, drifting by `trend` per day, noise 0..1. */
  function series(seed, n, base, trend, noise) {
    const r = rng(seed);
    const out = [];
    for (let i = 0; i < n; i++) {
      const weekend = (i % 7 === 4 || i % 7 === 5) ? 1.18 : 1;
      out.push(Math.max(0, (base + trend * i) * weekend * (1 + (r() - 0.5) * 2 * (noise ?? 0.2))));
    }
    return out;
  }
  function days(n, endIso) {
    const end = new Date(endIso + "T00:00:00Z");
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(end.getTime() - i * 86400000);
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  }
  const usd = (v, d) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: d ?? 0 }).format(v);
  const sar = (v, d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d ?? 0 }).format(v) + " SAR";
  const num = (v, d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d ?? 0 }).format(v);
  const pct = (v, d) => (v * 100).toFixed(d ?? 1) + "%";
  const x = (v) => v.toFixed(2) + "×";

  const brands = [
    { slug: "sidra", name: "Sidra", ar: "سدرة", color: "#0f766e", rate: 3.75, delivery: 0.8, salla: "Connected · last order 4 min ago", adsThrough: "Dec 24" },
    { slug: "mishkah", name: "Mishkah", ar: "مشكاة", color: "#b45309", rate: 3.75, delivery: 0.8, salla: "Connected · last order 22 min ago", adsThrough: "Dec 23" },
    { slug: "brisk", name: "Brisk", ar: "بريسك", color: "#4338ca", rate: 3.75, delivery: 0.92, salla: "Not connected", adsThrough: "Dec 20" },
  ];

  const platforms = [
    { key: "instagram", label: "Instagram", short: "IG", color: "#c13584" },
    { key: "facebook", label: "Facebook", short: "FB", color: "#4f8efb" },
    { key: "tiktok", label: "TikTok", short: "TT", color: "#111111" },
    { key: "snapchat", label: "Snapchat", short: "SC", color: "#f5c400" },
    { key: "google", label: "Google", short: "GG", color: "#ea4335" },
  ];

  const products = [
    { id: "p1", name: "Royal Oud Incense", ar: "بخور العود الملكي", sku: "OUD-ROYAL-50", cost: 38, price: 149, units30: 1420, sales30: 198400, creatives: 41 },
    { id: "p2", name: "Smart Burner", ar: "مبخرة ذكية", sku: "BRN-SMART-01", cost: 82, price: 299, units30: 910, sales30: 251300, creatives: 37 },
    { id: "p3", name: "Night Musk", ar: "عطر مسك الليل", sku: "MSK-NIGHT-100", cost: 54, price: 219, units30: 640, sales30: 131900, creatives: 22 },
    { id: "p4", name: "Hospitality Set", ar: "طقم الضيافة", sku: "SET-HOSP-03", cost: 135, price: 449, units30: 388, sales30: 157800, creatives: 14 },
    { id: "p5", name: "Linen Mist", ar: "معطر المفارش", sku: "MST-LINEN-250", cost: 17, price: 69, units30: 1105, sales30: 71200, creatives: 9 },
  ];

  const angles = ["Gift", "Hospitality", "Long-lasting", "Price", "Unboxing", "Ramadan", "Before / after", "Founder story"];
  const stages = ["Awareness", "Activation", "Retargeting"];
  const statuses = ["new", "active", "paused", "terminated"];
  const rates = ["Good", "Decent", "Bad", "Not rated"];

  // name, product, type, status, rate, priority(1-3), stage, launch, angles, and per-platform [spend, roas, ctr, cpa]
  const C = (name, product, type, status, rate, priority, stage, launch, ang, ig, fb, tt, sc) => {
    const plats = { instagram: ig, facebook: fb, tiktok: tt, snapchat: sc };
    let spend = 0, rev = 0, conv = 0;
    for (const k in plats) {
      const p = plats[k];
      if (!p) continue;
      spend += p[0]; rev += p[0] * p[1]; conv += p[0] / p[3];
    }
    return { name, product, type, status, rate, priority, stage, launch, angles: ang, plats, spend, revenue: rev, conversions: Math.round(conv), roas: spend ? rev / spend : null, cpa: conv ? spend / conv : null };
  };
  const creatives = [
    C("OUD_UGC_unboxing_v3", "Royal Oud Incense", "video", "active", "Good", 3, "Activation", "2026-11-18", ["Unboxing", "Gift"], [4120, 4.6, 0.021, 9.8], [2310, 3.9, 0.017, 11.4], [6890, 5.2, 0.026, 8.1], [1240, 2.8, 0.012, 14.9]),
    C("BURNER_demo_15s", "Smart Burner", "video", "active", "Good", 3, "Awareness", "2026-11-02", ["Before / after"], [3550, 4.1, 0.019, 17.2], [1980, 3.4, 0.015, 20.5], [5210, 4.4, 0.024, 16.0], [960, 2.2, 0.011, 28.3]),
    C("MUSK_night_routine", "Night Musk", "video", "active", "Decent", 2, "Activation", "2026-12-01", ["Long-lasting"], [2140, 3.1, 0.018, 15.7], [1120, 2.6, 0.013, 18.9], [3320, 3.3, 0.022, 14.8], null),
    C("SET_host_like_a_pro", "Hospitality Set", "slides", "active", "Decent", 2, "Awareness", "2026-11-25", ["Hospitality", "Gift"], [1890, 2.9, 0.014, 34.0], [1410, 2.4, 0.012, 39.5], null, [720, 1.9, 0.009, 47.2]),
    C("OUD_price_drop_static", "Royal Oud Incense", "image", "paused", "Bad", 1, "Retargeting", "2026-10-14", ["Price"], [980, 1.4, 0.009, 24.6], [1260, 1.7, 0.010, 21.9], null, null),
    C("MIST_bedtime_asmr", "Linen Mist", "video", "new", "Not rated", 2, "Awareness", "2026-12-21", ["Long-lasting"], [210, 2.2, 0.020, 8.9], null, [340, 2.7, 0.027, 7.4], null),
    C("BURNER_founder_story", "Smart Burner", "video", "active", "Good", 3, "Awareness", "2026-10-29", ["Founder story"], [2870, 4.9, 0.023, 14.1], [1530, 4.0, 0.018, 16.8], [4060, 5.6, 0.028, 12.3], [640, 3.0, 0.013, 21.7]),
    C("OUD_ramadan_gift_box", "Royal Oud Incense", "slides", "terminated", "Decent", 1, "Activation", "2026-03-02", ["Ramadan", "Gift"], [310, 2.4, 0.012, 13.2], null, null, null),
    C("MUSK_3_reasons", "Night Musk", "image", "active", "Bad", 1, "Retargeting", "2026-11-09", ["Long-lasting", "Price"], [1340, 1.6, 0.010, 27.9], [890, 1.3, 0.008, 33.4], [1010, 1.9, 0.014, 25.0], null),
    C("SET_eid_table @eid", "Hospitality Set", "video", "paused", "Decent", 2, "Activation", "2026-09-20", ["Hospitality"], [760, 2.7, 0.015, 36.1], [540, 2.2, 0.011, 41.8], [1180, 3.0, 0.019, 31.2], null),
    C("BURNER_vs_charcoal", "Smart Burner", "video", "active", "Decent", 2, "Activation", "2026-12-06", ["Before / after", "Price"], [1620, 3.2, 0.020, 18.4], null, [2950, 3.6, 0.025, 17.1], [480, 2.1, 0.010, 30.0]),
    C("MIST_hotel_feeling", "Linen Mist", "image", "new", "Not rated", 1, "Awareness", "2026-12-23", ["Hospitality"], [90, 1.8, 0.016, 10.2], null, null, null),
  ];

  const campaigns = [
    { name: "TT | Sales | Burner | Dec", network: "TikTok", status: "active", objective: "Sales", product: "Smart Burner", budget: "Daily $450 · campaign", used: 0.97, spend: 12220, roas: 4.5, cpa: 15.2, conv: 804, adsets: [
      { name: "Broad 25–44 KSA", objective: "Sales", status: "active", creatives: 5, spend: 7410, roas: 4.9, cpa: 14.0, used: 0.98 },
      { name: "Lookalike buyers 2%", objective: "Sales", status: "active", creatives: 3, spend: 3650, roas: 4.1, cpa: 16.6, used: 0.96 },
      { name: "Retarget ATC 14d", objective: "Sales", status: "paused", creatives: 2, spend: 1160, roas: 3.2, cpa: 19.8, used: 0.71 },
    ] },
    { name: "META | Sales | Oud | Always-on", network: "Meta", status: "active", objective: "Sales", product: "Royal Oud Incense", budget: "Daily · ad set", used: 0.88, spend: 9730, roas: 4.1, cpa: 10.6, conv: 918, adsets: [
      { name: "IG Reels · women 25–40", objective: "Sales", status: "active", creatives: 6, spend: 5410, roas: 4.5, cpa: 9.9, used: 0.93 },
      { name: "FB Feed · gift buyers", objective: "Sales", status: "active", creatives: 4, spend: 4320, roas: 3.6, cpa: 11.7, used: 0.82 },
    ] },
    { name: "SNAP | Awareness | Set | Q4", network: "Snapchat", status: "active", objective: "Awareness", product: "Hospitality Set", budget: "Lifetime $6,000 · ends Dec 31", used: 0.64, spend: 3840, roas: 2.2, cpa: 31.5, conv: 122, adsets: [
      { name: "Riyadh + Jeddah 30+", objective: "Awareness", status: "active", creatives: 3, spend: 3840, roas: 2.2, cpa: 31.5, used: 0.64 },
    ] },
    { name: "META | Retarget | All | Dec", network: "Meta", status: "active", objective: "Sales", product: "All products", budget: null, used: null, spend: 2890, roas: 5.8, cpa: 7.9, conv: 366, adsets: [
      { name: "IG + FB · viewers 7d", objective: "Sales", status: "active", creatives: 7, spend: 2890, roas: 5.8, cpa: 7.9, used: null },
    ] },
    { name: "GG | Search | Brand", network: "Google", status: "active", objective: "Sales", product: "All products", budget: "Daily $60 · campaign", used: 0.91, spend: 1640, roas: 7.4, cpa: 5.1, conv: 322, adsets: [
      { name: "Brand terms AR", objective: "Sales", status: "active", creatives: 0, spend: 1640, roas: 7.4, cpa: 5.1, used: 0.91 },
    ] },
    { name: "TT | Sales | Musk | Test", network: "TikTok", status: "new", objective: "Sales", product: "Night Musk", budget: "Daily $120 · campaign", used: null, spend: 0, roas: null, cpa: null, conv: 0, adsets: [
      { name: "Broad women 20–35", objective: "Sales", status: "new", creatives: 0, spend: 0, roas: null, cpa: null, used: null },
    ] },
  ];

  const orders = [
    { no: "#48213", at: "2026-12-24 21:42", total: 448, items: "بخور العود الملكي × 2 · معطر المفارش × 1", status: "In progress", pay: "Mada", cod: false, city: "الرياض", coupon: "WELCOME10", utm: "tiktok", channel: "Website", customer: "Customer A" },
    { no: "#48212", at: "2026-12-24 21:30", total: 299, items: "مبخرة ذكية × 1", status: "Awaiting payment", pay: "COD", cod: true, city: "جدة", coupon: "—", utm: "instagram", channel: "App", customer: "Customer B" },
    { no: "#48211", at: "2026-12-24 21:11", total: 667, items: "طقم الضيافة × 1 · عطر مسك الليل × 1", status: "On the way", pay: "Apple Pay", cod: false, city: "الدمام", coupon: "—", utm: "—", channel: "App", customer: "Customer C" },
    { no: "#48210", at: "2026-12-24 20:58", total: 149, items: "بخور العود الملكي × 1", status: "Delivered", pay: "Mada", cod: false, city: "الرياض", coupon: "OUD15", utm: "snapchat", channel: "Website", customer: "Customer D" },
    { no: "#48209", at: "2026-12-24 20:40", total: 518, items: "مبخرة ذكية × 1 · عطر مسك الليل × 1", status: "Cancelled", pay: "COD", cod: true, city: "مكة المكرمة", coupon: "—", utm: "facebook", channel: "Website", customer: "Customer E" },
    { no: "#48208", at: "2026-12-24 20:22", total: 138, items: "معطر المفارش × 2", status: "Delivered", pay: "Tabby", cod: false, city: "الخبر", coupon: "—", utm: "klaviyo", channel: "Website", customer: "Customer F" },
    { no: "#48207", at: "2026-12-24 19:57", total: 898, items: "طقم الضيافة × 2", status: "In progress", pay: "Visa", cod: false, city: "الرياض", coupon: "HOST20", utm: "tiktok", channel: "Website", customer: "Customer G" },
    { no: "#48206", at: "2026-12-24 19:31", total: 219, items: "عطر مسك الليل × 1", status: "Refunded", pay: "Mada", cod: false, city: "المدينة المنورة", coupon: "—", utm: "—", channel: "App", customer: "Customer H" },
    { no: "#48205", at: "2026-12-24 19:02", total: 368, items: "مبخرة ذكية × 1 · معطر المفارش × 1", status: "On the way", pay: "COD", cod: true, city: "أبها", coupon: "—", utm: "instagram", channel: "Website", customer: "Customer I" },
    { no: "#48204", at: "2026-12-24 18:44", total: 298, items: "بخور العود الملكي × 2", status: "Delivered", pay: "Apple Pay", cod: false, city: "جدة", coupon: "OUD15", utm: "google", channel: "Website", customer: "Customer J" },
  ];
  const orderStages = [["All", 2291], ["Awaiting payment", 64], ["In progress", 212], ["On the way", 318], ["Delivered", 1381], ["Cancelled", 247], ["Refunded", 69], ["No status", 0]];

  const team = [
    { name: "Salma Idris", email: "salma@example.com", role: "Admin", brands: "All brands", last: "Today 09:12", status: "active" },
    { name: "Omar Haddad", email: "omar@example.com", role: "Editor", brands: "Sidra, Mishkah", last: "Today 08:40", status: "active", title: "Media buyer" },
    { name: "Lina Farouk", email: "lina@example.com", role: "Custom", brands: "Sidra", last: "Yesterday", status: "active", title: "Content creator" },
    { name: "Yousef Nasser", email: "yousef@example.com", role: "Viewer", brands: "All brands", last: "Dec 19", status: "active" },
    { name: "Dana Khalil", email: "dana@example.com", role: "Editor", brands: "Brisk", last: "Nov 30", status: "deactivated" },
  ];

  const permissionGroups = [
    { label: "Advertisements", open: ["Overview", "Library", "Ads", "Campaigns and ad sets", "Canvas", "Funnel", "Landing pages", "Compare", "Breakdown", "Fatigue"], perms: ["Add creatives", "Edit creatives", "Delete creatives and their records", "Add campaigns and ad sets", "Edit campaigns and ad sets", "Delete campaigns and ad sets, and their records", "Upload ads", "Replace existing rows when uploading", "Undo an upload within 24 hours", "Delete ad records in bulk", "Exclude records from totals", "Manage products", "Manage landing pages", "Manage angles", "Edit rate rules", "Edit column names"] },
    { label: "Budget", open: ["Daily", "Plan", "Extra costs"], perms: ["Edit plans and extra costs"] },
    { label: "Store", open: ["Orders", "Insights", "Attribution", "Products"], perms: ["Upload orders", "Delete orders in bulk", "Edit products, costs, sources and order fields"] },
    { label: "Pricing", open: ["Results", "Lab", "Plan"], perms: ["Work in the Lab and Plan, save scenarios", "Make live (change the live setup)"] },
    { label: "Admin", open: [], perms: ["Manage brands and the active window", "Manage the team and its access", "View the audit log", "Choose who is notified about what"] },
  ];

  const audit = [
    { day: "Today · Dec 25", rows: [
      { t: "09:14", who: "Salma Idris", what: "Saved the budget plan", on: "December 2026", line: "TikTok 34% → 38% · reserve 10% → 6%", cat: "Budget" },
      { t: "08:52", who: "Omar Haddad", what: "Uploaded ads", on: "24 uploads", line: "TikTok, Instagram, Facebook, Snapchat · 3,912 rows", cat: "Uploads", folded: 24 },
      { t: "08:31", who: "Lina Farouk", what: "Edited a creative", on: "MUSK_night_routine", line: "Stage Awareness → Activation · added angle Long-lasting", cat: "Creatives" },
    ] },
    { day: "Yesterday · Dec 24", rows: [
      { t: "18:05", who: "Salma Idris", what: "Made a setup live", on: "12 Dec – 12 Jan", line: "Smart Burner 279 → 299 SAR · target B 40%", cat: "Pricing" },
      { t: "16:47", who: "Omar Haddad", what: "Added an exclusion rule", on: "Objective: Awareness", line: "Hides 214 records · $3,840", cat: "Exclusions" },
      { t: "11:20", who: "Omar Haddad", what: "Undid an upload", on: "snap_dec23.csv", line: "118 rows removed", cat: "Uploads" },
      { t: "10:02", who: "—", what: "Failed sign-in", on: "dana@example.com", line: "Deactivated member", cat: "Sign-ins" },
    ] },
  ];

  const notifications = [
    { who: "Omar Haddad", text: "mentioned you on OUD_UGC_unboxing_v3", quote: "@Salma TikTok ROAS is holding at 5.2, can we add $100/day?", at: "12 min", unread: true },
    { who: "System", text: "Snapchat has no ads uploaded for two days", at: "1 h", unread: true, alert: true },
    { who: "Lina Farouk", text: "replied to your comment on BURNER_demo_15s", quote: "New cut is in the Library.", at: "3 h", unread: false },
    { who: "System", text: "December spend is 12% above the plan", at: "Yesterday", unread: false, alert: true },
  ];

  const comments = [
    { who: "Omar Haddad", at: "Dec 24, 16:10", text: "TikTok ROAS is holding at 5.2 after ten days. @Salma can we add $100/day?", reactions: "👍 2" },
    { who: "Salma Idris", at: "Dec 24, 16:32", text: "Yes. Move it from the reserve, not from Instagram.", reply: true },
    { who: "Lina Farouk", at: "Dec 23, 11:05", text: "Shooting a second unboxing with the gift sleeve this week." },
  ];
  const activity = [
    { at: "Dec 24", text: "Omar Haddad changed priority ★★ → ★★★" },
    { at: "Dec 19", text: "Went live on Snapchat" },
    { at: "Nov 21", text: "Lina Farouk added angle Gift" },
    { at: "Nov 18", text: "Went live on TikTok, Instagram and Facebook" },
    { at: "Nov 17", text: "Lina Farouk created the creative" },
  ];

  // Budget, December 2026 (USD plan, SAR revenue).
  const budget = {
    month: "December 2026", day: 24, daysInMonth: 31, total: 42000, revenueTarget: 620000, targetRoas: 4.15, reserve: { pct: 0.06, amount: 2520, used: 740 },
    standing: "Day 24 of 31 · ad data through Dec 24 · store through Dec 24",
    cards: [
      { label: "Spend", actual: 31480, expected: 29950, plan: 39480, projected: 41300, unit: "usd" },
      { label: "Revenue", actual: 471200, expected: 482000, plan: 620000, projected: 606000, unit: "sar" },
      { label: "ROAS", actual: 3.99, expected: 4.29, plan: 4.19, projected: 3.91, unit: "x" },
    ],
    platforms: [
      { key: "tiktok", pct: 0.38, plan: 15960, actual: 13310, expected: 12110, perDay: 379, roas: 4.6, cpa: 14.9, purchases: 893, stages: [["Awareness", 0.3], ["Activation", 0.55], ["Retargeting", 0.15]] },
      { key: "instagram", pct: 0.26, plan: 10920, actual: 8020, expected: 8290, perDay: 414, roas: 4.0, cpa: 13.1, purchases: 612, stages: [["Awareness", 0.25], ["Activation", 0.5], ["Retargeting", 0.25]] },
      { key: "facebook", pct: 0.16, plan: 6720, actual: 5630, expected: 5100, perDay: 156, roas: 3.3, cpa: 16.2, purchases: 348, stages: [["Awareness", 0.2], ["Activation", 0.5], ["Retargeting", 0.3]] },
      { key: "snapchat", pct: 0.10, plan: 4200, actual: 2480, expected: 3190, perDay: 246, roas: 2.3, cpa: 27.4, purchases: 91, stages: [["Awareness", 0.6], ["Activation", 0.4], ["Retargeting", 0]] },
      { key: "google", pct: 0.04, plan: 1680, actual: 1300, expected: 1260, perDay: 54, roas: 7.2, cpa: 5.3, purchases: 245, stages: [["Activation", 1]] },
    ],
    attention: [
      { text: "Reserve: this pace draws $1,820 of $2,520", sub: "TikTok and Facebook are over their plan", to: "Plan" },
      { text: "Snapchat −$710 (−22%)", sub: "needs $246/day · running $103/day", to: "Snapchat days", tone: "behind" },
      { text: "TikTok +$1,200 (+10%)", sub: "needs $379/day · running $555/day", to: "TikTok days", tone: "ahead" },
      { text: "Snapchat uploads are 2 days behind", sub: "last reported Dec 22", to: "Upload" },
    ],
    // per-day gap vs plan in %, null = not reported, "plan" = still to come
    calendar: [4, -6, 9, 12, -3, 2, -11, 6, 18, 22, -4, -8, 3, 7, 1, -2, 14, 9, -5, -13, 6, 11, 8, null, "plan", "plan", "plan", "plan", "plan", "plan", "plan"],
    extraCosts: [
      { name: "Influencer deal · Reem A.", amount: 1800, days: "Dec 10 – Dec 16", platform: "TikTok" },
      { name: "Klaviyo", amount: 240, days: "Dec 1", platform: "—" },
    ],
    history: [
      { at: "Dec 25 09:14", who: "Salma Idris", note: "Moved $1,680 from reserve to TikTok", total: 42000 },
      { at: "Dec 12 10:02", who: "Salma Idris", note: "Committed from Pricing · 12 Dec – 12 Jan", total: 42000 },
      { at: "Dec 1 08:30", who: "Omar Haddad", note: "First plan (copied from November)", total: 38000, first: true },
    ],
  };

  // Pricing (SAR). CML = Clean Money Left.
  const pricing = {
    setup: { name: "12 Dec – 12 Jan", live: true, scenarios: ["Ramadan at 149", "Burner bundle test"] },
    targets: { A: 0.35, B: 0.40 },
    trials: [ { price: 279, left: 121, maxCpo: 11.9, roasA: 3.9, roasB: 4.6 }, { price: 299, left: 138, maxCpo: 14.0, roasA: 3.5, roasB: 4.1, used: true }, { price: 329, left: 163, maxCpo: 17.6, roasA: 3.1, roasB: 3.6 } ],
    offers: [
      { product: "Smart Burner", offer: "Full price", pays: 299, net: 260, cogs: 0.315, ads: 0.28, cml: 0.405, cmlSar: 105, cpo: 19.4, roas: 4.1, status: "B" },
      { product: "Smart Burner", offer: "Buy 2, 10% off", pays: 538, net: 468, cogs: 0.35, ads: 0.25, cml: 0.40, cmlSar: 187, cpo: 31.2, roas: 4.6, status: "B" },
      { product: "Royal Oud Incense", offer: "Full price", pays: 149, net: 130, cogs: 0.29, ads: 0.33, cml: 0.38, cmlSar: 49, cpo: 11.4, roas: 3.5, status: "A" },
      { product: "Royal Oud Incense", offer: "3 for 399", pays: 399, net: 347, cogs: 0.33, ads: 0.26, cml: 0.41, cmlSar: 142, cpo: 24.1, roas: 4.4, status: "B" },
      { product: "Night Musk", offer: "Full price", pays: 219, net: 190, cogs: 0.28, ads: 0.39, cml: 0.33, cmlSar: 63, cpo: 19.8, roas: 2.9, status: "miss" },
      { product: "Hospitality Set", offer: "Gift wrap bundle", pays: 449, net: 390, cogs: 0.35, ads: 0.24, cml: 0.41, cmlSar: 160, cpo: 25.0, roas: 4.8, status: "B" },
      { product: "Linen Mist", offer: "Buy 2 get 1", pays: 138, net: 120, cogs: 0.43, ads: 0.22, cml: 0.35, cmlSar: 42, cpo: 7.0, roas: 5.2, status: "A" },
    ],
    plan: { dates: "12 Dec – 12 Jan", ordersPerDay: 78, revenueTarget: 620000, spendTarget: 39480, cml: 0.402, shares: [["Smart Burner", 0.34], ["Royal Oud Incense", 0.31], ["Night Musk", 0.14], ["Hospitality Set", 0.09], ["Linen Mist", 0.09], ["Other products", 0.03]] },
    results: { range: "Last 30 days", cml: 0.363, cmlPlan: 0.402, net: 518000, netPlan: 565000, cogs: 0.354, ads: 0.276, extra: 0.007, cmlSar: 188000, orders: 2291,
      byProduct: [
        { name: "Smart Burner", orders: 741, net: 178200, cogs: 0.33, ads: 0.31, cml: 0.36, planCml: 0.40, gap: -25100 },
        { name: "Royal Oud Incense", orders: 802, net: 151900, cogs: 0.31, ads: 0.27, cml: 0.42, planCml: 0.39, gap: 4600 },
        { name: "Night Musk", orders: 312, net: 78400, cogs: 0.29, ads: 0.41, cml: 0.30, planCml: 0.35, gap: -19800 },
        { name: "Hospitality Set", orders: 188, net: 71800, cogs: 0.36, ads: 0.22, cml: 0.42, planCml: 0.41, gap: 900 },
        { name: "Linen Mist", orders: 248, net: 37700, cogs: 0.44, ads: 0.2, cml: 0.36, planCml: 0.35, gap: 300 },
      ],
      walk: [["Plan CML", 227000], ["Fewer orders", -51000], ["Product mix", -9000], ["Delivery", -6000], ["Prices", 4000], ["Unit costs", -3000], ["Ads", -16000], ["Extra costs", -4000], ["Not in the plan", 46000], ["Real CML", 188000]] },
  };

  const store = {
    kpis: [["Orders", "2,291", "+6%"], ["Revenue", "739k SAR", "+9%"], ["Revenue kept", "636k SAR", "+7%"], ["Average order", "323 SAR", "+3%"], ["Gross profit", "402k SAR", "+8%"], ["Delivery rate", "85%", "−1 pt"], ["Returning", "24%", "+2 pt"]],
    cod: { cod: { share: 0.26, aov: 301, lost: 0.45 }, prepaid: { share: 0.74, aov: 331, lost: 0.03 } },
    cities: [["الرياض", 0.34, 338, 0.11], ["جدة", 0.22, 319, 0.14], ["الدمام", 0.09, 310, 0.13], ["مكة المكرمة", 0.08, 296, 0.21], ["المدينة المنورة", 0.05, 301, 0.17]],
    honesty: [["TikTok", 829, 522, 63], ["Facebook", 371, 200, 54], ["Instagram", 325, 169, 52], ["Snapchat", 148, 65, 44], ["Google", 203, 246, 121]],
  };

  const overview = {
    kpis: [
      { key: "spend", label: "Spend", value: 31480, fmt: "usd", delta: 0.08, by: [8020, 5630, 13310, 2480] },
      { key: "conversions", label: "Conversions", value: 2189, fmt: "num", delta: 0.11, by: [612, 348, 893, 91] },
      { key: "revenue", label: "Revenue", value: 131900, fmt: "usd", delta: 0.05, by: [32080, 18580, 61230, 5700] },
      { key: "cpa", label: "CPA", value: 14.38, fmt: "usd2", delta: -0.03, good: true, by: [13.1, 16.2, 14.9, 27.4] },
      { key: "roas", label: "ROAS", value: 4.19, fmt: "x", delta: -0.03, by: [4.0, 3.3, 4.6, 2.3] },
    ],
    rates: [["CPM", "$6.42", "+4%", false], ["CTR", "1.92%", "+0.2 pt", true], ["VOC", "71%", "−2 pt", false], ["CvR", "3.4%", "+0.3 pt", true]],
    changed: [
      { label: "Big drop", item: "MUSK_3_reasons", kind: "Creative", spend: 3240, roas: "1.6× (−52%)", cause: "ROAS", share: "10%" },
      { label: "Watch", item: "SNAP | Awareness | Set | Q4", kind: "Campaign", spend: 3840, roas: "2.2× (−27%)", cause: "ROAS", share: "12%" },
      { label: "Watch", item: "FB Feed · gift buyers", kind: "Ad set", spend: 4320, roas: "3.6× (−9%)", cause: "CTR −31%", share: "14%" },
      { label: "Gone", item: "OUD_ramadan_gift_box", kind: "Creative", spend: 0, roas: "—", cause: "spent $310 before", share: "—" },
      { label: "New", item: "MIST_bedtime_asmr", kind: "Creative", spend: 550, roas: "2.5×", cause: "—", share: "2%" },
      { label: "Stable", item: "TT | Sales | Burner | Dec", kind: "Campaign", spend: 12220, roas: "4.5× (+2%)", cause: "—", share: "39%" },
    ],
    funnel: [["Impressions", 4903000], ["Clicks", 94100], ["Landing page views", 66800], ["Add to cart", 9240], ["Add payment", 4010], ["Conversions", 2189]],
    home: { attention: [
      { text: "Snapchat has no ads uploaded for two days", to: "Upload ads" },
      { text: "Night Musk: CML 30% is below target A (35%)", to: "Pricing · Results" },
      { text: "3 creatives are getting tired", sub: "worst: MUSK_3_reasons −52% ROAS", to: "Fatigue" },
      { text: "Snapchat is 22% behind its planned spend", to: "Budget · Daily" },
    ] },
  };

  window.CW = {
    rng, series, days, fmt: { usd, sar, num, pct, x },
    today: "2026-12-25", range: { label: "Last 30 days", from: "2026-11-25", to: "2026-12-24" },
    user: { name: "Salma Idris", email: "salma@example.com", role: "Admin" },
    brand: brands[0], brands, platforms, products, angles, stages, statuses, rates,
    creatives, campaigns, orders, orderStages, team, permissionGroups, audit, notifications, comments, activity,
    budget, pricing, store, overview,
    quickRanges: ["Today", "Yesterday", "Last 3 days", "Last 5 days", "Last 7 days", "Last 14 days", "Last 30 days", "This month", "Last month", "This quarter", "Past quarter", "Lifetime"],
    nav: [
      { key: "home", label: "Home", pages: [["Home", "01-home.html"]] },
      { key: "ads", label: "Advertisements", pages: [["Overview", "02-overview.html"], ["Library", "03-library.html"], ["Ads", "04-ads.html"], ["Campaigns", "06-campaigns.html"], ["Canvas", "07-canvas.html"], ["Funnel", "08-funnel.html"], ["Landing pages", null], ["Analyzers · Compare", "10-compare.html"], ["Analyzers · Breakdown", "09-breakdown.html"], ["Analyzers · Fatigue", null], ["Ads settings", "12-ads-settings.html"]] },
      { key: "budget", label: "Budget", pages: [["Daily", "13-budget-daily.html"], ["Plan", "14-budget-plan.html"], ["Extra costs", null]] },
      { key: "store", label: "Store", pages: [["Orders", "15-store-orders.html"], ["Insights", "16-store-insights.html"], ["Attribution", null], ["Products", null]] },
      { key: "pricing", label: "Pricing", pages: [["Results", "19-pricing-results.html"], ["Lab", "17-pricing-lab.html"], ["Plan", "18-pricing-plan.html"]] },
      { key: "admin", label: "Admin", pages: [["Brands", null], ["Team", "20-team.html"], ["Audit log", "21-audit.html"]] },
    ],
  };
})();
