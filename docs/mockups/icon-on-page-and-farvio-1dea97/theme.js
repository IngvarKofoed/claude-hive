// Before the first paint, as the app does. The mockup is sandboxed and has no localStorage, so the theme comes from
// ?theme= instead.
(function () {
  var p = new URLSearchParams(location.search);
  document.documentElement.dataset.theme = p.get("theme") === "dark" ? "dark" : "light";
})();
