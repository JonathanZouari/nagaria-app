// The carpenter's board and price list. Every price comes from the backend.
import { call, fromWardrobe, getConfig } from "./api.js";
import { $, ago, attempt, day, drawing, esc } from "./common.js";
import { showRequest } from "./request.js";

export const STATUS = { draft: "עוד לא נשלח", waiting_carpenter: "ממתין לנגר", quote_sent: "הצעה נשלחה", approved: "אושר, מחכה למדידה", measured: "נמדד", ready_for_production: "מוכן לייצור", in_production: "בייצור", ready_to_install: "מוכן להתקנה", installed: "הותקן", closed_lost: "נסגר ללא הזמנה" };
export const LOST = { price: "יקר מדי", time: "לקח יותר מדי זמן", other_carpenter: "בחר נגר אחר", gave_up: "ויתר", no_answer: "לא ענה", other: "אחר" };
export const CALL = { asked_for_person: "ביקש לדבר עם אדם", complaint: "תלונה", discount: "ביקש הנחה", date: "שאל על תאריך", unsupported: "עבודה אחרת", accessibility: "נגישות" };
const COLUMNS = [["ממתין לנגר", ["draft", "waiting_carpenter"]], ["הצעה נשלחה", ["quote_sent"]], ["אושר ונמדד", ["approved", "measured", "ready_for_production"]], ["בייצור", ["in_production"]], ["מוכן להתקנה", ["ready_to_install"]]];

// The carpenter sends from their own WhatsApp: this only opens it with the text ready.
export function whatsapp(phone, text) {
  const digits = phone.replace(/\D/g, "");
  window.open(`https://wa.me/${digits.replace(/^0/, "972")}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
}

let catalog = null, config = null, opened = null;
const pressed = (board) => { $("wBoard").setAttribute("aria-pressed", board); $("wPrices").setAttribute("aria-pressed", !board); };
const failed = (e) => { $("wBody").replaceChildren(); $("wState").textContent = e.code === "offline" ? "אין חיבור לשרת. נסו לרענן." : e.message; };

export async function showWorkshop(limits = catalog) {
  catalog = limits; pressed(true); $("wState").textContent = "טוענים…";
  try {
    const [data, c] = await Promise.all([call("GET", "/workshop/requests"), getConfig(true)]); config = c;
    paintBoard(data.requests);
    $("wState").textContent = data.requests.length ? "" : "אין עדיין בקשות. בקשה שנשלחת ממסך התכנון תופיע כאן.";
  } catch (e) { failed(e); }
}

function cardHtml(r) {
  const spec = fromWardrobe(r.wardrobe, config), late = r.status === "waiting_carpenter" && Date.now() - new Date(r.last_activity_at) > 864e5;
  return `<button type="button" class="card" data-id="${r.id}">${drawing(spec, false)}<b>${esc(r.contact_name ?? "בלי שם")}</b>
    <span>${spec.type === "sliding" ? "הזזה" : "פתיחה"} ${spec.width} × ${spec.height}${r.city ? `, ${esc(r.city)}` : ""}</span><span>${STATUS[r.status]}</span>
    ${r.needs_call_reason ? `<span class="mark">דורש שיחה: ${CALL[r.needs_call_reason] ?? "אחר"}</span>` : ""}${r.waiting_customer_since ? '<span class="mark soft">ממתין ללקוח</span>' : ""}
    <span class="${late ? "late" : ""}">${ago(r.last_activity_at)}</span></button>`;
}

function paintBoard(all) {
  const urgent = (r) => (r.needs_call_reason ? 0 : 1); // already ordered by waiting time
  const board = COLUMNS.map(([name, statuses]) => {
    const mine = all.filter((r) => statuses.includes(r.status)).sort((a, b) => urgent(a) - urgent(b));
    return `<section class="col"><h2>${name}<span>${mine.length}</span></h2>${mine.map(cardHtml).join("")}</section>`;
  }).join("");
  const closed = all.filter((r) => r.closed_at).reverse();
  $("wBody").innerHTML = `<div class="board" tabindex="0" role="group" aria-label="לוח הבקשות">${board}</div>${closed.length ? `<details class="archive"><summary>ארכיון (${closed.length})</summary><ul>${closed.map((r) => `<li><button type="button" class="plain" data-id="${r.id}">${esc(r.contact_name ?? "פרטים נמחקו")}, ${day(r.closed_at)}, ${STATUS[r.status]}${r.lost_reason ? `: ${LOST[r.lost_reason]}` : ""}</button></li>`).join("")}</ul></details>` : ""}`;
}

$("wBody").addEventListener("click", async (e) => {
  const id = e.target.closest("[data-id]")?.dataset.id; if (!id) return;
  opened = id;
  try { await showRequest(id, { catalog, config }); } catch (error) { $("wState").textContent = error.message; }
});
$("dlg").addEventListener("close", async () => {
  if ($("workshop").hidden || $("wBoard").getAttribute("aria-pressed") !== "true") return;
  await showWorkshop();
  if (!opened) return;
  const card = $("wBody").querySelector(`[data-id="${opened}"]`); opened = null;
  card?.focus(); if (document.activeElement !== card) $("wBoard").focus();
});
$("wBoard").onclick = () => showWorkshop();
$("wLink").onclick = () => {
  const box = $("dlg");
  box.innerHTML = '<h2 tabindex="-1">שליחת קישור לאתר</h2><p>המספר לא נשמר.</p><form><label>טלפון<input id="wTel" type="tel" required pattern="[+]?[0-9][0-9 \\-]{7,18}" title="ספרות, רווחים ומקפים"></label><div class="acts"><button type="submit" class="go">פתיחת וואטסאפ</button><button type="button" class="plain" id="shut">סגירה</button></div></form>';
  box.showModal(); $("wTel").focus(); $("shut").onclick = () => box.close();
  box.querySelector("form").onsubmit = (e) => { e.preventDefault(); whatsapp($("wTel").value, `שלום, כאן אפשר לתכנן את הארון ולקבל הערכת מחיר: ${location.origin}`); box.close(); };
};

// ---- price list and settings
const NUMBERS = [["hourly_rate", "מחיר שעת עבודה, ₪"], ["base_hours", "שעות בסיס לארון"], ["hours_per_front_sqm", "שעות למ״ר חזית"], ["hours_per_drawer", "שעות למגירה"], ["delivery_and_install", "הובלה והתקנה, ₪"], ["quote_valid_days", "ימי תוקף להצעה"]];
const RATES = [["markup_rate", "רווח, %"], ["waste_rate", "פחת, %"], ["vat_rate", "מע״מ, %"], ["range_rate", "רוחב הטווח ללקוח, %"]];
const LIMITS = { width: "רוחב", height: "גובה", depth: "עומק", door_width: "רוחב דלת", section_width: "רוחב תא" };
const GROUPS = { body: "גוף", back: "גב", front: "חזית", hardware: "פרזול" };

$("wPrices").onclick = async () => {
  pressed(false); $("wState").textContent = "טוענים…";
  try {
    const [{ items }, s] = await Promise.all([call("GET", "/workshop/catalog"), call("GET", "/workshop/settings")]);
    $("wState").textContent = ""; paintPrices(items, s);
  } catch (e) { failed(e); }
};

function paintPrices(items, s) {
  const field = (id, name, value, more = "") => `<label>${name}<input type="number" step="any" min="0" required id="${id}" value="${value}" ${more}></label>`;
  $("wBody").innerHTML = `<form class="prices"><h2>פריטים</h2><div class="scrollx" tabindex="0" role="group" aria-label="טבלת המחירון"><table class="plainTable"><thead><tr><th scope="col">סוג</th><th scope="col">שם</th><th scope="col">מחיר קנייה, ₪</th><th scope="col">יחידה</th><th scope="col">פעיל</th></tr></thead><tbody>
    ${items.map((i, n) => `<tr><td>${GROUPS[i.category]}</td><td><input id="n${n}" aria-label="שם הפריט" value="${esc(i.name)}" required maxlength="80"></td><td><input id="p${n}" type="number" step="0.01" min="0.01" required aria-label="מחיר, ${esc(i.name)}" value="${i.price}"></td><td>${i.unit === "sqm" ? "מ״ר" : "יחידה"}</td><td><input id="a${n}" type="checkbox" aria-label="פעיל, ${esc(i.name)}" ${i.active ? "checked" : ""}></td></tr>`).join("")}</tbody></table></div>
    <h2>חישוב</h2><div class="fields">${NUMBERS.map(([k, t]) => field(k, t, s[k])).join("")}${RATES.map(([k, t]) => field(k, t, +(s[k] * 100).toFixed(2), 'max="100"')).join("")}</div>
    <h2>מגבלות מידה, ס״מ</h2><div class="scrollx" tabindex="0" role="group" aria-label="טבלת המגבלות"><table class="plainTable"><thead><tr><th scope="col">מידה</th>${["הזזה, מ־", "הזזה, עד", "פתיחה, מ־", "פתיחה, עד"].map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${Object.entries(LIMITS).map(([k, t]) => `<tr><th scope="row">${t}</th>${["sliding", "hinged"].flatMap((type) => [0, 1].map((n) => `<td><input type="number" step="0.1" min="0.1" required id="${type}-${k}-${n}" aria-label="${t}, ${type === "sliding" ? "הזזה" : "פתיחה"}, ${n ? "עד" : "מ־"}" value="${s.limits_mm[type][k][n] / 10}"></td>`)).join("")}</tr>`).join("")}</tbody></table></div>
    <label class="check"><input type="checkbox" id="real" ${s.prices_approved ? "checked" : ""}> המחירים, השעות והמגבלות אמיתיים, ומותר להציג מחיר ללקוחות</label>
    <div class="acts"><button type="submit" class="go">שמירה</button></div></form>`;
  $("wBody").querySelector("form").onsubmit = (e) => { e.preventDefault(); const button = e.target.querySelector(".go"); attempt(button, async () => {
    const range = (type, k) => [0, 1].map((n) => Math.round(+$(`${type}-${k}-${n}`).value * 10));
    // Prices first: approval must never reach prices that were not saved.
    await call("PUT", "/workshop/catalog", { body: items.map((i, n) => ({ id: i.id, name: $(`n${n}`).value, price: +$(`p${n}`).value, active: $(`a${n}`).checked })) });
    await call("PUT", "/workshop/settings", { body: {
      ...Object.fromEntries(NUMBERS.map(([k]) => [k, +$(k).value])), ...Object.fromEntries(RATES.map(([k]) => [k, +(+$(k).value / 100).toFixed(4)])),
      limits_mm: Object.fromEntries(["sliding", "hinged"].map((type) => [type, Object.fromEntries(Object.keys(LIMITS).map((k) => [k, range(type, k)]))])),
      prices_approved: $("real").checked } });
    button.disabled = false; button.closest(".acts").nextElementSibling.textContent = "נשמר. הצעות קיימות לא השתנו.";
  }); };
}

