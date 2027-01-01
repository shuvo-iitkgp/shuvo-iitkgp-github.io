(() => {
  const key = "portfolio-theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');
  let button;
  let preference;

  function setPreference(value) {
    preference = value === "light" || value === "dark" ? value : null;
  }

  function apply() {
    const mode = preference ?? (system.matches ? "dark" : "light");
    root.dataset.theme = mode;
    meta.content = mode === "dark" ? "#14241e" : "#16352e";
    if (button) button.setAttribute("aria-pressed", String(mode === "dark"));
  }

  try { setPreference(localStorage.getItem(key)); }
  catch { setPreference(null); }
  apply();

  system.addEventListener("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) {
      setPreference(event.newValue);
      apply();
    }
  });
  document.addEventListener("DOMContentLoaded", () => {
    button = document.getElementById("theme-toggle");
    if (!button) return;
    apply();
    button.hidden = false;
    button.addEventListener("click", () => {
      setPreference(root.dataset.theme === "dark" ? "light" : "dark");
      try { localStorage.setItem(key, preference); }
      catch { /* The control still works on this page if storage is unavailable. */ }
      apply();
    });
  }, { once: true });
})();
