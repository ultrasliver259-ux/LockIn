/*
  Shared behaviour for the LockIn site: the appearance control.

  It mirrors the desktop app's system / light / dark choice and stores the
  preference in this browser only. The site sets no cookies, loads no analytics
  and makes no network requests.
*/
(function () {
  var KEY = "lockin.site.theme";
  var ORDER = ["system", "light", "dark"];
  var root = document.documentElement;

  function stored() {
    try {
      return window.localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  }

  var mode = ORDER.indexOf(stored()) >= 0 ? stored() : "system";

  function apply() {
    root.setAttribute("data-theme", mode);
    var buttons = document.querySelectorAll("[data-theme-button]");
    for (var index = 0; index < buttons.length; index += 1) {
      buttons[index].textContent = "Theme: " + mode;
    }
  }

  apply();

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-theme-button]");
    if (!button) return;
    mode = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
    try {
      window.localStorage.setItem(KEY, mode);
    } catch (error) {
      /* A blocked storage API still lets the control work for this page. */
    }
    apply();
  });
})();
