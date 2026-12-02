// Collapsible site menu on narrow screens. Without JavaScript the menu is always shown.
(function () {
  var root = document.documentElement;
  root.classList.add("js");
  var button = document.querySelector(".menu-toggle");
  var nav = document.getElementById("site-nav");
  if (!button || !nav) return;
  button.hidden = false;
  nav.setAttribute("data-open", "false");
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", function () {
    var open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", String(!open));
    nav.setAttribute("data-open", String(!open));
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
      button.setAttribute("aria-expanded", "false");
      nav.setAttribute("data-open", "false");
      button.focus();
    }
  });
})();
