(() => {
  const key = "typeser.landing.theme";
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const darkToolbar = document.getElementById("theme-color-dark");
  let preference;
  try {
    preference = localStorage.getItem(key);
  } catch {
    // The page also works when browser storage is unavailable.
  }

  function applyTheme() {
    const dark = preference === "dark" || (preference !== "light" && systemDark.matches);
    root.dataset.theme = dark ? "dark" : "light";
    darkToolbar.media = dark ? "all" : "not all";

    const toggle = document.getElementById("theme-toggle");
    if (!toggle) return;
    toggle.title = dark ? "Switch to light theme" : "Switch to dark theme";
    toggle.setAttribute("aria-label", toggle.title);
    document.getElementById("theme-symbol").textContent = dark ? "☀︎" : "☾";
    document.getElementById("theme-label").textContent = dark ? "Light theme" : "Dark theme";
  }

  applyTheme();
  systemDark.addEventListener("change", applyTheme);
  window.addEventListener("storage", event => {
    if (event.key !== key && event.key !== null) return;
    preference = event.newValue;
    applyTheme();
  });
  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("theme-toggle");
    toggle.addEventListener("click", () => {
      preference = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme();
      try {
        localStorage.setItem(key, preference);
      } catch {
        // Keep the manual choice for this page when storage is unavailable.
      }
    });
    applyTheme();
    toggle.hidden = false;
  });
})();
