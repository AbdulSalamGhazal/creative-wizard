/* Shared by a.html, b.html and c.html: the creative page's details card as it
   is built today (simplified), one sample edit, the leave dialog and the
   mockup chrome.
   ?step=clean|edited|leave|failed|saved   ?theme=light|dark
   Invented creative and numbers. */
(function () {
  const I = (n, s) => (C.ICONS && C.ICONS[n] ? C.icon(n, s) : C.icon(n, s) || "");
  const q = new URLSearchParams(location.search);
  const STEPS = [["1 Nothing edited", "clean"], ["2 Edited", "edited"], ["3 Leaving", "leave"], ["4 Save failed", "failed"], ["5 Saved", "saved"]];
  const step = STEPS.some((s) => s[1] === q.get("step")) ? q.get("step") : "edited";
  const here = location.pathname.split("/").pop();
  const c0 = CW.creatives[0];

  const SAVED = { name: "OUD_UGC_unboxing_v3", product: c0.product, type: 0, launch: "2026-11-18", priority: 3, stage: "Activation", angles: ["Unboxing", "Gift"],
    link: "drive.example.com/sidra/oud-ugc-v3", notes: "Shot by Reem at home, natural light. Gift sleeve shows at second 4." };
  const EDIT = { ...SAVED, name: step === "failed" ? "BURNER_demo_15s" : "OUD_UGC_unboxing_v4", priority: 2, angles: ["Unboxing", "Gift", "Ramadan"] };
  const dirty = step === "edited" || step === "leave" || step === "failed";
  const failed = step === "failed";
  const cur = step === "clean" ? SAVED : EDIT;
  const changed = ["Name", "Priority", "Angles"];
  const isChg = (k) => dirty && changed.includes(k);
  const lab = (k, mark) => `${k}${mark && isChg(k) ? `<i class="chg" title="Not saved yet"></i>` : ""}`;
  const fld = (k, inner, mark, cls) => `<div class="field ${cls || ""}"><label>${lab(k, mark)}</label>${inner}</div>`;

  /** The editable fields. o.mark: a dot on each changed label. o.stacked: one column (C's panel). */
  const fields = (o) => { o = o || {};
    const name = `<div class="field"><label>${lab("Name", o.mark)}<span class="right">${o.aside || ""}</span></label>
      <div class="namein ${failed ? "err" : dirty ? "focus" : ""}">${cur.name}</div>${failed ? `<span class="ferr">Already in use</span>` : ""}</div>`;
    const product = fld("Product", `<div class="select">${cur.product}</div>`, o.mark);
    const type = fld("Type", C.seg(["Video", "Image", "Slides"], cur.type), o.mark);
    const launch = fld("Launch date", `<div class="input">${I("calendar", 15)}<span class="tn">${cur.launch}</span></div>`, o.mark);
    const prio = fld("Priority", `<div class="row g8" style="min-height:40px">${C.stars(cur.priority)}${o.mark && isChg("Priority") ? `<span class="was">was 3</span>` : ""}</div>`, o.mark);
    const stage = fld("Stage", `<div class="row g6 wrap">${CW.stages.map((s) => `<span class="pill ${s === cur.stage ? "on" : ""}" style="height:32px;font-size:13px">${s}</span>`).join("")}</div>`, o.mark);
    const angles = fld("Angles", `<div class="input tagbox">${cur.angles.map((a) => `<span class="pill tag">${a} <span class="x">${I("x", 10)}</span></span>`).join("")}<span class="ph">Add an angle</span></div>`, o.mark);
    const notes = fld("Notes", `<div class="textarea">${cur.notes}</div>`, o.mark);
    const link = fld("Source link", `<div class="input">${I("link", 15)}<span class="trunc muted">${cur.link}</span></div>`, o.mark);
    if (o.stacked) return `<div class="stackf"><div class="thumbrow">${C.thumb(c0, "lg")}<button class="btn sm">${I("camera", 14)} Replace picture</button></div>${name}${product}<div class="f2">${type}${prio}</div>${launch}${stage}${angles}${link}${notes}</div>`;
    return `<div class="det"><div class="media">${C.thumb(c0, "xl")}<span class="faint" style="font-size:11.5px">Click or drag to replace</span>${link}</div>
      <div class="body">${name}<div class="f4">${product}${type}${launch}${prio}</div><div class="f2">${stage}${angles}</div>${notes}</div></div>`; };

  const P4 = CW.platforms.slice(0, 4);
  const platforms = () => `<div class="divider"></div><div class="card-head" style="margin-bottom:10px"><h3>Status on each platform</h3></div>
    <div class="prows">${P4.map((p, i) => `<div class="prow">${C.plat(p.key)}${C.status(i === 3 ? "paused" : "active")}<span></span><button class="btn sm quiet">Terminate</button></div>`).join("")}</div>`;
  const F = CW.fmt;
  const results = () => `<section class="card"><div class="card-head"><h3>Results</h3><div class="tools">${C.dateBar("Last 30 days", "Nov 25 – Dec 24")}</div></div>
    <div class="wins">${[["Spend", F.usd(c0.spend)], ["Conversions", F.num(c0.conversions)], ["Revenue", F.usd(c0.revenue)], ["CPA", F.usd(c0.cpa, 2)], ["ROAS", c0.roas.toFixed(2) + "×"]].map((k) => `<div class="win"><div class="eyebrow">${k[0]}</div><b class="v">${k[1]}</b></div>`).join("")}</div>
    <div style="margin-top:16px">${C.line({ series: [{ name: "Spend", color: "var(--module)", data: CW.series(61, 30, 230, 0.4, 0.16) }], labels: CW.days(30, "2026-12-24").map((d) => +d.slice(8)), w: 860, h: 220, area: "all", fmt: (v) => "$" + C.short(v) })}</div></section>`;
  const pager = () => `<div class="pagerrow"><a class="btn quiet" href="#" style="margin-left:-12px">${I("left", 16)} Library</a>
    <div class="row g8"><span class="muted tn">1 of 12</span><a class="iconbtn sm" aria-label="Previous creative">${I("left", 16)}</a><a class="iconbtn sm" aria-label="Next creative">${I("right", 16)}</a></div></div>`;

  /** The same dialog in all three. Shown for every way out the app itself handles. */
  const leave = () => `<div class="scrim"></div><div class="modal-center col"><div class="modal leave" role="dialog" aria-label="Save your changes?" style="width:460px">
      <h3>Save your changes?</h3><p class="lead">This creative has ${changed.length} changes that are not saved.</p>
      <ul>${changed.map((k) => `<li>${C.chip(k)}</li>`).join("")}</ul>
      <div class="foot-row"><a class="btn quiet keep" href="#">Keep editing</a><a class="btn danger-soft" href="#">Discard</a><a class="btn primary" href="#">Save</a></div></div>
    <div class="mocknote"><b>About this mockup.</b> This dialog opens for the menu, any link, the pager, ⌘K, the brand switch, a shortcut key and the browser’s Back. Closing the tab or reloading shows the browser’s own “Leave site?” prompt instead: a page cannot put its own buttons there.</div></div>`;
  const toast = (text, bad) => `<div class="toastwrap"><span class="toast"><span class="ic ${bad ? "bad" : ""}">${I(bad ? "x" : "check", 14)}</span>${text}</span></div>`;

  /** The switcher every mockup carries at the top (mockup chrome, not part of the design). */
  const chrome = (letter, name) => { if (q.get("frame")) return "";
    const th = q.get("theme") === "dark" ? "dark" : "light";
    const link = (label, p, t, on) => `<a class="${on ? "on" : ""}" href="../creative-manual-save/${here}?step=${p}&theme=${t}">${label}</a>`;
    return `<div class="mockbar"><b>${letter} · ${name}</b><span class="seg sm">${STEPS.map(([l, p]) => link(l, p, th, step === p)).join("")}</span>
      <span class="seg sm">${link("Light", step, "light", th === "light")}${link("Dark", step, "dark", th === "dark")}</span><a class="go" href="../creative-manual-save/index.html">All three ${I("arrowR", 14)}</a></div>`; };

  window.M = { I, q, step, dirty, failed, cur, changed, SAVED, c0, fields, platforms, results, pager, leave, toast, chrome, STEPS };
})();
