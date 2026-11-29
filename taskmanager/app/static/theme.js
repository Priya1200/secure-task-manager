/* Runs before the page paints, so the saved theme shows without a flash. */
(function () {
  var t = "dark";
  try { t = localStorage.getItem("tm-theme") || "dark"; } catch (e) {}
  document.documentElement.setAttribute("data-theme", t === "light" ? "light" : "dark");
})();
