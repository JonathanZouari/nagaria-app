// The scroll scene: whole -> exploded -> whole, once.
import { START } from "./model.js";
import { THREE, View, build, loadModel } from "./viewer.js";

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Scroll progress 0..1 -> how far apart the parts are.
export const explodeAt = (p) => smooth(0.06, 0.46, p) * (1 - smooth(0.62, 0.94, p));

// Doors clear the front before the drawers slide out, as in the real wardrobe.
// Where each part goes, in metres (x right, y up, z toward the viewer).
export function offset(name) {
  if (name === "door_wood" || name === "door0") return [-1.45, 0, 0.75];
  if (name === "door_mirror" || name === "door1") return [1.45, 0, 0.75];
  if (/^drawer/.test(name)) return [0, 0, 1.26 - 0.17 * (+name.match(/(\d)$/)[1] - (name.includes("_") ? 0 : 1))];
  if (/^shelf/.test(name)) return [0, 0, 0.55];
  if (/^rail/.test(name)) return [0, 0, 0.85];
  return { side_l: [-0.35, 0, 0], side_r: [0.35, 0, 0], top: [0, 0.4, 0], bottom: [0, -0.02, 0], back: [0, 0, -1], track_top: [0, 0.2, 0.9], track_bottom: [0, 0, 1] }[name] ?? [0, 0, 0];
}

const LABELS = [["door_wood", "דלת אגוז", 0, 0.35], ["door_mirror", "דלת מראה", 0, 0.35], ["drawer", "מגירות", 0, 0], ["shelf_r", "מדפים", 0, 0], ["rail", "מוט תלייה", 0, 0], ["top", "לוח עליון", 0, 0], ["back", "גב", -0.55, -0.3]];

const STEPS = [[0, "הארון סגור: דלת אגוז ודלת מראה"], [0.36, "הדלתות זזות הצידה, ורואים את הפנים"], [0.7, "המגירות, המדפים ומוט התלייה יוצאים"], [1, "כל החלקים מופרדים, עם השמות שלהם"]];

export async function startHome(stage, scroller, onStill) {
  const view = new View(stage.querySelector(".gl"));
  let model;
  try { model = await loadModel("wardrobe.glb"); }
  catch { model = rename(build(START)); }
  view.setModel(model);
  const nodes = model.children.map((o) => ({ o, base: o.position.clone(), off: new THREE.Vector3(...offset(o.name)) }));
  const spread = (e) => nodes.forEach(({ o, base, off }) => o.position.copy(base).addScaledVector(off, /^door/.test(o.name) ? smooth(0, 0.6, e) : smooth(0.35, 1, e)));
  spread(0); const closed = new THREE.Box3().setFromObject(model);
  spread(1); const open = new THREE.Box3().setFromObject(model);
  const centers = LABELS.map(([n, text, dx, dy]) => {
    const box = new THREE.Box3();
    nodes.filter(({ o }) => o.name.startsWith(n)).forEach(({ o }) => box.expandByObject(o));
    const el = document.createElement("span"); el.className = "tag"; el.textContent = text; stage.querySelector(".tags").append(el);
    return { el, at: box.getCenter(new THREE.Vector3()).add(new THREE.Vector3(dx, dy, 0)) };
  });
  const dirA = new THREE.Vector3(0.62, 0.2, 1).normalize(), dirB = new THREE.Vector3(0.24, 0.2, 1).normalize();
  const hero = stage.querySelector(".hero");
  let e = 0, A, B, wide;
  view.onResize = () => {
    wide = view.w > 860;
    A = view.fit(closed, dirA, (view.w / view.h) * (wide ? 0.52 : 1), wide ? 1.16 : 1.75);
    B = view.fit(open, dirB, view.w / view.h, wide ? 1.1 : 1.14);
  };
  view.onResize();
  view.onFrame = () => {
    spread(e);
    const dir = dirA.clone().lerp(dirB, e).normalize(), c = A.center.clone().lerp(B.center, e), d = A.dist + (B.dist - A.dist) * e;
    view.camera.position.copy(c).addScaledVector(dir, d); view.camera.lookAt(c); view.camera.updateMatrixWorld();
    const k = 1 - e; // whole wardrobe sits beside the text, or below it on a narrow window
    view.camera.setViewOffset(view.w, view.h, wide ? view.w * 0.225 * k : 0, wide ? 0 : -view.h * 0.2 * k, view.w, view.h);
  };
  const v = new THREE.Vector3();
  view.afterFrame = () => {
    const show = smooth(0.82, 1, e);
    for (const { el, at } of centers) {
      v.copy(at).project(view.camera);
      el.style.opacity = show; el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * view.w}px,${((1 - v.y) / 2) * view.h}px)`;
    }
  };
  let still = false, step = 0;
  const set = (x) => { e = x; stage.style.setProperty("--e", x); hero.inert = x > 0.3 && !(still && !wide); view.dirty = true; };
  const show = (n) => {
    step = Math.min(STEPS.length - 1, Math.max(0, n)); set(STEPS[step][0]);
    stage.querySelector("#stepText").textContent = `${step + 1} מתוך ${STEPS.length}: ${STEPS[step][1]}`;
    stage.querySelector("#stepBack").setAttribute("aria-disabled", step === 0); stage.querySelector("#stepOn").setAttribute("aria-disabled", step === STEPS.length - 1);
  };
  stage.querySelector("#stepBack").onclick = () => show(step - 1); stage.querySelector("#stepOn").onclick = () => show(step + 1);
  const read = () => { if (still) return; const r = scroller.getBoundingClientRect(); set(explodeAt(Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight))))); };
  addEventListener("scroll", read, { passive: true }); addEventListener("resize", read);
  onStill((on) => { still = on; if (on) show(0); else read(); });
  stage.classList.add("ready");
  return view;
}

// Gives the box-built fallback the same part names as the Blender model.
function rename(m) {
  const names = { door0: "door_wood", door1: "door_mirror", shelf0: "shelf_r", shelf1: "shelf_l", rail1: "rail" };
  m.children.forEach((o) => { o.name = names[o.name] ?? o.name.replace(/^drawer0_(\d)$/, (_, k) => `drawer${+k + 1}`); });
  return m;
}
