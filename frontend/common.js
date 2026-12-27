// Small pieces that every screen uses.
import { MIRROR, T, frontsOf, parts } from "./model.js";
export const $ = (id) => document.getElementById(id), root = document.documentElement;
export const esc = (t) => String(t).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`), nis = (n) => n.toLocaleString("he-IL", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) + " ₪";
export const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem("nagar-" + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem("nagar-" + k, JSON.stringify(v)); } catch { /* private window: keep working without saving */ } } };

// ---- drawing: the same parts as the 3D view, seen from the front
export function drawing(s, dims = true) {
  const pad = dims ? 26 : 2, W = s.width, H = s.height, x0 = pad, y0 = 4;
  const rects = parts(s).filter((p) => !/^(back|door|track)/.test(p.group) && !/\d[lrbf]$/.test(p.name)).map((p) => {
    const [w, h] = [p.size[0] * 100, p.size[1] * 100];
    return `<rect class="${p.mat === "gold" ? "gold" : ""}" x="${(x0 + W / 2 + p.pos[0] * 100 - w / 2).toFixed(1)}" y="${(y0 + H - p.pos[1] * 100 - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
  }).join("");
  let x = x0 + W - T;
  const secs = dims ? s.sections.map((q) => { const m = x - q.width / 2; x -= q.width + T; return `<text x="${m}" y="${y0 + H + 12}">${Math.round(q.width)}</text>`; }).join("") : "";
  const d = dims ? `${secs}<path d="M${x0} ${y0 + H + 19}h${W}M${x0} ${y0 + H + 15}v8M${x0 + W} ${y0 + H + 15}v8M${x0 - 8} ${y0}v${H}M${x0 - 12} ${y0}h8M${x0 - 12} ${y0 + H}h8"/><text x="${x0 + W / 2}" y="${y0 + H + 31}" style="font-size:12px;font-weight:700">${W}</text><text x="0" y="0" transform="translate(${x0 - 13} ${y0 + H / 2}) rotate(-90)" style="font-size:12px;font-weight:700">${H}</text>` : "";
  return `<svg class="draw" direction="ltr" viewBox="0 0 ${W + pad + 4} ${H + (dims ? 40 : 8)}" role="img" aria-label="שרטוט חזית, רוחב ${W} וגובה ${H} סנטימטר">${rects}${d}</svg>`;
}

const count = (n, one, many) => (n === 0 ? "" : n === 1 ? `, ${one}` : `, ${n} ${many}`);
export const facts = (s) => esc(`${s.type === "sliding" ? "הזזה" : "פתיחה"}, ${s.doors} דלתות${s.fronts ? `. ${frontsOf(s).map((f, i) => `דלת ${i + 1} מימין: ${f}`).join(", ")}` : `${s.mirror ? ", אחת מראה" : ""}. חזית ${s.front}`}, גוף ${s.body}. ${s.sections.map((q, i) => `תא ${i + 1}: ${Math.round(q.width)} ס״מ${count(q.drawers, "מגירה אחת", "מגירות")}${count(q.shelves, "מדף אחד", "מדפים")}${q.rails ? ", מוט תלייה" : ""}`).join(". ")}.`);

// Runs a call to the backend: no double clicks, and a failure is shown next to the button so it can be tried again.
export async function attempt(button, work) {
  const acts = button.closest(".acts"), next = acts.nextElementSibling, note = next?.matches("p, [role=status]") ? next : acts.insertAdjacentElement("afterend", Object.assign(document.createElement("p"), { className: "fail" }));
  note.setAttribute("role", "status"); note.textContent = "שומרים…"; button.disabled = true;
  try { return await work(); }
  catch (e) { note.textContent = e.message; button.disabled = false; button.focus(); return { error: e.message }; }
}

export const ago = (t) => { const hours = Math.round((Date.now() - new Date(t)) / 36e5); return hours < 1 ? "עכשיו" : hours === 1 ? "לפני שעה" : hours < 24 ? `לפני ${hours} שעות` : hours < 48 ? "אתמול" : `לפני ${Math.round(hours / 24)} ימים`; };
export const day = (t) => new Date(t).toLocaleDateString("he-IL");
export const personalLink = (code) => `${location.origin}/#quote/${code}`;

export const table = (s) => `<table class="plainTable"><caption>${s.width} × ${s.height} × ${s.depth} ס״מ, ${s.type === "sliding" ? "הזזה" : "פתיחה"}, גוף ${esc(s.body)}, ${s.soft ? "טריקה שקטה" : "פרזול רגיל"}</caption>
  <thead><tr><th scope="col">תא, מימין</th><th scope="col">רוחב</th><th scope="col">מגירות</th><th scope="col">מדפים</th><th scope="col">מוט</th></tr></thead>
  <tbody>${s.sections.map((q, i) => `<tr><th scope="row">${i + 1}</th><td>${Math.round(q.width)}</td><td>${q.drawers}</td><td>${q.shelves}</td><td>${q.rails ? "יש" : "אין"}</td></tr>`).join("")}</tbody></table>
  <p>דלתות מימין: ${frontsOf(s).map((f) => (f === MIRROR ? MIRROR : esc(f))).join(", ")}.</p>`;

// What changed, in one sentence for a screen reader.
export function difference(a, b) {
  const said = [], plain = { width: "הרוחב עכשיו", height: "הגובה עכשיו", depth: "העומק עכשיו" };
  for (const [k, t] of Object.entries(plain)) if (a[k] !== b[k]) said.push(`${t} ${b[k]} ס״מ`);
  if (a.type !== b.type) said.push(b.type === "sliding" ? "דלתות הזזה" : "דלתות פתיחה");
  if (a.doors !== b.doors) said.push(`${b.doors} דלתות`);
  if (a.body !== b.body) said.push(`גוף ${b.body}`);
  if (a.soft !== b.soft) said.push(b.soft ? "טריקה שקטה" : "פרזול רגיל");
  if (frontsOf(a).join() !== frontsOf(b).join()) said.push(`חזיתות מימין: ${frontsOf(b).join(", ")}`);
  if (a.sections.length !== b.sections.length) said.push(`${b.sections.length} תאים`);
  else b.sections.forEach((q, i) => {
    const p = a.sections[i], cell = [p.drawers !== q.drawers && `${q.drawers} מגירות`, p.shelves !== q.shelves && `${q.shelves} מדפים`, p.rails !== q.rails && (q.rails ? "עם מוט תלייה" : "בלי מוט תלייה"), a.width === b.width && Math.abs(p.width - q.width) >= 0.5 && `רוחב ${Math.round(q.width)}`].filter(Boolean);
    if (cell.length) said.push(`תא ${i + 1}: ${cell.join(", ")}`);
  });
  return said.join(". ");
}

// Puts new HTML into an element by changing only what differs, so the field or button in use stays where it is.
export function repaint(el, html) {
  const t = document.createElement("template"); t.innerHTML = html; sync(el, t.content);
}
function sync(el, next) {
  const old = [...el.childNodes], fresh = [...next.childNodes];
  fresh.forEach((n, i) => {
    const o = old[i];
    if (!o) return el.append(n);
    if (o.nodeName !== n.nodeName) return o.replaceWith(n);
    if (n.nodeType !== Node.ELEMENT_NODE) { if (o.data !== n.data) o.data = n.data; return undefined; }
    const was = o.getAttribute("value");
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    sync(o, n);
    // A value that is still being typed is not replaced, unless this field itself has a new one.
    if (/INPUT|SELECT/.test(o.nodeName) && (o !== document.activeElement || o.nodeName === "SELECT" || was !== n.getAttribute("value"))) o.value = n.value;
    return undefined;
  });
  old.slice(fresh.length).forEach((o) => o.remove());
}
