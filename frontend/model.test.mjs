// node model.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { limitsCm, fromWardrobe, toWardrobe } from "./api.js";
import { START, T, agentChange, agentState, inner, parse, apply, change, parts, setSectionCount, setSectionWidth, frontsOf } from "./model.js";
const c = JSON.parse(readFileSync(new URL("catalog.json", import.meta.url), "utf8"));
const cases = [
  ["ארון הזזה, רוחב שני מטר, גובה שתיים ארבעים, עומק שישים, עם ארבע מגירות", { width: 200, height: 240, depth: 60, drawers: 4, type: "sliding" }],
  ["רוחב 2 מטר 40", { width: 240 }], ["רוחב 2.4 מטר", { width: 240 }], ["רוחב 240 ס״מ", { width: 240 }],
  ["ברוחב שתיים ארבעים, לא, סליחה, שתיים עשרים", { width: 220 }],
  ["גובה שתיים שבעים וחמש", { height: 275 }], ["גובה שניים וחצי", { height: 250 }], ["גובה 2 מטר וחצי", { height: 250 }],
  ["ארון פתיחה מטר שמונים", { width: 180, type: "hinged" }], ["200 רוחב, 230 גובה", { width: 200, height: 230 }],
  ["גובה מאתיים ארבעים", { height: 240 }], ["חזית אלון בלי מראה", { front: "אלון", mirror: false }], ["אני צריך מטבח", { handoff: "unsupported" }],
  ["רוחב 200 ועומק 65", { width: 200, depth: 65 }], ["שלום", {}],
];
for (const [t, want] of cases) assert.deepEqual(parse(t), want, t);
assert.deepEqual(parse("שתיים ארבעים", "height"), { height: 240 });
const ok = (s) => assert.ok(Math.abs(s.sections.reduce((a, x) => a + x.width, 0) - inner(s)) < 0.11, "sections must fill the inside width");
ok(START);
const wide = change(START, { width: 300 }, c); ok(wide.spec); assert.equal(wide.spec.doors, 3);
assert.equal(change(START, { width: 500 }, c).spec, START); assert.ok(change(START, { width: 500 }, c).problem);
ok(setSectionCount(START, 3)); ok(setSectionWidth(START, 0, 80)); assert.equal(setSectionWidth(START, 0, 80).sections[0].width, 80); assert.equal(setSectionWidth(START, 0, 60), START);
assert.equal(change(START, { type: "hinged" }, c).spec.depth, 60);
const r = apply(START, parse("רוחב 500, גובה 250"), c); assert.equal(r.spec.height, 250); assert.equal(r.spec.width, 200); assert.ok(r.problem);
for (const s of [START, wide.spec, setSectionCount(START, 4), change(START, { type: "hinged" }, c).spec, change(START, { height: 180 }, c).spec])
  for (const p of parts(s)) { assert.ok(p.size.every((v) => v > 0), p.name); assert.ok(p.pos[1] - p.size[1] / 2 >= -1e-6 && p.pos[1] + p.size[1] / 2 <= s.height / 100 + 1e-6, p.name + " leaves the wardrobe"); }
// Every width the site allows must reach the backend with sections it accepts.
for (const type of ["sliding", "hinged"]) for (let width = c.limitsCm[type].width[0]; width <= 400; width++) {
  const { spec } = change({ ...START, type }, { width }, c), w = toWardrobe(spec, { items: [] });
  assert.equal(w.sections.reduce((a, q) => a + q.width_mm, 0) + (w.sections.length + 1) * 17, width * 10, `${type} ${width}`);
  assert.ok(w.sections.every((q) => q.width_mm >= 250 && q.width_mm <= 1200), `${type} ${width}`);
  assert.equal(w.fronts.length, w.door_count);
}
const items = [
  ...["לבן", "אגוז"].map((color) => ({ id: "body " + color, category: "body", color, thickness_mm: 17 })), { id: "back", category: "back" },
  ...["לבן", "אגוז"].map((color) => ({ id: "front " + color, category: "front", color })), { id: "mirror", category: "front", material: "מראה" },
  ...["basic", "soft"].flatMap((tier) => ["sliding_door", "hinged_door", "drawer", "rail"].map((k) => ({ id: `${k} ${tier}`, category: "hardware", hardware_kind: k, tier }))),
].map((i) => ({ ...i, active: true }));
const sent = toWardrobe({ ...START, type: "hinged", doors: 4, soft: true }, { items });
assert.deepEqual(sent.fronts.map((f) => f.item_id), ["mirror", "front אגוז", "front אגוז", "front אגוז"]); // right to left
assert.ok(parts({ ...START, doors: 4 }).find((p) => p.mat === "mirror").pos[0] > 0, "the mirror is drawn on the right");
assert.deepEqual(sent.body, { item_id: "body לבן", thickness_mm: 17 });
assert.deepEqual(sent.hardware, { door: "hinged_door soft", drawer: "drawer soft", rail: "rail soft" });
assert.equal(apply(START, parse("2.5 מגירות"), c).spec.sections[0].drawers, 3);
assert.deepEqual(limitsCm({ limits_mm: { hinged: { width: [400, 4000], door_width: [300, 600] } } }), { hinged: { width: [40, 400], doorWidth: [30, 60] } });
// The voice agent's changes.
const a = agentChange(START, { width_cm: 500, height_cm: 250, front_color: "אלון" }, c);
assert.deepEqual([a.spec.width, a.spec.height, a.spec.front, a.set, a.problems.length], [200, 250, "אלון", ["height", "front"], 1]);
const three = [{ width_cm: 60, shelves: 2, drawers: 0, rail: true }, { shelves: 9, drawers: 3, rail: false }, { shelves: 0, drawers: 0, rail: true }];
const b = agentChange(START, { width_cm: 270, sections: three }, c); ok(b.spec);
assert.deepEqual(b.problems, []); assert.equal(b.spec.sections[0].width, 60); assert.equal(b.spec.sections[1].width, b.spec.sections[2].width); assert.equal(b.spec.sections[1].shelves, 8);
assert.equal(agentChange(START, { sections: Array(9).fill(three[0]) }, c).spec, START);
assert.deepEqual(agentChange(START, { front_color: "<b>שחור", type: "x" }, c).set, []);
const narrow = agentChange(START, { sections: [{ ...three[0], width_cm: 10 }, three[1]] }, c); ok(narrow.spec); assert.equal(narrow.problems.length, 1);
assert.deepEqual(agentState(START, new Set(["width", "type"])).missing, ["height_cm", "depth_cm", "doors", "body_color", "front_color", "mirror", "soft_close", "sections"]);
const small = [{ id: "b", category: "body", color: "לבן", thickness_mm: 17 }, { id: "k", category: "back" }, { id: "w", category: "front", color: "אגוז" }, { id: "m", category: "front", material: "מראה" },
  ...["sliding_door", "drawer", "rail"].map((k) => ({ id: k, category: "hardware", hardware_kind: k, tier: "basic" }))].map((i) => ({ ...i, active: true }));
assert.deepEqual(fromWardrobe(toWardrobe(START, { items: small }), { items: small }), START);
// A discontinued material is still shown by its own name, and never chosen again.
const gone = small.map((i) => ({ ...i, active: i.id !== "w" }));
assert.equal(fromWardrobe(toWardrobe(START, { items: small }), { items: gone }).front, "אגוז");
assert.equal(toWardrobe(START, { items: gone }).fronts[1].item_id, undefined);
// Doors chosen one by one: "no mirror" changes only the mirror, and nothing is asked again.
const doors = agentChange(START, { fronts_right_to_left: ["מראה", "כחול"] }, c).spec;
assert.deepEqual(agentChange(doors, { mirror: false }, c).spec.fronts, ["אגוז", "כחול"]);
assert.ok(!agentState(doors, new Set()).missing.some((n) => ["mirror", "front_color"].includes(n)));
assert.deepEqual(frontsOf(change(doors, { width: 280, doors: 3 }, c).spec), ["מראה", "כחול", "כחול"]);
const hidden = { ...START, fronts: ["כחול", "אגוז", "מראה"] }; // the third door is gone, and its mirror with it
assert.deepEqual(change(hidden, { mirror: true }, c).spec.fronts, ["מראה", "אגוז"]);
console.log("ok", T);
