/* Every mockup page loads this first. `?theme=light|dark` picks the theme
   (each approach has a default); `?frame=1` tells the page it sits inside the
   index viewer. */
(function () {
  var q = new URLSearchParams(location.search);
  var t = q.get("theme");
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  if (q.get("frame")) document.documentElement.dataset.frame = "1";
})();
