// Pure wardrobe logic: no DOM, no Three.js. Sizes in cm. Sections run right to left, as seen from the front.
export const T = 1.7;
export const COLORS = { "לבן": "מלמין לבן", "אלון": "מלמין דמוי עץ", "אגוז": "מלמין דמוי עץ", "כחול": "מלמין לבן" };
export const DIMS = { width: "רוחב", height: "גובה", depth: "עומק" };

export const START = {
  type: "sliding", width: 200, height: 240, depth: 60, doors: 2, body: "לבן", front: "אגוז", mirror: true, soft: false,
  sections: [{ width: 88.6, shelves: 4, drawers: 4, rails: 0 }, { width: 106.3, shelves: 1, drawers: 0, rails: 1 }],
};

const round1 = (n) => Math.round(n * 10) / 10;
export const inner = (s, n = s.sections.length) => s.width - (n + 1) * T;

// Keeps the section widths adding up to the inside width after any change.
export function fitSections(s) {
  const sum = s.sections.reduce((a, x) => a + x.width, 0), room = inner(s);
  let used = 0;
  const sections = s.sections.map((x, i, all) => {
    const width = i === all.length - 1 ? round1(room - used) : round1((x.width / sum) * room);
    used += width;
    return { ...x, width };
  });
  return { ...s, sections };
}

export function setSectionCount(s, n) {
  const blank = { width: inner(s, n) / n, shelves: 3, drawers: 0, rails: 0 };
  const next = fitSections({ ...s, sections: Array.from({ length: n }, (_, i) => s.sections[i] ?? blank) });
  return next.sections.every(fits) ? next : fitSections({ ...next, sections: next.sections.map((x) => ({ ...x, width: 1 })) });
}

// shortcut: the section limits are written here too, until the carpenter approves them. The backend checks them again.
const SECTION = [25, 120], fits = (x) => x.width >= SECTION[0] && x.width <= SECTION[1];
export function sectionCounts(s) {
  const min = Math.ceil((s.width - T) / (SECTION[1] + T));
  return { min, max: Math.max(min, Math.floor((s.width - T) / (SECTION[0] + T))) };
}

export function setSectionWidth(s, i, width) {
  const others = inner(s) - width, sum = s.sections.reduce((a, x, k) => a + (k === i ? 0 : x.width), 0);
  if (s.sections.length < 2) return s;
  const next = fitSections({ ...s, sections: s.sections.map((x, k) => ({ ...x, width: k === i ? width : (x.width / sum) * others })) });
  return next.sections.every(fits) ? next : s;
}

export function limitProblem(s, c) {
  const lim = c.limitsCm[s.type];
  for (const k of Object.keys(DIMS)) if (s[k] < lim[k][0] || s[k] > lim[k][1]) return `${DIMS[k]} ${s[k]} ס״מ מחוץ לטווח שאפשר לתכנן כאן: ${lim[k][0]} עד ${lim[k][1]}.`;
  return "";
}

export function doorsFor(s, c) {
  const [lo, hi] = c.limitsCm[s.type].doorWidth;
  const min = Math.max(s.type === "sliding" ? 2 : 1, Math.ceil(s.width / hi)), max = Math.max(min, Math.floor(s.width / lo));
  return { min, max, doors: Math.min(max, Math.max(min, Math.round(s.doors))) };
}

export function change(s, part, c) {
  let next = { ...s, ...part };
  if (part.type && part.type !== s.type) {
    const [lo, hi] = c.limitsCm[part.type].depth;
    next = { ...next, depth: Math.min(hi, Math.max(lo, next.depth)) };
  }
  const problem = limitProblem(next, c);
  if (problem) return { spec: s, problem };
  const { min, max } = sectionCounts(next), count = Math.min(max, Math.max(min, next.sections.length));
  return { spec: setSectionCount({ ...next, doors: doorsFor(next, c).doors }, count), problem: "" };
}

// Boxes in metres, origin at floor centre, +z toward the viewer.
export function parts(s) {
  const m = 0.01, t = T * m, W = s.width * m, H = s.height * m, D = s.depth * m, P = 0.08, out = [];
  const add = (name, group, mat, x, y, z, w, h, d) => out.push({ name, group, mat, pos: [x, y, z], size: [w, h, d] });
  const midY = (H + P) / 2, bodyH = H - P;
  add("side_l", "side_l", "body", -W / 2 + t / 2, midY, 0, t, bodyH, D);
  add("side_r", "side_r", "body", W / 2 - t / 2, midY, 0, t, bodyH, D);
  add("top", "top", "body", 0, H - t / 2, 0, W - 2 * t, t, D);
  add("bottom", "bottom", "body", 0, P + t / 2, 0, W - 2 * t, t, D);
  add("plinth", "plinth", "body", 0, P / 2, -0.02, W - 0.04, P, D - 0.06);
  add("back", "back", "inside", 0, midY, -D / 2 - 0.004, W - 0.01, bodyH - 0.01, 0.008);
  let right = W / 2 - t;
  const front = D / 2 - 0.09, deep = D - 0.1, floor = P + t, ceil = H - t;
  s.sections.forEach((sec, i) => {
    const w = sec.width * m, x = right - w / 2, dh = Math.min(0.235, (ceil - floor) * 0.6 / Math.max(1, sec.drawers));
    for (let k = 0; k < sec.drawers; k++) {
      const y = floor + 0.008 + dh / 2 + k * dh, g = `drawer${i}_${k}`, bh = dh - 0.07;
      add(g, g, "drawer", x, y, front, w - 0.008, dh - 0.008, 0.018);
      add(g + "l", g, "inside", x - w / 2 + 0.022, y - 0.02, front - deep / 2 + 0.03, 0.012, bh, deep - 0.08);
      add(g + "r", g, "inside", x + w / 2 - 0.022, y - 0.02, front - deep / 2 + 0.03, 0.012, bh, deep - 0.08);
      add(g + "b", g, "inside", x, y - 0.02, front - deep + 0.07, w - 0.05, bh, 0.012);
      add(g + "f", g, "inside", x, y - dh / 2 + 0.03, front - deep / 2 + 0.03, w - 0.05, 0.008, deep - 0.08);
      add(g + "h", g, "gold", x, y + dh / 2 - 0.05, front + 0.018, Math.min(0.18, w * 0.4), 0.012, 0.016);
    }
    const low = floor + sec.drawers * dh + (sec.drawers ? 0.02 : 0);
    const shelf = (k, y) => add(`shelf${i}_${k}`, `shelf${i}`, "inside", x, y, -0.02, w - 0.002, t, deep);
    let free = sec.shelves, base = low;
    if (sec.rails) {
      if (free > 0) { shelf(0, ceil - 0.36); free--; }
      add(`rail${i}`, `rail${i}`, "gold", x, ceil - (sec.shelves ? 0.44 : 0.08), -0.02, w - 0.004, 0.026, 0.026);
      const span = Math.min(ceil - 1.45, low + 0.35 * free) - low;
      for (let k = 0; k < free; k++) shelf(k + 1, low + Math.max(0.1, span) * ((k + 1) / free));
    } else {
      const gap = (ceil - base) / (free + (sec.drawers ? 0 : 1));
      for (let k = 0; k < free; k++) shelf(k, sec.drawers ? base + 0.009 + k * gap : base + (k + 1) * gap);
    }
    right -= w;
    if (i < s.sections.length - 1) add(`divider${i}`, "divider", "inside", right - t / 2, midY, -0.02, t, bodyH - 2 * t, deep);
    right -= t;
  });
  const dw = W / s.doors, dhh = bodyH - 0.03, slide = s.type === "sliding";
  if (slide) {
    add("track_top", "track_top", "gold", 0, H - 0.014, D / 2 + 0.03, W, 0.028, 0.06);
    add("track_bottom", "track_bottom", "gold", 0, P + 0.008, D / 2 + 0.03, W, 0.016, 0.06);
  }
  for (let i = 0; i < s.doors; i++) {
    const g = `door${i}`, x = -W / 2 + dw * (i + 0.5), z = D / 2 + (slide ? 0.018 + (i % 2) * 0.026 : 0.012);
    const isMirror = s.mirror && i === s.doors - 1;
    add(g, g, isMirror ? "mirror" : "front", x, midY, z, slide ? dw + 0.025 : dw - 0.004, dhh - (slide ? 0.02 : 0), 0.018);
    const side = slide ? (i === 0 ? -1 : 1) : i % 2 ? -1 : 1;
    add(g + "h", g, "gold", x + side * (dw / 2 - 0.045), midY, z + 0.015, 0.018, slide ? 0.9 : 0.18, 0.014);
  }
  return out;
}

export function price(s, c) {
  const [w, h, d] = [s.width / 100, s.height / 100, s.depth / 100], n = s.sections.length;
  const drawers = s.sections.reduce((a, x) => a + x.drawers, 0), rails = s.sections.reduce((a, x) => a + x.rails, 0);
  const shelfSqm = s.sections.reduce((a, x) => a + x.shelves * (x.width / 100) * d, 0);
  const waste = 1 + c.wasteRate, frontSqm = w * h, mirror = s.mirror ? 1 / s.doors : 0;
  const frontRate = c.frontPerSqm[s.front === "כחול" ? "MDF צבוע" : "מלמין"], hw = c.hardware[s.soft ? "טריקה שקטה" : "רגיל"];
  const hours = c.labor.baseHours + c.labor.hoursPerFrontSqm * frontSqm + c.labor.hoursPerDrawer * drawers;
  const lines = [
    ["לוחות גוף", (2 * h * d + 2 * w * d + (n - 1) * h * d + shelfSqm) * waste * c.boardPerSqm[COLORS[s.body]]],
    ["גב", frontSqm * waste * c.backPerSqm],
    ["חזיתות", frontSqm * waste * (frontRate * (1 - mirror) + c.frontPerSqm["מראה"] * mirror)],
    ["פרזול", s.doors * hw[s.type + "Door"] + drawers * hw.drawer + rails * hw.rail],
    ["עבודה", hours * c.labor.ratePerHour],
    ["הובלה והתקנה", c.deliveryAndInstall],
  ].map(([name, v]) => [name, Math.round(v)]);
  const cost = lines.reduce((a, [, v]) => a + v, 0), total = cost * (1 + c.markupRate) * (1 + c.vatRate);
  const hundred = (v) => Math.round(v / 100) * 100;
  return { lines, cost, total: Math.round(total), range: [hundred(total * (1 - c.rangeRate)), hundred(total * (1 + c.rangeRate))] };
}

// ---- Hebrew text -> changes. shortcut: fixed patterns, replaced by the real AI agent in PRD stage 2.
const WORDS = { אחד: 1, אחת: 1, שני: 2, שתי: 2, שניים: 2, שתיים: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, שש: 6, שישה: 6, שבע: 7, שבעה: 7, שמונה: 8, תשע: 9, תשעה: 9,
  עשר: 10, עשרה: 10, עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100, מאתיים: 200, חצי: 0.5 };
const num = (w) => {
  if (/^\d+(\.\d+)?$/.test(w)) return +w;
  return WORDS[w] ?? WORDS[w.replace(/^ו/, "")];
};
const clean = (t) => t.replace(/ס["״']?מ/g, " סמ ").replace(/(\d)([א-ת])/g, "$1 $2").replace(/([,!?;:]|\.(?!\d))/g, " , ").split(/\s+/).filter(Boolean);

// Reads a length starting at words[i]; returns cm or null.
export function readLength(words, i) {
  const got = []; let metre = -1, k = i;
  for (; k < words.length; k++) {
    const w = words[k];
    if (/^ו?מטר(ים)?$/.test(w)) { if (metre >= 0) break; metre = got.length; continue; }
    if (w === "סמ" || w === "סנטימטר") { k++; break; }
    const n = num(w);
    if (n === undefined) break;
    got.push(n);
  }
  if (!got.length && metre < 0) return null;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  let cm;
  if (metre >= 0) {
    const after = got.slice(metre);
    cm = (metre ? sum(got.slice(0, metre)) : 1) * 100 + (after[0] === 0.5 ? 50 : sum(after));
  } else if (got[0] <= 5 && got.length > 1) cm = got[0] * 100 + (got[1] === 0.5 ? 50 : sum(got.slice(1)));
  else cm = got[0] <= 5 ? sum(got) * 100 : sum(got);
  return { cm: Math.round(cm), next: k };
}

export function parse(text, pending = "") {
  const words = clean(text), out = {}, has = (re) => re.test(text);
  if (has(/נציג|בן אדם|לדבר עם (מישהו|הנגר)|אף אחד לא|מחכה כבר/)) return { handoff: "call" };
  if (has(/מטבח|אמבטיה|ספרי[יה]/)) return { handoff: "unsupported" };
  if (has(/הנחה/)) return { handoff: "discount" };
  let dim = "", bare = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const d = /^[בוה]*רוחב/.test(w) ? "width" : /^[בוה]*גובה/.test(w) ? "height" : /^[בוה]*עומק/.test(w) ? "depth" : "";
    if (d) { dim = d; continue; }
    const n = num(w), next = words[i + 1] ?? "";
    if (n !== undefined && /^(מגירות|מגירה)$/.test(next)) { out.drawers = n; i++; continue; }
    if (n !== undefined && /^(מדפים|מדף)$/.test(next)) { out.shelves = n; i++; continue; }
    if (n !== undefined && /^(דלתות|דלת)$/.test(next)) { out.doors = n; i++; continue; }
    const len = n !== undefined || /^מטר/.test(w) ? readLength(words, i) : null;
    if (!len) continue;
    // "200 רוחב": the name can also come right after the number
    const after = words[len.next] ?? "", named = /^רוחב$/.test(after) ? "width" : /^גובה$/.test(after) ? "height" : /^עומק$/.test(after) ? "depth" : "";
    if (named) { out[named] = len.cm; dim = ""; i = len.next; continue; }
    if (dim) out[dim] = len.cm; else bare = len.cm;
    i = len.next - 1;
  }
  if (bare !== null && !("width" in out) && !dim) out[pending || "width"] = bare;
  if (has(/הזזה/)) out.type = "sliding"; else if (has(/פתיחה|דלתות רגילות/)) out.type = "hinged";
  const color = Object.keys(COLORS).filter((c) => text.includes(c)).pop();
  if (color) out[has(/גוף/) ? "body" : "front"] = color;
  if (has(/בלי מראה|ללא מראה/)) out.mirror = false; else if (has(/מראה/)) out.mirror = true;
  if (has(/טריקה שקטה/)) out.soft = true;
  return out;
}

// Applies parsed values; returns the new spec and what to tell the customer.
export function apply(s, p, c) {
  const done = []; let spec = s, problem = "";
  const { drawers, shelves, ...rest } = p;
  for (const [k, v] of Object.entries(rest)) {
    const r = change(spec, { [k]: v }, c);
    if (r.problem) { problem = r.problem; continue; }
    if (k === "doors" && r.spec.doors !== v) problem = `לרוחב הזה מתאימות ${r.spec.doors} דלתות.`;
    spec = r.spec;
    done.push(DIMS[k] ? `${DIMS[k]} ${v}` : { type: v === "sliding" ? "דלתות הזזה" : "דלתות פתיחה", doors: `${spec.doors} דלתות`, front: `חזית ${v}`, body: `גוף ${v}`, mirror: v ? "דלת מראה" : "בלי מראה", soft: "טריקה שקטה" }[k]);
  }
  for (const [k, v, max, name] of [["drawers", drawers, 6, "מגירות"], ["shelves", shelves, 8, "מדפים"]]) {
    if (v === undefined) continue;
    const n = Math.min(max, Math.round(v));
    let at = spec.sections.findIndex((x) => x[k] > 0); if (at < 0) at = 0;
    spec = { ...spec, sections: spec.sections.map((x, i) => (i === at ? { ...x, [k]: n } : { ...x, [k]: k === "drawers" ? 0 : x[k] })) };
    done.push(`${n} ${name}`);
    if (n < v) problem = `אפשר עד ${max} ${name} בתא אחד.`;
  }
  return { spec, done, problem };
}

// ---- the voice agent: the same wardrobe in its words, and its changes checked like any other change
const AGENT = { type: "type", width_cm: "width", height_cm: "height", depth_cm: "depth", doors: "doors", body_color: "body", front_color: "front", mirror: "mirror", soft_close: "soft", sections: "sections" };

export function agentState(s, known) {
  const wardrobe = Object.fromEntries(Object.entries(AGENT).map(([name, key]) => [name, s[key]]));
  wardrobe.sections = s.sections.map((q) => ({ width_cm: q.width, shelves: q.shelves, drawers: q.drawers, rail: !!q.rails }));
  return { wardrobe, missing: Object.keys(AGENT).filter((name) => !known.has(AGENT[name])) };
}

function agentSections(s, given) {
  const { min, max } = sectionCounts(s), n = given.length;
  if (n < min || n > max) return { spec: s, problem: `ברוחב ${s.width} ס״מ אפשר ${min === max ? min : `${min} עד ${max}`} תאים.` };
  const limit = (v, most) => Math.min(most, Math.max(0, Math.round(v) || 0));
  const sections = given.map((q) => ({ width: 1, shelves: limit(q.shelves, 8), drawers: limit(q.drawers, 6), rails: q.rail ? 1 : 0 }));
  const fixed = given.reduce((a, q) => a + (q.width_cm || 0), 0), open = given.filter((q) => !q.width_cm).length;
  const rest = open ? (inner(s, n) - fixed) / open : 0;
  const spec = fitSections({ ...s, sections: sections.map((q, i) => ({ ...q, width: given[i].width_cm || rest })) });
  if (rest >= 0 && spec.sections.every(fits)) return { spec, problem: "" };
  return { spec: fitSections({ ...s, sections }), problem: `רוחב תא צריך להיות בין ${SECTION[0]} ל-${SECTION[1]} ס״מ, ולכן התאים נשארו שווים ברוחב.` };
}

const CHOICES = { type: ["sliding", "hinged"], body: ["לבן", "אלון", "אגוז"], front: Object.keys(COLORS), mirror: [true, false], soft: [true, false] };
// Every value stands alone: one impossible size does not cancel the rest of the sentence.
export function agentChange(s, args, c) {
  const problems = [], set = []; let spec = s;
  for (const [name, key] of Object.entries(AGENT)) {
    const v = args[name];
    if (v === undefined || v === null) continue;
    if (CHOICES[key] && !CHOICES[key].includes(v)) { problems.push(`${v} לא זמין. אפשר לבחור: ${CHOICES[key].join(", ")}.`); continue; }
    if (key === "sections") {
      const r = agentSections(spec, v);
      if (r.problem) problems.push(r.problem);
      if (r.spec === spec) continue;
      spec = r.spec;
    } else {
      const r = change(spec, { [key]: DIMS[key] ? Math.round(v) : v }, c);
      if (r.problem) { problems.push(r.problem); continue; }
      if (key === "doors" && r.spec.doors !== v) problems.push(`לרוחב הזה מתאימות ${r.spec.doors} דלתות.`);
      spec = r.spec;
    }
    set.push(key);
  }
  return { spec, set, problems };
}
