const more = document.querySelector(".rail-more");
const summary = more.querySelector("summary");

document.addEventListener("click", (event) => {
  if (more.open && !more.contains(event.target)) more.open = false;
});

more.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !more.open) return;

  more.open = false;
  summary.focus();
});
