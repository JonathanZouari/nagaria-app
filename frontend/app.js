import { START, T, DIMS, COLORS, parse, apply, change, doorsFor, fitSections, agentChange, agentState, parts, price, sectionCounts, setSectionCount, setSectionWidth } from "./model.js";
import { askForCall, closeCall, getConfig, limitsCm, openCall, priceRange, saveDraft, saveMessage, submitRequest } from "./api.js";
import { startCall } from "./voice.js";
const $ = (id) => document.getElementById(id), root = document.documentElement;
const esc = (t) => String(t).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`), nis = (n) => n.toLocaleString("he-IL") + " ₪";
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem("nagar-" + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem("nagar-" + k, JSON.stringify(v)); } catch { /* private window: keep working without saving */ } } };
let catalog = await (await fetch("catalog.json")).json(); // synthetic: first limits, and the workshop demo
getConfig().then((c) => { catalog = { ...catalog, limitsCm: limitsCm(c) }; }).catch((e) => console.error("Backend limits are not available:", e.code));
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
if (still) root.classList.add("still");

// ---- light by default, dark by button
function mode(m) { root.dataset.mode = m; $("mode").setAttribute("aria-label", m === "dark" ? "מעבר למצב בהיר" : "מעבר למצב כהה"); store.set("mode", m); }
mode(store.get("mode", "light"));
$("mode").onclick = () => mode(root.dataset.mode === "dark" ? "light" : "dark");

// ---- pages
const pages = ["home", "plan", "workshop"];
function route() {
  const at = pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
  pages.forEach((p) => { $(p).hidden = p !== at; });
  document.querySelectorAll(".top nav a").forEach((a) => (a.hash === "#" + at ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  scrollTo(0, 0); stopMic(); if (at !== "plan") hangUp?.();
  if (at === "plan") showPlan();
  if (at === "workshop") paintBoard();
}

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
  pending = ["width", "height", "depth"].find((k) => !known.has(k)) ?? "";
  if (pending) return `מה ה${DIMS[pending]}?`;
  if (!known.has("drawers")) return "כמה מגירות תרצו?";
  return "יש לי את כל המידות. אפשר לשנות עוד משהו, או לעבור לסיכום.";
}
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
  update(r.spec);
  say([r.done.length ? `רשמתי: ${r.done.join(", ")}.` : r.problem ? "" : "לא הצלחתי להבין. אפשר לומר למשל: רוחב שני מטר.", r.problem, nextQuestion()].filter(Boolean).join(" "));
}
let past = [];
function update(s, byAgent = false) {
  if (JSON.stringify(s) !== JSON.stringify(spec)) past = [...past.slice(-19), spec];
  $("undo").disabled = !past.length;
  spec = s; store.set("spec", s); store.set("known", [...known]); sec = Math.min(sec, s.sections.length - 1); paintControls(); paintView();
  if (!byAgent) tellAgent();
  if (summaryOf && $("dlg").open && summaryOf !== s) openSummary(); // what is confirmed is always what is shown
}
$("undo").onclick = () => { const before = past.at(-1); past = past.slice(0, -1); const rest = past; update(before); past = rest; $("undo").disabled = !past.length; say(`השינוי בוטל. עכשיו: ${$("sum").textContent}.`); if ($("undo").disabled) $("planText").focus(); };

const seg = (key, items) => `<div class="seg" data-key="${key}">${items.map(([v, t, on, c]) => `<button type="button" data-v="${v}" aria-pressed="${!!on}" ${c ? `class="sw" style="--c:${c}"` : ""}>${t}</button>`).join("")}</div>`;
const HEX = { "לבן": "#f3f0ea", "אלון": "#d6ab77", "אגוז": "#67412a", "כחול": "#27505a" };
function paintControls() {
  const q = spec.sections[sec], d = doorsFor(spec, catalog), focus = document.activeElement?.id;
  $("controls").innerHTML = `<div class="row">${Object.entries(DIMS).map(([k, t]) => `<label>${t}<input id="c-${k}" type="number" inputmode="numeric" data-dim="${k}" value="${spec[k]}"></label>`).join("")}</div>
  ${seg("type", [["sliding", "הזזה", spec.type === "sliding"], ["hinged", "פתיחה", spec.type === "hinged"]])}
  <div><b>דלתות</b>${seg("doors", Array.from({ length: d.max - d.min + 1 }, (_, i) => [d.min + i, d.min + i, spec.doors === d.min + i]))}</div>
  <div><b>חזית</b>${seg("front", Object.keys(COLORS).map((c) => [c, c, spec.front === c, HEX[c]]))}</div>
  <div>${seg("mirror", [["1", "עם דלת מראה", spec.mirror], ["", "בלי מראה", !spec.mirror]])}</div>
  <div><b>גוף הארון</b>${seg("body", ["לבן", "אלון", "אגוז"].map((c) => [c, c, spec.body === c, HEX[c]]))}</div>
  <div><b>כמה תאים</b>${seg("count", [1, 2, 3, 4].map((n) => [n, n, spec.sections.length === n]))}</div>
  <div><b>תא לעריכה, מימין לשמאל</b>${seg("sec", spec.sections.map((_, i) => [i, `תא ${i + 1}`, i === sec]))}</div>
  <div class="row">${[["width", "רוחב התא"], ["drawers", "מגירות"], ["shelves", "מדפים"]].map(([k, t]) => `<label>${t}<input id="s-${k}" type="number" min="0" inputmode="numeric" data-sec="${k}" value="${Math.round(q[k])}"></label>`).join("")}</div>
  ${seg("rail", [["1", "עם מוט תלייה", q.rails], ["", "בלי מוט", !q.rails]])}`;
  if (focus) $(focus)?.focus();
}
const tell = (problem) => { if (problem) say(problem); };
$("controls").addEventListener("change", (e) => {
  const { dim, sec: k } = e.target.dataset, v = Math.round(+e.target.value);
  if (dim) { const r = change(spec, { [dim]: v }, catalog); if (!r.problem) known.add(dim); tell(r.problem); update(r.spec); }
  else if (k === "width") { const r = setSectionWidth(spec, sec, v); if (r === spec) tell("עם הרוחב הזה אחד התאים יהיה צר או רחב מדי."); update(r); }
  else if (k) { known.add(k); const n = Math.min(k === "drawers" ? 6 : 8, Math.max(0, v || 0)); update({ ...spec, sections: spec.sections.map((x, i) => (i === sec ? { ...x, [k]: n } : x)) }); }
});
$("controls").addEventListener("click", (e) => {
  const b = e.target.closest("[data-v]"); if (!b) return;
  const key = b.parentElement.dataset.key, v = b.dataset.v;
  if (key === "sec") { sec = +v; return paintControls(); }
  known.add(["count", "rail"].includes(key) ? "sections" : key);
  if (key === "count") {
    const { min, max } = sectionCounts(spec);
    if (+v < min) return tell("התאים יהיו רחבים מדי. אפשר להקטין את הרוחב או לבחור יותר תאים.");
    if (+v > max) return tell("התאים יהיו צרים מדי. אפשר להגדיל את הרוחב או לבחור פחות תאים.");
    return update(setSectionCount(spec, +v));
  }
  if (key === "rail") return update({ ...spec, sections: spec.sections.map((x, i) => (i === sec ? { ...x, rails: v ? 1 : 0 } : x)) });
  const r = change(spec, { [key]: key === "doors" ? +v : key === "mirror" ? !!v : v }, catalog); tell(r.problem); update(r.spec);
});
function paintView() {
  $("sum").textContent = `${spec.type === "sliding" ? "ארון הזזה" : "ארון פתיחה"} ${spec.width} × ${spec.height} × ${spec.depth} ס״מ`;
  $("sheet").innerHTML = drawing(spec);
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
async function showPlan() {
  if (!$("log").children.length) say(`שלום, אני סוכן AI של הנגרייה. ${known.size ? "אפשר להמשיך מהמקום שעצרנו." : ""} ${nextQuestion()}`.replace(/ +/g, " "));
  paintControls(); paintView();
  if (view) return;
  try { lib ??= await import("./viewer.js"); view = new lib.View($("planGl"), { orbit: true }); view.onResize = frame; paintView(); }
  catch (e) { console.error("3D view failed:", e); show2d(true); }
}
const show2d = (on) => { $("sheet").hidden = !on; $("planGl").hidden = on; $("open").hidden = on; $("v2d").setAttribute("aria-pressed", on); $("v3d").setAttribute("aria-pressed", !on); };
$("v2d").onclick = () => show2d(true); $("v3d").onclick = () => show2d(false);
$("open").onclick = () => { peek = !peek; $("open").setAttribute("aria-pressed", peek); paintView(); };
$("planForm").onsubmit = (e) => { e.preventDefault(); const t = $("planText").value.trim(); if (!t) return; $("planText").value = ""; hearText(t); };
$("startForm").onsubmit = (e) => {
  e.preventDefault(); stopMic();
  const text = $("startText").value.trim(), sizes = [["sW", "width"], ["sH", "height"], ["sD", "depth"]].filter(([id]) => $(id).value);
  spec = START; known = new Set(); $("log").replaceChildren(); say("שלום, אני סוכן AI של הנגרייה.");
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
  p.querySelector(".plain").onclick = () => { hangUp?.(); $("dlg").querySelector("h2").focus(); };
  return p;
}

const TOOLS = {
  async update_wardrobe(args) {
    const r = agentChange(spec, args, catalog);
    r.set.forEach((k) => known.add(k)); if (known.has("sections")) known.add("drawers"); update(r.spec, true);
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
  const box = $("dlg"); summaryOf = null;
  box.innerHTML = '<h2 tabindex="-1">הנגר יחזור אליכם</h2><form id="back"><label>טלפון<input id="backTel" type="tel" required minlength="8" maxlength="20" pattern="[+]?[0-9][0-9 \\-]{7,18}" title="ספרות, רווחים ומקפים" autocomplete="tel"></label><div class="acts"><button type="submit" class="go">בקשת שיחה</button><button type="button" class="plain" id="no">חזרה לתכנון</button></div></form>';
  if (!box.open) box.showModal();
  $("no").onclick = () => box.close();
  const form = $("back");
  form.onsubmit = (e) => { e.preventDefault(); attempt(form.querySelector(".go"), async () => {
    const code = await saveDraft(spec, request.code, remember);
    await askForCall(code, { reason, phone: $("backTel").value, ...(summary && { summary: summary.slice(0, 1000) }) });
    if (form.isConnected) box.close();
    say("הבקשה נשמרה. הנגר יחזור אליכם בטלפון.");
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
        ended: (message) => { call = null; hangUp = null; document.querySelector(".incall")?.remove(); showState(""); $("caption").hidden = true; if (message) say(message); closeCall(code).catch((e) => console.error("Hangup not confirmed:", e.code)); },
      },
    });
    showState("listening"); call.tell(stateText());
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
const TAG = '<p class="warn">המחירים באבטיפוס סינתטיים, ואסור להציג אותם ללקוח אמיתי.</p>';
const count = (n, one, many) => (n === 0 ? "" : n === 1 ? `, ${one}` : `, ${n} ${many}`);
const facts = (s) => esc(`${s.type === "sliding" ? "הזזה" : "פתיחה"}, ${s.doors} דלתות${s.mirror ? ", אחת מראה" : ""}. חזית ${s.front}, גוף ${s.body}. ${s.sections.map((q, i) => `תא ${i + 1}: ${Math.round(q.width)} ס״מ${count(q.drawers, "מגירה אחת", "מגירות")}${count(q.shelves, "מדף אחד", "מדפים")}${q.rails ? ", מוט תלייה" : ""}`).join(". ")}.`);
let summaryOf = null, answered = false, typed = {}; // typed: a new summary must not lose the contact details
$("dlg").addEventListener("close", () => { summaryOf = null; });
function openSummary() {
  const s = spec, box = $("dlg"); summaryOf = s; answered = false;
  box.innerHTML = `<h2 tabindex="-1">הכול נכון?</h2><div class="two"><div>${drawing(s)}</div><div><p>${facts(s)}</p><div id="after"><div class="acts"><button class="go" id="yes">המידות נכונות</button><button class="plain" id="no">חזרה לתיקון</button></div></div></div></div>`;
  if (!box.open) box.showModal();
  box.querySelector("h2").focus();
  $("no").onclick = () => box.close();
  $("yes").onclick = () => attempt($("yes"), async () => {
    const after = $("after"), code = await saveDraft(s, request.code, remember), range = await priceRange(code);
    if (!after.isConnected) return null; // the customer went back and opened a newer summary
    after.innerHTML = `${range ? `<p class="total" tabindex="-1">${range[0].toLocaleString("he-IL")} עד ${nis(range[1])}</p><p>הערכה בלבד. המחיר הסופי ייקבע אחרי בדיקה ומדידה.</p>` : '<p class="total" tabindex="-1">המחיר יגיע מהנגר</p><p>הנגר יבדוק את הארון ויחזור אליכם עם הצעה.</p>'}<form id="send"><label>שם<input id="who" required pattern=".*\\S.*" title="שם" maxlength="40" autocomplete="name"></label><label>טלפון<input id="tel" type="tel" required minlength="8" maxlength="20" pattern="[+]?[0-9][0-9 \\-]{7,18}" title="ספרות, רווחים ומקפים" autocomplete="tel"></label><label>עיר<input id="city" required pattern=".*\\S.*" title="שם העיר" maxlength="60" autocomplete="address-level2"></label><label>קומה<input id="floor" type="number" required min="-5" max="100"></label><label class="check"><input id="lift" type="checkbox"> יש מעלית בבניין</label><label>הערות, לא חובה<input id="notes" maxlength="1000"></label><div class="acts"><button type="submit" class="go">שליחה לנגר</button></div></form>`;
    after.querySelector(".total").focus();
    const form = $("send");
    for (const i of form.querySelectorAll("input")) if (i.id in typed) i[i.type === "checkbox" ? "checked" : "value"] = typed[i.id];
    form.oninput = ({ target: t }) => { typed = { ...typed, [t.id]: t.type === "checkbox" ? t.checked : t.value }; };
    form.onsubmit = (e) => { e.preventDefault(); attempt(form.querySelector(".go"), async () => {
      await submitRequest(code, { contact_name: $("who").value, phone: $("tel").value, city: $("city").value, floor: +$("floor").value, has_elevator: $("lift").checked, customer_notes: $("notes").value });
      hangUp?.(); request.code = ""; summaryOf = null; typed = {};
      if (!form.isConnected) return say("הבקשה הקודמת נשלחה לנגר.");
      box.innerHTML = '<h2 id="sent" tabindex="-1">הבקשה נשלחה לנגר</h2><p>הנגר יבדוק את הארון ויחזור אליכם בטלפון.</p><div class="acts"><button type="button" class="go" id="shut">סגירה</button></div>';
      $("sent").focus(); $("shut").onclick = () => box.close();
    }); };
    return { range };
  });
  if (call) box.append(callPanel());
}
$("finish").onclick = openSummary;
// Runs a call to the backend: no double clicks, and a failure is shown next to the button so it can be tried again.
async function attempt(button, work) {
  const acts = button.closest(".acts"), note = acts.nextElementSibling ?? acts.insertAdjacentElement("afterend", Object.assign(document.createElement("p"), { className: "fail" }));
  note.setAttribute("role", "status"); note.textContent = "שומרים…"; button.disabled = true;
  try { return await work(); }
  catch (e) { note.textContent = e.message; button.disabled = false; button.focus(); return { error: e.message }; }
}

// ---- workshop board
const STAGES = ["ממתין לנגר", "הצעה נשלחה", "אושר ונמדד", "בייצור", "מוכן להתקנה"], NEXT = ["אישור ושליחת הצעה", "הלקוח אישר והמידות אומתו", "להתחיל ייצור", "הארון מוכן", ""];
const seed = () => [["SYN-01", {}, 0, 3], ["SYN-02", { width: 270, height: 250, doors: 3, front: "אלון" }, 0, 26], ["SYN-07", { width: 160, height: 220, mirror: false, front: "לבן" }, 0, 5], ["SYN-05", { width: 320, height: 260, depth: 65, doors: 4, front: "כחול", mirror: false }, 1, 30], ["SYN-04", { type: "hinged", width: 180, height: 275, doors: 4, mirror: false, front: "אלון" }, 1, 52], ["SYN-08", { type: "hinged", width: 240, doors: 6, front: "אגוז" }, 2, 96], ["SYN-10", { width: 220, height: 260, depth: 65 }, 3, 200]]
  .map(([id, part, stage, h]) => ({ id, name: "לקוח לדוגמה " + id.slice(-2), tel: "", spec: change(START, part, catalog).spec, stage, at: Date.now() - h * 36e5 }));
let list = store.get("cards", null);
if (list?.some((c) => c.tel)) { list = list.filter((c) => !c.tel); store.set("cards", list); } // an older version kept contact details here
const cards = () => (list ??= seed()), save = (c) => { list = c; store.set("cards", c); };
const ago = (t) => { const h = Math.round((Date.now() - t) / 36e5); return h < 1 ? "עכשיו" : h === 1 ? "לפני שעה" : h < 24 ? `לפני ${h} שעות` : h < 48 ? "אתמול" : `לפני ${Math.round(h / 24)} ימים`; };
const totalOf = (lines) => Math.round(lines.reduce((a, [, v]) => a + v, 0) * (1 + catalog.markupRate) * (1 + catalog.vatRate));
const linesOf = (c) => c.lines ?? price(c.spec, catalog).lines;
function paintBoard() {
  $("board").innerHTML = STAGES.map((s, i) => { const mine = cards().filter((c) => c.stage === i).sort((a, b) => a.at - b.at);
    return `<section class="col"><h2>${s}<span>${mine.length}</span></h2>${mine.map((c) => `<button type="button" class="card" data-id="${esc(c.id)}">${drawing(c.spec, false)}<b>${esc(c.name)}</b><span>${c.spec.type === "sliding" ? "הזזה" : "פתיחה"} ${c.spec.width} × ${c.spec.height}</span><span class="${i === 0 && Date.now() - c.at > 864e5 ? "late" : ""}">${ago(c.at)}</span></button>`).join("")}</section>`; }).join("");
}
$("board").onclick = (e) => {
  const id = e.target.closest(".card")?.dataset.id, c = cards().find((x) => x.id === id); if (!c) return;
  const box = $("dlg"), base = price(c.spec, catalog).lines; let lines = linesOf(c);
  box.innerHTML = `<h2>${esc(c.name)}</h2><div class="two"><div>${drawing(c.spec)}<p>${facts(c.spec)}</p>${c.tel ? `<p>טלפון: <bdi>${esc(c.tel)}</bdi></p>` : ""}</div><div><div class="lines">${lines.map(([n, v], i) => `<label>${n}<input type="number" min="0" id="l${i}" data-i="${i}" value="${v}" title="חושב: ${base[i][1]}" ${c.stage ? "disabled" : ""}></label>`).join("")}</div><p class="total" id="tot">${nis(totalOf(lines))}</p><p class="note">כולל רווח ${catalog.markupRate * 100}% ומע״מ ${catalog.vatRate * 100}%. ${c.stage ? "ההצעה נשלחה, ולכן המחיר נעול." : "אפשר לתקן כל שורה."}</p>${TAG}</div></div><div class="acts">${NEXT[c.stage] ? `<button class="go" id="fwd">${NEXT[c.stage]}</button>` : ""}<button class="plain" id="shut">סגירה</button></div>`;
  box.showModal();
  box.querySelector(".lines").oninput = (ev) => { lines = lines.map((l, i) => (i === +ev.target.dataset.i ? [l[0], Math.max(0, +ev.target.value || 0)] : l)); $("tot").textContent = nis(totalOf(lines)); };
  $("shut").onclick = () => box.close();
  if ($("fwd")) $("fwd").onclick = () => { save(cards().map((x) => (x.id === id ? { ...x, lines, stage: x.stage + 1 } : x))); box.close(); paintBoard(); };
};

addEventListener("hashchange", route); route();
import("./home.js").then((m) => m.startHome($("stage"), $("scroller"), still)).catch((e) => console.error("3D scene failed:", e));
