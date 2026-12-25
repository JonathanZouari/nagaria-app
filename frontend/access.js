// The accessibility menu: text size, contrast, motion and captions. Kept in this browser only.
import { $, root, store } from "./common.js";

const DEFAULTS = { text: 100, contrast: false, still: matchMedia("(prefers-reduced-motion:reduce)").matches, captions: true };
let now = { ...DEFAULTS, ...store.get("access", {}) }, listeners = [];
export const onStill = (work) => { listeners = [...listeners, work]; work(now.still); };

function apply(next) {
  const moved = next.still !== now.still; now = next;
  root.style.setProperty("--text", now.text / 100);
  root.classList.toggle("contrast", now.contrast); root.classList.toggle("still", now.still); root.classList.toggle("nocaptions", !now.captions);
  document.querySelectorAll("[data-text]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.text === now.text));
  for (const k of ["contrast", "still", "captions"]) $("a-" + k).checked = now[k];
  if (moved) listeners.forEach((work) => work(now.still));
}
apply(now);
const set = (part) => { apply({ ...now, ...part }); store.set("access", now); };
document.querySelectorAll("[data-text]").forEach((b) => { b.onclick = () => set({ text: +b.dataset.text }); });
for (const k of ["contrast", "still", "captions"]) $("a-" + k).onchange = (e) => set({ [k]: e.target.checked });
$("a-reset").onclick = () => set(DEFAULTS);
$("skip").onclick = () => { const h = document.querySelector("main:not([hidden]) h1"); if (h) { h.tabIndex = -1; h.focus(); } };
