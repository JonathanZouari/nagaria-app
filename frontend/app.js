import { MIRROR, START, DIMS, COLORS, parse, apply, change, doorsFor, fitSections, frontsOf, agentChange, agentState, sectionCounts, setSectionCount, setSectionWidth } from "./model.js";
import { askForCall, closeCall, colorsOf, getConfig, limitsCm, openCall, priceRange, removePhoto, saveDraft, saveMessage, submitRequest, uploadPhoto } from "./api.js";
import { startCall } from "./voice.js";
import { drawPicture, fileName, savePicture } from "./picture.js";
import { $, attempt, difference, drawing, facts, nis, personalLink, repaint, root, store, table } from "./common.js";
import { onStill } from "./access.js";
import { showQuote } from "./quote.js";
import { showWorkshop } from "./workshop.js";
let catalog = await (await fetch("catalog.json")).json(); // synthetic: only the limits, until the backend answers
getConfig().then((c) => { catalog = { ...catalog, limitsCm: limitsCm(c), colors: colorsOf(c) }; update(spec); }).catch((e) => console.error("Backend limits are not available:", e.code));

// ---- light by default, dark by button
function mode(m) { root.dataset.mode = m; $("mode").setAttribute("aria-label", m === "dark" ? "מעבר למצב בהיר" : "מעבר למצב כהה"); store.set("mode", m); }
mode(store.get("mode", "light"));
$("mode").onclick = () => mode(root.dataset.mode === "dark" ? "light" : "dark");

// ---- pages
localStorage.removeItem("nagar-cards"); // the old demo board kept contact details here
const pages = ["home", "plan", "workshop", "quote"];
function route() {
  const [name, code] = location.hash.slice(1).split("/"), at = pages.includes(name) ? name : "home";
  pages.forEach((p) => { $(p).hidden = p !== at; });
  document.querySelectorAll(".top nav a").forEach((a) => (a.hash === "#" + at ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  scrollTo(0, 0); stopMic(); if (at !== "plan") hangUp?.();
  if (at === "plan") showPlan();
  if (at === "workshop") showWorkshop(catalog);
  if (at === "quote") showQuote(code, (s) => { request.code = code; known = new Set(Object.keys(s)); update(s); past = []; $("undo").disabled = true; location.hash = "#plan"; });
}

// ---- speech to text, one microphone at a time
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function stopMic() { rec?.stop(); }
document.querySelectorAll(".mic").forEach((b) => {
  b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>';
  if (b.id === "talk") return; // the agent, below. The other one only writes down what was said.
  const form = b.closest("form"), input = form.querySelector("input"), hear = form.querySelector(".hear") ?? form.parentElement.querySelector(".hear");
  b.onclick = () => {
    if (rec) return stopMic();
    if (!SR) { hear.textContent = "אין זיהוי דיבור בדפדפן הזה. אפשר לכתוב."; return; }
    const r = new SR(); let err = "", heard = "";
    r.lang = "he-IL"; r.interimResults = true;
    r.onresult = (e) => { heard = [...e.results].map((x) => x[0].transcript).join(""); input.value = heard; };
    r.onerror = (e) => { err = e.error; };
    r.onend = () => {
      rec = null; b.setAttribute("aria-pressed", false);
      hear.textContent = { "not-allowed": "אין גישה למיקרופון. אפשר לכתוב.", "service-not-allowed": "אין גישה למיקרופון. אפשר לכתוב.", "no-speech": "לא נשמע דיבור. נסו שוב.", network: "אין חיבור לשירות התמלול." }[err] ?? "";
    };
    try { r.start(); rec = r; b.setAttribute("aria-pressed", true); hear.textContent = "מקשיב…"; } catch { hear.textContent = "המיקרופון לא נפתח. אפשר לכתוב."; }
  };
});
$("wave").innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="animation-delay:${-((i * 37) % 70) / 100}s;height:${18 + ((i * 23) % 40)}%"></i>`).join("");

// ---- planning
let spec = change(fitSections(store.get("spec", START)), {}, catalog).spec, known = new Set(store.get("known", [])), pending = "", view = null, lib = null, sec = 0, peek = false;
const say = (text, me = false) => { const p = document.createElement("p"); p.textContent = text; if (me) p.className = "me"; $("log").append(p); $("log").scrollTop = 1e6; return p; };
function nextQuestion() {
  queueMicrotask(paintReady);
  pending = ["width", "height", "depth"].find((k) => !known.has(k)) ?? "";
  if (pending) return `מה ה${DIMS[pending]}?`;
  if (!known.has("drawers")) return "כמה מגירות תרצו?";
  return "יש לי את כל המידות. אפשר לשנות עוד משהו, או לעבור לסיכום.";
}
const READY = { width: ["160", "200", "240", "300"], height: ["200", "220", "240", "260"], depth: ["45", "60", "65"], drawers: ["בלי מגירות", "2", "4", "6"] };
function paintReady() {
  const q = pending || (known.has("drawers") ? "" : "drawers"), [low, high] = catalog.limitsCm[spec.type][q] ?? [0, Infinity];
  const answers = q ? READY[q].filter((t) => !DIMS[q] || (+t >= low && +t <= high)) : [];
  $("ready").innerHTML = !q || call ? "" : `<span>${DIMS[q] ? `מה ה${DIMS[q]}?` : "כמה מגירות?"}</span>${[...answers, "לא בטוחים"].map((t) => `<button type="button">${t}</button>`).join("")}`;
}
$("ready").onclick = (e) => {
  const t = e.target.closest("button")?.textContent; if (!t) return;
  if (t === "בלי מגירות") { say(t, true); known.add("drawers"); update({ ...spec, sections: spec.sections.map((q) => ({ ...q, drawers: 0 })) }); say(`רשמתי: בלי מגירות. ${nextQuestion()}`); }
  else if (t === "לא בטוחים") {
    const q = pending || "drawers"; say(t, true); known.add(q);
    say(`${DIMS[q] ? `נשאיר בינתיים ${DIMS[q]} ${spec[q]} ס״מ` : "נשאיר בינתיים את המגירות שבציור"}. אפשר לשנות בכל רגע. ${nextQuestion()}`);
  } else hearText(t);
  queueMicrotask(() => ($("ready").querySelector("button") ?? $("finish")).focus());
};
function hearText(text) {
  say(text, true);
  if (call) { answered = true; call.type(text); keep("customer", text); return; }
  let p = parse(text, pending);
  if (p.handoff) {
    say({ call: "אעביר את הבקשה לנגר, כדי שיחזור אליכם. לחצו על הסיכום והשאירו פרטים.", unsupported: "כרגע אפשר לתכנן כאן ארונות הזזה ופתיחה. את הבקשה הזו אעביר לנגר.", discount: "אני לא יכול לאשר הנחה. אצרף את הבקשה, והנגר יחזור אליכם." }[p.handoff]); return;
  }
  const only = text.trim().match(/^\d$/); if (!pending && !known.has("drawers") && only) p = { drawers: +only[0] };
  const r = apply(spec, p, catalog);
  Object.keys(p).forEach((k) => { if (!(k in DIMS) || r.spec[k] === p[k]) known.add(k); });
  Object.keys(p).filter((k) => r.spec[k] === p[k]).forEach(forget);
  update(r.spec);
  // A colour that was just replaced is not reported as recorded.
  const lost = { [`חזית ${p.front}`]: spec.front !== r.spec.front, [`גוף ${p.body}`]: spec.body !== r.spec.body, "דלת מראה": spec.mirror !== r.spec.mirror };
  const kept = r.done.filter((t) => !lost[t]);
  if (r.done.length && !kept.length && !r.problem) return say(nextQuestion());
  say([kept.length ? `רשמתי: ${kept.join(", ")}.` : r.problem ? "" : "לא הצלחתי להבין. אפשר לומר למשל: רוחב שני מטר.", r.problem, nextQuestion()].filter(Boolean).join(" "));
}
let past = [], errors = {};
function update(wanted, byAgent = false) {
  const s = sold(wanted);
  if (JSON.stringify(wanted) !== JSON.stringify(spec)) past = [...past.slice(-19), spec];
  $("undo").disabled = !past.length;
  if (!byAgent) $("changed").textContent = difference(spec, s);
  const same = (k) => (k in DIMS ? s[k] === spec[k] && s.type === spec.type : JSON.stringify(s.sections) === JSON.stringify(spec.sections));
  errors = Object.fromEntries(Object.entries(errors).filter(([k]) => same(k))); // a refused value waits until it is corrected
  spec = s; store.set("spec", s); store.set("known", [...known]); sec = Math.min(sec, s.sections.length - 1); paintControls(); paintView();
  if (s !== wanted) say(`הצבע הזה כבר לא נמכר, ולכן החלפנו אותו. עכשיו: ${facts(s).split(". ")[1]}.`);
  if (!call) nextQuestion();
  if (!byAgent) tellAgent();
  if (summaryOf && $("dlg").open && summaryOf !== s) openSummary(); // what is confirmed is always what is shown
}
$("undo").onclick = () => { const before = past.at(-1); past = past.slice(0, -1); const rest = past; update(before); past = rest; $("undo").disabled = !past.length; say(`השינוי בוטל. ${$("changed").textContent || $("sum").textContent}.`); if ($("undo").disabled) $("planText").focus(); };

const offered = (category, colors) => colors.filter((c) => !catalog.colors || catalog.colors[category].includes(c));
// A colour the workshop stopped selling is replaced by one it sells, wherever it came from.
function sold(s) {
  const colors = offered("front", Object.keys(COLORS)), bodies = offered("body", ["לבן", "אלון", "אגוז"]);
  if (!colors.length || !bodies.length) return s;
  const front = colors.includes(s.front) ? s.front : colors[0], body = bodies.includes(s.body) ? s.body : bodies[0], mirror = s.mirror && offered("front", [MIRROR]).length > 0;
  const fronts = s.fronts?.map((f) => (offered("front", [f]).length ? f : front)) ?? null;
  // While each door has its own front, the shared one is not on the screen and changes nothing.
  const shown = body !== s.body || (fronts ? String(fronts) !== String(s.fronts) : front !== s.front || mirror !== !!s.mirror);
  return shown ? { ...s, front, body, mirror, fronts } : s;
}
const seg = (key, name, items) => `<div class="seg" data-key="${key}" role="group" aria-label="${name}">${items.map(([v, t, on, c]) => `<button type="button" data-v="${v}" aria-pressed="${!!on}" ${c ? `class="sw" style="--c:${c}"` : ""}>${t}</button>`).join("")}</div>`;
const wrong = (k) => `<p class="wrong" id="e-${k}" ${errors[k] ? "" : "hidden"}>${errors[k]?.text ?? ""}</p>`, bad = (k) => (errors[k] ? `aria-invalid="true" aria-describedby="e-${k}"` : "");
const HEX = { "לבן": "#f3f0ea", "אלון": "#d6ab77", "אגוז": "#67412a", "כחול": "#27505a" };
function paintControls() {
  const q = spec.sections[sec], d = doorsFor(spec, catalog), at = document.activeElement, inside = $("controls").contains(at), group = at?.closest("[data-key]")?.dataset.key;
  repaint($("controls"), `<div class="row">${Object.entries(DIMS).map(([k, t]) => `<div class="dim"><label for="c-${k}">${t}</label><button type="button" id="less-${k}" data-step="-5" data-of="${k}" aria-label="הקטנת ה${t} ב-5 ס״מ">−</button><input id="c-${k}" type="number" inputmode="numeric" data-dim="${k}" value="${errors[k]?.value ?? spec[k]}" ${bad(k)}><button type="button" id="more-${k}" data-step="5" data-of="${k}" aria-label="הגדלת ה${t} ב-5 ס״מ">+</button></div>${wrong(k)}`).join("")}</div>
  ${seg("type", "סוג הדלתות", [["sliding", "הזזה", spec.type === "sliding"], ["hinged", "פתיחה", spec.type === "hinged"]])}
  <div><b>דלתות</b>${seg("doors", "מספר דלתות", Array.from({ length: d.max - d.min + 1 }, (_, i) => [d.min + i, d.min + i, spec.doors === d.min + i]))}</div>
  <div><b>חזית</b>${seg("each", "חזיתות", [["", "כל הדלתות אותו דבר", !spec.fronts], ["1", "לכל דלת בנפרד", spec.fronts]])}</div>
  <div class="fronts">${spec.fronts ? `<div class="doorlist">${frontsOf(spec).map((f, i) => `<label>דלת ${i + 1} מימין<select id="d-${i}" data-door="${i}">${offered("front", [...Object.keys(COLORS), MIRROR]).map((c) => `<option ${c === f ? "selected" : ""}>${c}</option>`).join("")}</select></label>`).join("")}</div>`
    : `${seg("front", "צבע החזית", offered("front", Object.keys(COLORS)).map((c) => [c, c, spec.front === c, HEX[c]]))}${offered("front", [MIRROR]).length ? seg("mirror", "מראה", [["1", "עם דלת מראה", spec.mirror], ["", "בלי מראה", !spec.mirror]]) : ""}`}</div>
  <div><b>גוף הארון</b>${seg("body", "צבע הגוף", offered("body", ["לבן", "אלון", "אגוז"]).map((c) => [c, c, spec.body === c, HEX[c]]))}</div>
  <div><b>פרזול</b>${seg("soft", "פרזול", [["", "רגיל", !spec.soft], ["1", "טריקה שקטה", spec.soft]])}</div>
  <div><b>כמה תאים</b>${seg("count", "מספר תאים", [1, 2, 3, 4].map((n) => [n, n, spec.sections.length === n]))}${wrong("count")}</div>
  <div><b>תא לעריכה, מימין לשמאל</b>${seg("sec", "תא לעריכה", spec.sections.map((_, i) => [i, `תא ${i + 1}`, i === sec]))}</div>
  <div class="cell">${[["width", "רוחב התא"], ["drawers", "מגירות"], ["shelves", "מדפים"]].map(([k, t]) => `<label>${t}<input id="s-${k}" type="number" min="0" inputmode="numeric" data-sec="${k}" value="${(k === "width" && errors.cell?.value) || Math.round(q[k])}" ${k === "width" ? bad("cell") : ""} ${k === "width" && spec.sections.length === 1 ? "readonly" : ""}></label>`).join("")}</div>${wrong("cell")}
  ${seg("rail", "מוט תלייה", [["1", "עם מוט תלייה", q.rails], ["", "בלי מוט", !q.rails]])}`);
  if (inside && !at.isConnected) $("controls").querySelector(`[data-key="${group}"] [aria-pressed=true]`)?.focus();
}
// A refused value stays in its field with the reason next to it, and the wardrobe does not change.
function refuse(k, value, text) { errors = { ...errors, [k]: { value, text } }; say(text); paintControls(); }
const forget = (k) => { errors = Object.fromEntries(Object.entries(errors).filter(([name]) => name !== k)); };
function resize(dim, v) {
  const r = change(spec, { [dim]: v }, catalog); if (r.problem) return refuse(dim, v, r.problem);
  forget(dim); known.add(dim); update(r.spec);
}
$("controls").addEventListener("change", (e) => {
  e.target.setAttribute("value", e.target.value); // it is no longer being typed
  const { dim, sec: k, door } = e.target.dataset, v = Math.round(+e.target.value);
  if (door) { known.add("front"); return update({ ...spec, fronts: frontsOf(spec).map((f, i) => (i === +door ? e.target.value : f)) }); }
  if (dim) return resize(dim, v);
  if (k === "width" && v === Math.round(spec.sections[sec].width)) { forget("cell"); return paintControls(); }
  if (k === "width") { const next = setSectionWidth(spec, sec, v); return next === spec ? refuse("cell", v, "עם הרוחב הזה אחד התאים יהיה צר או רחב מדי. רוחב תא הוא 25 עד 120 ס״מ.") : (forget("cell"), update(next)); }
  if (k) { known.add(k); const n = Math.min(k === "drawers" ? 6 : 8, Math.max(0, v || 0)); update({ ...spec, sections: spec.sections.map((x, i) => (i === sec ? { ...x, [k]: n } : x)) }); }
});
$("controls").addEventListener("click", (e) => {
  const step = e.target.closest("[data-step]"); if (step) return resize(step.dataset.of, spec[step.dataset.of] + +step.dataset.step);
  const b = e.target.closest("[data-v]"); if (!b) return;
  const key = b.parentElement.dataset.key, v = b.dataset.v;
  if (key === "sec") { sec = +v; forget("cell"); return paintControls(); }
  if (key === "each") return update({ ...spec, fronts: v ? frontsOf(spec) : null });
  known.add(["count", "rail"].includes(key) ? "sections" : key);
  if (key === "count") {
    forget("count");
    const { min, max } = sectionCounts(spec);
    if (+v < min) return refuse("count", "", "התאים יהיו רחבים מדי. אפשר להקטין את הרוחב או לבחור יותר תאים.");
    if (+v > max) return refuse("count", "", "התאים יהיו צרים מדי. אפשר להגדיל את הרוחב או לבחור פחות תאים.");
    return update(setSectionCount(spec, +v));
  }
  if (key === "rail") return update({ ...spec, sections: spec.sections.map((x, i) => (i === sec ? { ...x, rails: v ? 1 : 0 } : x)) });
  update(change(spec, { [key]: key === "doors" ? +v : ["mirror", "soft"].includes(key) ? !!v : v }, catalog).spec);
});
// A value typed just before a click is recorded first. The field keeps the focus until then, so nothing moves under the pointer.
const panel = $("controls").closest(".panel"), typing = () => $("controls").contains(document.activeElement) && document.activeElement.matches("input");
panel.addEventListener("mousedown", (e) => { if (e.target.closest("button") && typing()) e.preventDefault(); });
panel.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b || !typing()) return;
  const before = errors, v = b.dataset.v, asked = pending;
  document.activeElement.blur(); b.focus();
  const refused = Object.keys(errors).some((k) => errors[k] !== before[k]);
  if (refused || !b.isConnected || b.dataset.v !== v || (b.closest("#ready") && pending !== asked)) { // the button no longer means what was clicked
    e.stopPropagation();
    if (b.closest("#ready") || !b.isConnected) queueMicrotask(() => { if (document.activeElement === document.body) ($("ready").querySelector("button") ?? $("finish")).focus(); });
  }
}, true);
function paintView() {
  $("sum").textContent = `${spec.type === "sliding" ? "ארון הזזה" : "ארון פתיחה"} ${spec.width} × ${spec.height} × ${spec.depth} ס״מ`;
  $("sheet").innerHTML = drawing(spec); $("cells").innerHTML = table(spec);
  if (!view) return;
  const m = lib.build(spec); m.children.forEach((g) => { if (/^door/.test(g.name)) g.visible = !peek; });
  view.setModel(m); frame();
}
function frame() {
  if (!view?.w || !view.model) return;
  const box = new lib.THREE.Box3().setFromObject(view.model), old = view.camera.position.clone().sub(view.controls.target);
  const dir = old.lengthSq() > 0.01 ? old : new lib.THREE.Vector3(0.62, 0.22, 1), f = view.fit(box, dir, undefined, 1.25);
  view.controls.target.copy(f.center); view.camera.position.copy(f.center).addScaledVector(f.dir, f.dist); view.controls.update(); view.dirty = true;
}
let greeted = false;
async function showPlan() {
  if (!greeted) say(`שלום, אני סוכן AI של הנגרייה. ${known.size ? "אפשר להמשיך מהמקום שעצרנו." : ""} ${nextQuestion()}`.replace(/ +/g, " "));
  greeted = true; paintControls(); paintView();
  if (view) return;
  try { lib ??= await import("./viewer.js"); view = new lib.View($("planGl"), { orbit: true }); view.onResize = frame; paintView(); if ($("shotRow")) $("shotRow").hidden = false; }
  catch (e) { console.error("3D view failed:", e); show2d(true); }
}
const show2d = (on) => { $("sheet").hidden = !on; $("planGl").hidden = on; ["open", "turnL", "turnR"].forEach((id) => { $(id).hidden = on; }); $("v2d").setAttribute("aria-pressed", on); $("v3d").setAttribute("aria-pressed", !on); };
$("v2d").onclick = () => show2d(true); $("v3d").onclick = () => show2d(false);
function rotate(way) {
  if (!view?.model) return;
  const { camera, controls } = view; camera.position.sub(controls.target).applyAxisAngle(new lib.THREE.Vector3(0, 1, 0), (way * Math.PI) / 8).add(controls.target); controls.update(); view.dirty = true;
}
$("turnL").onclick = () => rotate(1); $("turnR").onclick = () => rotate(-1);
$("a-ask").onclick = () => { $("accessMenu").hidePopover(); openCallback("accessibility"); };
$("open").onclick = () => { peek = !peek; $("open").setAttribute("aria-pressed", peek); paintView(); };
$("planForm").onsubmit = (e) => { e.preventDefault(); const t = $("planText").value.trim(); if (!t) return; $("planText").value = ""; hearText(t); };
$("startForm").onsubmit = (e) => {
  e.preventDefault(); stopMic();
  const text = $("startText").value.trim(), sizes = [["sW", "width"], ["sH", "height"], ["sD", "depth"]].filter(([id]) => $(id).value);
  spec = START; known = new Set(); $("log").replaceChildren(); say("שלום, אני סוכן AI של הנגרייה."); greeted = true; errors = {};
  for (const [id, k] of sizes) { const r = change(spec, { [k]: Math.round(+$(id).value) }, catalog); if (r.problem) say(r.problem); else { known.add(k); spec = r.spec; } }
  if (text) hearText(text); else { update(spec); say(nextQuestion()); }
  e.target.reset(); location.hash = "plan";
};
$("startForm").querySelector(".go").disabled = false; // off in the HTML: an earlier submit would reload the page and lose the text

// The open request. One per tab, so two tabs cannot overwrite each other's wardrobe.
const request = {
  get code() { try { return sessionStorage.getItem("nagar-code") ?? ""; } catch { return ""; } },
  set code(c) { try { sessionStorage.setItem("nagar-code", c); } catch { /* private window: a retry opens a new request */ } },
};
const remember = (c) => { request.code = c; };
// ---- the voice conversation. The agent only asks; every change goes through the same checks as a button.
let call = null, hangUp = null, conversation = "", turn = 0, noticed = false, keeping = Promise.resolve(), saving = Promise.resolve();
const STATES = { connecting: "מתחברים…", listening: "הסוכן מקשיב", thinking: "הסוכן חושב…", speaking: "הסוכן מדבר" };
function showState(name) {
  $("callState").textContent = STATES[name] ?? ""; $("talk").setAttribute("aria-pressed", !!name);
  $("talk").setAttribute("aria-label", name ? "סיום השיחה" : "שיחה קולית עם הסוכן");
  $("wave").parentElement.classList.toggle("on", name === "listening" || name === "speaking");
}
function keep(role, text, position = ++turn) {
  if (!text || !conversation) return;
  const code = request.code, line = { conversation_id: conversation, role, text: text.slice(0, 4000), position }, save = () => saveMessage(code, line);
  keeping = keeping.then(save).catch(save).catch((e) => console.error("Transcript line not saved:", e.code));
}
const stateText = () => `מצב הארון: ${JSON.stringify(agentState(spec, known))}`;
let telling = 0;
function tellAgent() { clearTimeout(telling); if (call) telling = setTimeout(() => call?.tell("הלקוח שינה בעצמו על המסך. " + stateText()), 600); }
// An open dialog covers the conversation, so the agent's words, writing and ending the call are repeated inside it.
function callPanel() {
  const p = document.createElement("div"); p.className = "incall";
  p.innerHTML = '<p class="said" role="status"></p><form class="say"><input type="text" autocomplete="off" aria-label="הודעה לסוכן" placeholder="אפשר גם לכתוב לסוכן"><button type="submit" class="send">שליחה</button></form><button type="button" class="plain">סיום השיחה הקולית</button>';
  p.querySelector(".said").textContent = $("log").querySelector("p:last-child:not(.me)")?.textContent ?? "";
  p.querySelector("form").onsubmit = (e) => { e.preventDefault(); const i = p.querySelector("input"), t = i.value.trim(); i.value = ""; if (t) hearText(t); };
  p.querySelector(".plain").onclick = () => { const box = p.closest("dialog"); hangUp?.(); box.querySelector("h2, .acts button").focus(); };
  return p;
}

const TOOLS = {
  async update_wardrobe(args) {
    const r = agentChange(spec, args, catalog);
    r.set.forEach((k) => { known.add(k); forget(k); }); if (known.has("sections")) known.add("drawers"); update(r.spec, true);
    // One save at a time, always of the newest wardrobe.
    const saved = saving = saving.then(() => saveDraft(spec, request.code, remember)).then(() => "", (e) => e.message);
    const failed = await saved;
    return { ...agentState(spec, known), problems: failed ? [...r.problems, failed] : r.problems };
  },
  show_summary() { openSummary(); return { summary: facts(spec), size: $("sum").textContent }; },
  async confirm_summary() {
    if ($("send") && $("dlg").open) return { next: "הסיכום כבר אושר. הלקוח ממלא פרטים בטופס שעל המסך" };
    if (!$("yes") || !$("dlg").open) openSummary();
    if (!answered) return { problems: ["הלקוח עוד לא אישר את הסיכום שעל המסך. הקריאו אותו, שאלו אם הכול נכון, וחכו לתשובה."] };
    const done = await $("yes").onclick();
    if (!done) return { problems: ["הסיכום השתנה. הציגו אותו שוב."] };
    if (done.error) return { problems: [done.error] };
    return { price: done.range ? `הערכה בלבד: ${done.range[0]} עד ${done.range[1]} שקלים. המחיר הסופי אחרי בדיקה ומדידה.` : "המחיר יגיע מהנגר אחרי שיבדוק את הארון.", next: "הלקוח ממלא פרטים בטופס שעל המסך" };
  },
  request_callback({ reason, summary }) { openCallback(reason, summary); return { next: "הלקוח כותב מספר טלפון בטופס שעל המסך, והנגר יחזור אליו" }; },
};
function openCallback(reason, summary) {
  const box = $("dlg"); summaryOf = null; $("shotDlg").close();
  box.innerHTML = '<h2 tabindex="-1">הנגר יחזור אליכם</h2><form id="back"><label>טלפון<input id="backTel" type="tel" required minlength="8" maxlength="20" pattern="[+]?[0-9][0-9 \\-]{7,18}" title="ספרות, רווחים ומקפים" autocomplete="tel"></label><div class="acts"><button type="submit" class="go">בקשת שיחה</button><button type="button" class="plain" id="no">חזרה לתכנון</button></div></form>';
  if (!box.open) box.showModal();
  $("no").onclick = () => box.close();
  const form = $("back");
  form.onsubmit = (e) => { e.preventDefault(); attempt(form.querySelector(".go"), async () => {
    const code = await saveDraft(spec, request.code, remember);
    await askForCall(code, { reason, phone: $("backTel").value, ...(summary && { summary: summary.slice(0, 1000) }) });
    say("הבקשה נשמרה. הנגר יחזור אליכם בטלפון.");
    if (!form.isConnected) return;
    box.innerHTML = '<h2 tabindex="-1">הבקשה נשמרה</h2><p>הנגר יחזור אליכם בטלפון.</p><div class="acts"><button type="button" class="go" id="shut">סגירה</button></div>';
    if (call) box.append(callPanel());
    box.querySelector("h2").focus(); $("shut").onclick = () => box.close();
  }); };
  if (call) box.append(callPanel());
}
async function talk() {
  const stop = new AbortController(); hangUp = () => stop.abort(new DOMException("", "AbortError"));
  showState("connecting");
  try {
    const code = await saveDraft(spec, request.code, remember);
    stop.signal.throwIfAborted();
    call = await startCall({
      signal: stop.signal,
      open: async (sdp) => { const r = await openCall(code, sdp); conversation = r.conversation_id; turn = 0; return r; },
      on: {
        state: showState,
        caption: (text) => { $("caption").textContent = text; $("caption").hidden = !text; },
        slot: () => { const p = say("", true); p.hidden = true; answered = true; return { p, at: ++turn }; },
        heard: (text, slot) => { if (!text) return; const line = slot?.p ?? say("", true); line.textContent = text; line.hidden = false; keep("customer", text, slot?.at); },
        said: (text) => { if (text) { say(text); keep("agent", text); document.querySelectorAll(".said").forEach((p) => { p.textContent = text; }); } },
        tool: (name, args) => TOOLS[name](args),
        ended: (message) => { call = null; hangUp = null; nextQuestion(); document.querySelectorAll(".incall").forEach((p) => p.remove()); showState(""); $("caption").hidden = true; if (message) say(message); closeCall(code).catch((e) => console.error("Hangup not confirmed:", e.code)); },
      },
    });
    showState("listening"); paintReady(); call.tell(stateText());
    if ($("log").querySelector(".me")) call.tell("הלקוח כבר התחיל לתכנן. בלי הצגה עצמית, רק השאלה הבאה."); else $("log").replaceChildren(); // the agent says its own hello
    call.greet();
  } catch (e) {
    hangUp = null; showState("");
    if (e.name !== "AbortError") $("callState").textContent = { NotAllowedError: "אין גישה למיקרופון. אפשר להמשיך בכתב.", NotFoundError: "לא נמצא מיקרופון. אפשר להמשיך בכתב." }[e.name] ?? e.message;
  }
}
$("talk").onclick = () => {
  if (hangUp) return hangUp(); // also while connecting
  if (noticed) return talk();
  const box = $("dlg");
  box.innerHTML = '<h2 id="noticeTitle" tabindex="-1">לפני שמדברים</h2><div id="notice"><p>תדברו עם סוכן AI, לא עם אדם.</p><p>הקול עובר ל-OpenAI, שעשויה לשמור נתונים עד 30 יום כדי למנוע שימוש לרעה.</p><p>אצלנו השיחה נשמרת כטקסט בלבד, בלי הקלטה, ונמחקת 90 יום אחרי סגירת הבקשה.</p></div><div class="acts"><button type="button" class="go" id="agree">מתחילים לדבר</button><button type="button" class="plain" id="no">ממשיכים בכתב</button></div>';
  box.showModal(); $("agree").setAttribute("aria-describedby", "notice"); $("noticeTitle").focus();
  $("no").onclick = () => { box.close(); $("planText").focus(); };
  $("agree").onclick = () => { noticed = true; box.close(); talk(); };
};
addEventListener("pagehide", () => hangUp?.());
// ---- summary, then the backend checks and saves, then the customer sends
let summaryOf = null, answered = false, typed = {}, photo = null, photoSent = false; // typed: a new summary must not lose the contact details
$("dlg").addEventListener("close", () => { summaryOf = null; });
// The picture for sharing. price is empty until the workshop approves its price list.
async function showShot(button, said, s, price) {
  button.disabled = true; said.textContent = "";
  try {
    const blob = await drawPicture(view, s, price); if (!button.isConnected || !$("dlg").open) return; // changed or closed meanwhile
    const box = $("shotDlg"), url = URL.createObjectURL(blob);
    $("shotImg").src = url; $("shotImg").alt = `הדמיה של ארון, רוחב ${s.width}, גובה ${s.height}, עומק ${s.depth} ס״מ. ${price ? `${price}, הערכה בלבד` : "המחיר יגיע מהנגר"}`;
    $("shotDone").textContent = "";
    $("shotGet").onclick = async () => { $("shotDone").textContent = await savePicture(blob, fileName(s)); };
    $("shotShut").onclick = () => box.close();
    box.onclose = () => { URL.revokeObjectURL(url); box.querySelector(".incall")?.remove(); (button.isConnected ? button : $("dlg").querySelector("h2"))?.focus(); };
    if (call) box.append(callPanel());
    box.showModal();
  } catch (e) { console.error("Picture failed:", e); said.textContent = "לא הצלחנו להכין את התמונה. נסו שוב."; button.disabled = false; button.focus(); }
  finally { button.disabled = false; }
}
function openSummary() {
  const s = spec, box = $("dlg"); summaryOf = s; answered = false; $("shotDlg").close(); // an old picture never covers a new summary
  box.innerHTML = `<h2 tabindex="-1">הכול נכון?</h2><div class="two"><div>${drawing(s)}</div><div><p>${facts(s)}</p><div id="after"><div class="acts"><button class="go" id="yes">המידות נכונות</button><button class="plain" id="no">חזרה לתיקון</button></div></div></div></div>`;
  if (!box.open) box.showModal();
  box.querySelector("h2").focus();
  $("no").onclick = () => box.close();
  $("yes").onclick = () => attempt($("yes"), async () => {
    const after = $("after"), code = await saveDraft(s, request.code, remember), range = await priceRange(code), price = range ? `${range[0].toLocaleString("he-IL")} עד ${nis(range[1])}` : "";
    if (!after.isConnected) return null; // the customer went back and opened a newer summary
    after.innerHTML = `${range ? `<p class="total" tabindex="-1">${price}</p><p>הערכה בלבד. המחיר הסופי ייקבע אחרי בדיקה ומדידה.</p>` : '<p class="total" tabindex="-1">המחיר יגיע מהנגר</p><p>הנגר יבדוק את הארון ויחזור אליכם עם הצעה.</p>'}<div class="shot" id="shotRow"><button type="button" class="plain save" id="shot" aria-haspopup="dialog">הצגת תמונה</button><span role="status" id="shotSaid"></span></div><form id="send"><label>שם<input id="who" required pattern=".*\\S.*" title="שם" maxlength="40" autocomplete="name"></label><label>טלפון<input id="tel" type="tel" required minlength="8" maxlength="20" pattern="[+]?[0-9][0-9 \\-]{7,18}" title="ספרות, רווחים ומקפים" autocomplete="tel"></label><label>עיר<input id="city" required pattern=".*\\S.*" title="שם העיר" maxlength="60" autocomplete="address-level2"></label><label>קומה<input id="floor" type="number" required min="-5" max="100"></label><label class="check"><input id="lift" type="checkbox"> יש מעלית בבניין</label><label>הערות, לא חובה<input id="notes" maxlength="1000"></label><label>תמונה של הקיר, לא חובה. רק הנגר יראה אותה<input id="wall" type="file" accept="image/*" aria-describedby="wallName"></label><p id="wallName" class="note"></p><button type="button" class="plain" id="noWall">הסרת התמונה</button><div class="acts"><button type="submit" class="go">שליחה לנגר</button></div></form>`;
    after.querySelector(".total").focus();
    $("shotRow").hidden = !view; $("shot").onclick = () => showShot($("shot"), $("shotSaid"), s, price);
    const form = $("send");
    for (const i of form.querySelectorAll("input")) if (i.id in typed) i[i.type === "checkbox" ? "checked" : "value"] = typed[i.id];
    const named = () => { $("wallName").textContent = photo ? `נבחרה תמונה: ${photo.name}` : ""; $("noWall").hidden = !photo; }; named();
    $("noWall").onclick = () => { photo = null; $("wall").value = ""; named(); $("wall").focus(); };
    form.oninput = ({ target: t }) => { if (t.type === "file") { photo = t.files[0] ?? null; return named(); } typed = { ...typed, [t.id]: t.type === "checkbox" ? t.checked : t.value }; };
    form.onsubmit = (e) => { e.preventDefault(); attempt(form.querySelector(".go"), async () => {
      if (photo) { await uploadPhoto(code, photo); photoSent = true; } else if (photoSent) { await removePhoto(code); photoSent = false; }
      await submitRequest(code, { contact_name: $("who").value, phone: $("tel").value, city: $("city").value, floor: +$("floor").value, has_elevator: $("lift").checked, customer_notes: $("notes").value });
      hangUp?.(); request.code = ""; summaryOf = null; typed = {}; photo = null; photoSent = false;
      if (!form.isConnected) return say("הבקשה הקודמת נשלחה לנגר.");
      box.innerHTML = '<h2 id="sent" tabindex="-1">הבקשה נשלחה לנגר</h2><p>הנגר יבדוק את הארון ויחזור אליכם בטלפון.</p><p>זה הקישור האישי שלכם. בו תראו את ההצעה כשתהיה מוכנה:</p><p><a id="mine"></a></p><div class="acts"><button type="button" class="plain" id="copy">העתקת הקישור</button><button type="button" class="go" id="shut">סגירה</button></div>';
      $("mine").href = $("mine").textContent = personalLink(code); $("sent").focus();
      $("copy").onclick = async () => { try { await navigator.clipboard.writeText(personalLink(code)); $("copy").textContent = "הקישור הועתק"; } catch { $("copy").textContent = "אפשר לסמן ולהעתיק את הקישור"; } }; $("shut").onclick = () => box.close();
    }); };
    return { range };
  });
  if (call) box.append(callPanel());
}
$("finish").onclick = () => {
  const k = Object.keys(errors).find((name) => name !== "count"); // a size that was refused is corrected first
  if (k) $(k === "cell" ? "s-width" : `c-${k}`).focus(); else openSummary();
};
addEventListener("hashchange", route); route();
import("./home.js").then((m) => m.startHome($("stage"), $("scroller"), onStill)).catch((e) => console.error("3D scene failed:", e));
