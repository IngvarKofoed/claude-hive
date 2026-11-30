// As the app would do it, before the first paint, so the light theme never flashes. The app reads the choice from
// localStorage; the mockup is sandboxed and has none, so it reads ?theme= instead. Match system asks macOS.
(function () {
  var p = new URLSearchParams(location.search);
  var choice = p.get("theme") || "dark";
  var dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  // Mockup only: which version of the chat font to show.
  document.documentElement.dataset.chatFont = p.get("chat") === "inter" ? "inter" : "mono";
})();
