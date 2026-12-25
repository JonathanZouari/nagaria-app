// One request on the carpenter's screen: the wardrobe, its price, measuring, production and history.
import { call, fromWardrobe, limitsCm, toWardrobe } from "./api.js";
import { $, attempt, day, drawing, esc, facts, nis, personalLink } from "./common.js";
import { change, setSectionWidth } from "./model.js";
import { CALL, LOST, STATUS, whatsapp } from "./workshop.js";

const NEXT = { measured: ["ready_for_production", "מוכן לייצור"], ready_for_production: ["in_production", "הייצור התחיל"], in_production: ["ready_to_install", "מוכן להתקנה"], ready_to_install: ["installed", "הארון הותקן"] };
const EVENTS = { submitted: "הלקוח שלח את הארון", needs_call: "הלקוח ביקש שיחה", called_back: "השיחה טופלה", question: "נשלחה שאלה ללקוח", question_answered: "התקבלה תשובה", quote_sent: "ההצעה נשלחה", approved: "הלקוח אישר", change_requested: "הלקוח ביקש שינוי", carpenter_edit: "הארון תוקן", measurement: "הארון נמדד", status: "הסטטוס השתנה", new_link: "נוצר קישור חדש", personal_data_deleted: "הפרטים האישיים נמחקו" };
const KINDS = { body: "גוף", back: "גב", front: "חזית", hardware: "פרזול" };
const CORRECT = ["waiting_carpenter", "quote_sent", "approved", "measured"], CAN_LOSE = ["draft", ...CORRECT, "ready_for_production"];

export async function showRequest(id, shop) {
  const data = await call("GET", `/workshop/requests/${id}`), box = $("dlg"), r = data.request, quote = data.quotes.at(-1);
  const catalog = { ...shop.catalog, limitsCm: limitsCm(shop.config) }, spec = fromWardrobe(data.wardrobe, shop.config), editable = quote?.status === "draft" && r.status === "waiting_carpenter";
  box.innerHTML = `<h2 tabindex="-1">${esc(r.contact_name ?? "בלי שם")} <small>${STATUS[r.status]}</small></h2>${notes(r)}
    <div class="two"><section aria-label="הארון"><div id="rDraw">${drawing(spec)}</div><p id="rFacts">${facts(spec)}</p>${CORRECT.includes(r.status) ? '<details><summary>תיקון הארון</summary><form id="rFix"></form></details>' : ""}${contact(r)}</section>
    <section aria-label="המחיר" id="rPrice">${quote ? priceHtml(quote, editable) : "<p>הלקוח עוד לא שלח את הארון, ולכן אין מחיר.</p>"}</section></div>
    <div id="rStep">${stepHtml(r)}</div><div class="acts">${r.phone ? `<button type="button" class="plain" id="rAsk">שאלה ללקוח</button>` : ""}${r.phone && r.status !== "draft" ? '<button type="button" class="plain" id="rWa">שליחת הקישור האישי בווטסאפ</button>' : ""}<button type="button" class="plain" id="shut">סגירה</button></div><p id="rNote" role="status"></p>${history(data)}${more(r)}`;
  if (!box.open) box.showModal();
  box.querySelector("h2").focus(); $("shut").onclick = () => box.close();
  const path = `/workshop/requests/${id}`, again = () => showRequest(id, shop);
  const act = (button, work) => attempt(button, async () => { await work(); if (box.open) await again(); });
  const on = (name, work) => { if ($(name)) $(name).onclick = () => work($(name)); };

  if ($("rFix")) fixForm({ spec, catalog, shop, save: (button, part) => act(button, () => call("POST", `${path}/versions`, { body: { seen_status: r.status, change: part } })) });
  if (editable) priceForm({ quote, shop, act });
  if ($("rMeasure")) $("rMeasure").onsubmit = (e) => { e.preventDefault(); act(e.target.querySelector(".go"), () => call("POST", `${path}/measurements`, { body: { ...Object.fromEntries(["width", "height", "depth"].map((k) => [`${k}_mm`, Math.round(+$(`m-${k}`).value * 10)])), note: $("m-note").value.trim() || null } })); };
  on("rNext", (b) => act(b, () => call("POST", `${path}/status`, { body: { seen_status: r.status, to: NEXT[r.status][0] } })));
  on("rCalled", (b) => act(b, () => call("DELETE", `${path}/call`)));
  on("rAnswered", (b) => act(b, () => call("DELETE", `${path}/question`)));
  on("rWa", () => whatsapp(r.phone, `שלום${r.contact_name ? ` ${r.contact_name}` : ""}, ${quote?.status === "sent" ? "הצעת המחיר לארון מוכנה" : "כאן אפשר לראות את מצב הארון"}: ${personalLink(data.link_code)}`));
  on("rAsk", () => askForm(r, () => call("POST", `${path}/question`).then(again)));
  on("rNew", (b) => act(b, () => call("POST", `${path}/link`)));
  if ($("rLost")) $("rLost").onsubmit = (e) => { e.preventDefault(); act(e.target.querySelector(".plain"), () => call("POST", `${path}/status`, { body: { seen_status: r.status, to: "closed_lost", lost_reason: $("lostWhy").value, lost_note: $("lostNote").value.trim() || null } })); };
  if ($("rDelete")) $("rDelete").onsubmit = (e) => { e.preventDefault(); attempt(e.target.querySelector(".plain"), async () => { await call("DELETE", `${path}/personal-data`); box.close(); }); };
}

const notes = (r) => [
  r.needs_call_reason && `<div class="flag"><b>דורש שיחה: ${CALL[r.needs_call_reason] ?? "אחר"}</b><div class="acts"><button type="button" class="plain" id="rCalled">דיברנו</button></div></div>`,
  r.waiting_customer_since && `<div class="flag"><b>ממתינים לתשובת הלקוח מ־${day(r.waiting_customer_since)}</b><div class="acts"><button type="button" class="plain" id="rAnswered">התקבלה תשובה</button></div></div>`,
  r.change_note && `<div class="flag"><b>הלקוח ביקש:</b> ${esc(r.change_note)}</div>`,
  r.lost_reason && `<div class="flag"><b>${LOST[r.lost_reason]}</b> ${esc(r.lost_note ?? "")}</div>`,
].filter(Boolean).join("");

const contact = (r) => (r.phone ? `<p>טלפון: <a href="tel:${esc(r.phone.replace(/[^\d+]/g, ""))}"><bdi>${esc(r.phone)}</bdi></a>${r.city ? `<br>${esc(r.city)}, קומה ${r.floor}, ${r.has_elevator ? "יש מעלית" : "אין מעלית"}` : ""}</p>${r.customer_notes ? `<p>הערות: ${esc(r.customer_notes)}</p>` : ""}` : "");

function stepHtml(r) {
  if (r.status === "approved") return `<form id="rMeasure" class="flag"><b>מדידה אצל הלקוח, ס״מ</b><div class="fields">${[["width", "רוחב"], ["height", "גובה"], ["depth", "עומק"]].map(([k, t]) => `<label>${t}<input id="m-${k}" type="number" step="0.1" min="1" required></label>`).join("")}<label>הערה, לא חובה<input id="m-note" maxlength="1000"></label></div><p class="note">אם המידות שונות, המחיר יחושב מחדש והלקוח יאשר שוב.</p><div class="acts"><button type="submit" class="go">שמירת המדידה</button></div></form>`;
  return NEXT[r.status] ? `<div class="acts"><button type="button" class="go" id="rNext">${NEXT[r.status][1]}</button></div>` : "";
}

function fixForm({ spec, catalog, shop, save }) {
  let s = spec; const form = $("rFix"), num = (id, name, v, max) => `<label>${name}<input id="${id}" type="number" step="any" min="0" ${max ? `max="${max}"` : ""} required value="${v}"></label>`;
  const paint = (problem = "") => {
    const focus = document.activeElement?.id;
    form.innerHTML = `<div class="fields">${num("f-width", "רוחב", s.width)}${num("f-height", "גובה", s.height)}${num("f-depth", "עומק", s.depth)}${num("f-doors", "דלתות", s.doors)}</div>
      <table class="plainTable"><thead><tr><th scope="col">תא, מימין</th><th scope="col">רוחב</th><th scope="col">מדפים</th><th scope="col">מגירות</th><th scope="col">מוט</th></tr></thead><tbody>${s.sections.map((q, i) => `<tr><th scope="row">${i + 1}</th>${[["width", "רוחב"], ["shelves", "מדפים", 8], ["drawers", "מגירות", 6]].map(([k, t, max]) => `<td><input id="f-${k}-${i}" type="number" step="any" min="0" ${max ? `max="${max}"` : ""} aria-label="${t}, תא ${i + 1}" value="${q[k]}"></td>`).join("")}<td><input id="f-rails-${i}" type="checkbox" aria-label="מוט תלייה, תא ${i + 1}" ${q.rails ? "checked" : ""}></td></tr>`).join("")}</tbody></table>
      <p role="status">${esc(problem)}</p><div class="acts"><button type="submit" class="go">שמירת התיקון וחישוב המחיר</button></div>`;
    $("rDraw").innerHTML = drawing(s); $("rFacts").innerHTML = facts(s);
    if (focus) $(focus)?.focus();
  };
  form.onchange = ({ target: t }) => {
    const [, key, i] = t.id.split("-"), v = +t.value;
    if (i === undefined) { const r = change(s, { [key]: key === "doors" ? Math.round(v) : v }, catalog); s = r.spec; return paint(r.problem); }
    if (key === "width") { const next = setSectionWidth(s, +i, v), same = next === s; s = next; return paint(same ? "עם הרוחב הזה אחד התאים יהיה צר או רחב מדי." : ""); }
    const most = key === "drawers" ? 6 : 8;
    s = { ...s, sections: s.sections.map((q, n) => (n === +i ? { ...q, [key]: key === "rails" ? +t.checked : Math.min(most, Math.max(0, Math.round(v))) } : q)) }; paint();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    // Only what changed: the rest keeps its own materials, even ones no longer in the price list.
    const before = toWardrobe(spec, shop.config), after = toWardrobe(s, shop.config);
    save(form.querySelector(".go"), Object.fromEntries(["width_mm", "height_mm", "depth_mm", "door_count", "sections"].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => [k, after[k]])));
  };
  paint();
}

function priceHtml(q, editable) {
  const off = editable ? "" : "disabled", fixed = q.quote_lines.filter((l) => l.kind !== "custom"), custom = q.quote_lines.filter((l) => l.kind === "custom");
  return `<form id="rQuote"><div class="lines">${fixed.map((l) => `<label><span>${esc(l.description)}${+l.amount !== +l.computed_amount ? ` <small>חושב: ${nis(+l.computed_amount)}</small>` : ""}</span><input type="number" min="0" step="0.01" required data-position="${l.position}" value="${+l.amount}" ${off}></label>`).join("")}</div>
    <div id="extras">${custom.map((l) => extraHtml(l.description, +l.amount, off)).join("")}</div>${editable ? '<button type="button" class="plain" id="addLine">הוספת שורה</button>' : ""}
    <div class="fields"><label>הנחה<input id="discount" type="number" min="0" step="0.01" value="${q.discount_value ? +q.discount_value : ""}" ${off}></label><label>סוג ההנחה<select id="discountType" ${off}><option value="percent">אחוזים</option><option value="amount" ${q.discount_type === "amount" ? "selected" : ""}>שקלים</option></select></label></div>
    <p class="note">העלות כוללת רווח של ${+(q.markup_rate * 100).toFixed(2)}% ומע״מ של ${+(q.vat_rate * 100).toFixed(2)}%.</p><p class="total">${nis(+q.total)}</p>
    ${editable ? '<div class="acts"><button type="submit" class="plain" id="rSave">חישוב ושמירה</button><button type="button" class="go" id="rSend">שליחת ההצעה</button></div>' : `<p class="note">${q.status === "sent" ? (q.expired ? "תוקף ההצעה נגמר." : `נשלחה, בתוקף עד ${day(q.valid_until)}.`) : ""} המחיר נעול.</p>`}</form>`;
}
const extraHtml = (text = "", amount = "", off = "") => `<div class="extra"><label>תיאור<input class="exText" required maxlength="100" value="${esc(text)}" ${off}></label><label>סכום, ₪<input class="exSum" type="number" min="0" step="0.01" required value="${amount}" ${off}></label>${off ? "" : '<button type="button" class="plain">הסרה</button>'}</div>`;

function priceForm({ quote, act }) {
  const form = $("rQuote"), path = `/workshop/quotes/${quote.id}`; let dirty = false;
  const touched = () => { dirty = true; $("rSend").disabled = true; form.querySelector(".total").textContent = "צריך לחשב מחדש"; };
  form.addEventListener("input", touched);
  $("addLine").onclick = () => { $("extras").insertAdjacentHTML("beforeend", extraHtml()); touched(); $("extras").lastElementChild.querySelector("input").focus(); };
  $("extras").onclick = (e) => { if (e.target.closest("button")) { e.target.closest(".extra").remove(); touched(); $("addLine").focus(); } };
  form.onsubmit = (e) => { e.preventDefault(); act($("rSave"), () => call("PATCH", path, { body: {
    amounts: Object.fromEntries([...form.querySelectorAll("[data-position]")].map((i) => [i.dataset.position, +i.value])),
    custom: [...form.querySelectorAll(".extra")].map((x) => ({ description: x.querySelector(".exText").value, amount: +x.querySelector(".exSum").value })),
    discount: +$("discount").value ? { type: $("discountType").value, value: +$("discount").value } : null } })); };
  $("rSend").onclick = () => { if (!dirty) act($("rSend"), () => call("POST", `${path}/send`, { body: { total: +quote.total } })); };
}

function askForm(r, sent) {
  const place = $("rStep");
  place.innerHTML = '<form class="flag"><label>השאלה ללקוח<textarea id="ask" required maxlength="1000" rows="3"></textarea></label><div class="acts"><button type="submit" class="go">פתיחת וואטסאפ</button></div></form>'; $("ask").focus();
  place.querySelector("form").onsubmit = (e) => { e.preventDefault(); whatsapp(r.phone, $("ask").value); attempt(place.querySelector(".go"), sent); };
}

function history(d) {
  const lines = d.quotes.at(-1)?.quote_lines ?? [], materials = lines.filter((l) => KINDS[l.kind]);
  const talk = d.conversations.map((c) => `${c.summary ? `<p><b>סיכום:</b> ${esc(c.summary)}</p>` : ""}${c.messages.toSorted((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((m) => `<p><b>${m.role === "agent" ? "סוכן" : "לקוח"}:</b> ${esc(m.text)}</p>`).join("")}`).join("<hr>");
  const sizes = d.measurements.at(-1), first = d.versions[0]?.design.wardrobes[0];
  return `${materials.length ? `<details><summary>רשימת חומרים</summary><table class="plainTable"><thead><tr><th scope="col">סוג</th><th scope="col">פריט</th><th scope="col">כמות</th></tr></thead><tbody>${materials.map((l) => `<tr><td>${KINDS[l.kind]}</td><td>${esc(l.description)}</td><td>${+(+l.quantity).toFixed(2)} ${l.unit === "sqm" ? "מ״ר" : "יח׳"}</td></tr>`).join("")}</tbody></table><p class="note">הכמויות במ״ר כוללות פחת.</p></details>` : ""}
    ${sizes ? `<details><summary>מדידה</summary><table class="plainTable"><thead><tr><th scope="col"></th><th scope="col">הלקוח</th><th scope="col">נמדד</th></tr></thead><tbody>${[["width_mm", "רוחב"], ["height_mm", "גובה"], ["depth_mm", "עומק"]].map(([k, t]) => `<tr><th scope="row">${t}</th><td>${first[k] / 10}</td><td>${sizes[k] / 10}</td></tr>`).join("")}</tbody></table>${sizes.note ? `<p>${esc(sizes.note)}</p>` : ""}</details>` : ""}
    ${talk ? `<details><summary>השיחה עם הסוכן</summary>${talk}</details>` : ""}
    <details><summary>היסטוריה</summary><ol class="events">${d.events.map((e) => `<li>${day(e.created_at)}: ${EVENTS[e.type] ?? e.type}${e.type === "status" ? ` ל"${STATUS[e.to_status]}"` : ""}</li>`).join("")}</ol></details>`;
}

const more = (r) => `<details><summary>פעולות נוספות</summary>
  ${r.closed_at ? "" : '<div class="acts"><button type="button" class="plain" id="rNew">קישור אישי חדש, הישן יפסיק לעבוד</button></div>'}
  ${CAN_LOSE.includes(r.status) ? `<form id="rLost" class="fields"><label>סיבת הסגירה<select id="lostWhy" required><option value="">בחירה</option>${Object.entries(LOST).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label><label>הערה, לא חובה<input id="lostNote" maxlength="500"></label><div class="acts"><button type="submit" class="plain">סגירה ללא הזמנה</button></div></form>` : ""}
  ${r.closed_at || r.status === "draft" ? '<form id="rDelete"><label class="check"><input type="checkbox" required> למחוק לצמיתות את פרטי הקשר, ההערות והשיחה</label><div class="acts"><button type="submit" class="plain">מחיקת פרטים אישיים</button></div></form>' : ""}</details>`;
