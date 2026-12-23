(function () {
  "use strict";

  const key = "midi-player-theme";
  const root = document.documentElement;
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  let preference = null;

  function valid(value) {
    return value === "light" || value === "dark";
  }

  try {
    const saved = localStorage.getItem(key);
    if (valid(saved)) preference = saved;
  } catch (_) {
    // The switch still works when storage is unavailable.
  }

  function applyTheme() {
    const theme = preference || (system.matches ? "dark" : "light");
    root.dataset.theme = theme;
    const toggle = document.getElementById("themeToggle");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(theme === "dark"));
      toggle.title = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    }
    const color = document.getElementById("themeColor");
    if (color) color.content = theme === "dark" ? "#171819" : "#f4f3f0";
    window.dispatchEvent(new Event("themechange"));
  }

  // Apply before the stylesheet loads to avoid a flash of the other theme.
  applyTheme();

  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("themeToggle");
    applyTheme();
    toggle.addEventListener("click", () => {
      preference = root.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(key, preference); } catch (_) {}
      applyTheme();
    });
  });

  system.addEventListener("change", () => {
    if (!preference) applyTheme();
  });
  window.addEventListener("storage", event => {
    if (event.key !== key && event.key !== null) return;
    preference = valid(event.newValue) ? event.newValue : null;
    applyTheme();
  });
})();

