(() => {
  const notice = document.querySelector(".new-year-note");
  if (!notice) return;
  const now = Date.now();
  const remaining = Date.parse(notice.dataset.until) - now;
  if (!(now >= Date.parse(notice.dataset.from) && remaining > 0)) return;

  notice.hidden = false;
  window.setTimeout(() => { notice.hidden = true; }, remaining);
  try {
    if (sessionStorage.getItem("portfolio-new-year-2027") === null) {
      sessionStorage.setItem("portfolio-new-year-2027", "seen");
      notice.classList.add("new-year-once");
    }
  } catch { /* Keep the greeting static if storage is unavailable. */ }
})();
