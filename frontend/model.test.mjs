// node model.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { START, T, inner, parse, apply, change, parts, price, setSectionCount, setSectionWidth, fitSections } from "./model.js";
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
ok(setSectionCount(START, 3)); ok(setSectionWidth(START, 0, 60)); assert.equal(setSectionWidth(START, 0, 60).sections[0].width, 60);
assert.equal(change(START, { type: "hinged" }, c).spec.depth, 60);
const r = apply(START, parse("רוחב 500, גובה 250"), c); assert.equal(r.spec.height, 250); assert.equal(r.spec.width, 200); assert.ok(r.problem);
for (const s of [START, wide.spec, setSectionCount(START, 4), change(START, { type: "hinged" }, c).spec, change(START, { height: 180 }, c).spec])
  for (const p of parts(s)) { assert.ok(p.size.every((v) => v > 0), p.name); assert.ok(p.pos[1] - p.size[1] / 2 >= -1e-6 && p.pos[1] + p.size[1] / 2 <= s.height / 100 + 1e-6, p.name + " leaves the wardrobe"); }
assert.ok(price(wide.spec, c).total > price(START, c).total);
// Same wardrobe as SYN-01 in the synthetic data must cost the same.
const syn = fitSections({ ...START, front: "לבן", mirror: false, sections: [1, 2].map((i) => ({ width: 1, shelves: i === 1 ? 2 : 3, drawers: i === 1 ? 4 : 0, rails: 1 })) });
assert.ok(Math.abs(price(syn, c).cost - 7455) < 25, "price drifted from the synthetic data: " + price(syn, c).cost);
console.log("ok", price(START, c).range, T);
