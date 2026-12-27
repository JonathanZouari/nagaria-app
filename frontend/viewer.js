// Three.js view of a wardrobe: loads the Blender model for the home page, or builds boxes from the spec.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { parts } from "./model.js";

const texLoader = new THREE.TextureLoader(), loads = [];
const tex = Object.fromEntries(["walnut", "oak"].map((n) => {
  let loaded; loads.push(new Promise((done) => { loaded = done; }));
  const t = texLoader.load(`${n}.jpg`, () => { dirtyAll(); loaded(); }, undefined, loaded);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8;
  return [n, t];
}));
const views = new Set();
const dirtyAll = () => views.forEach((v) => { v.dirty = true; });

const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.55, ...o });
const PAINT = { "לבן": std({ color: 0xf3f0ea }), "אלון": std({ map: tex.oak }), "אגוז": std({ map: tex.walnut }), "כחול": std({ color: 0x27505a }) };
const FIXED = { inside: PAINT["אלון"], drawer: PAINT["אלון"], gold: std({ color: 0xc99a3f, metalness: 0.9, roughness: 0.32 }), mirror: std({ color: 0xe6ecee, metalness: 1, roughness: 0.03 }) };

// Box whose wood grain runs along its longest side, matching GRAIN in export_site.py.
function woodBox([w, h, d]) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const size = [w, h, d], grain = size.indexOf(Math.max(...size));
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], nn = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs), flat = nn.indexOf(Math.max(...nn));
    const [a, b] = [0, 1, 2].filter((k) => k !== flat), v = b === grain || a !== grain ? b : a, u = v === a ? b : a;
    uv.setXY(i, c[u] + 0.13, c[v] / 2.4);
  }
  return g;
}

export function build(spec) {
  const root = new THREE.Group(), groups = {};
  for (const p of parts(spec)) {
    const g = (groups[p.group] ??= root.add(new THREE.Group()).children.at(-1));
    g.name = p.group;
    const m = new THREE.Mesh(woodBox(p.size), FIXED[p.mat] ?? PAINT[spec[p.mat]] ?? PAINT[p.mat]);
    m.position.set(...p.pos); m.castShadow = m.receiveShadow = true; g.add(m);
  }
  return root;
}

export async function loadModel(url) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return scene;
}

export class View {
  constructor(el, { orbit = false } = {}) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.VSMShadowMap;
    el.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    const sun = new THREE.DirectionalLight(0xfff1df, 2.1);
    sun.position.set(-2.2, 7, 4.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 20; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -3, near: 1, far: 16 });
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.2 }));
    this.floor.receiveShadow = true;
    this.scene.add(sun, this.floor); this.sun = sun;
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
    this.dirty = true; this.visible = true; this.onFrame = null;
    if (orbit) {
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      Object.assign(this.controls, { enablePan: false, enableZoom: false, minPolarAngle: 0.7, maxPolarAngle: 1.62, minAzimuthAngle: -1.3, maxAzimuthAngle: 1.3 });
      this.controls.addEventListener("change", () => { this.dirty = true; });
    }
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.dirty = true; }).observe(el);
    views.add(this);
    this.renderer.setAnimationLoop(() => {
      if (!this.visible || !this.dirty || !this.w) return;
      this.dirty = false; this.onFrame?.(); this.renderer.render(this.scene, this.camera); this.afterFrame?.();
    });
  }
  resize() {
    this.w = this.el.clientWidth; this.h = this.el.clientHeight;
    if (!this.w || !this.h) return;
    this.renderer.setSize(this.w, this.h); this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix();
    this.onResize?.(); this.dirty = true;
  }
  setModel(m) {
    if (this.model) { this.scene.remove(this.model); this.model.traverse((o) => o.isMesh && o.geometry.dispose()); }
    this.model = m; this.scene.add(m);
    m.traverse((o) => { if (o.isMesh && o.material.metalness === 1 && o.material.roughness < 0.1) { o.material.envMap = this.scene.environment; o.material.envMapIntensity = 2.2; } });
    this.dirty = true;
  }
  ready = Promise.all(loads); // the wood is black until its picture arrives
  // Draws the closed wardrobe from the current angle at w x h and returns a 2D copy; the screen view is restored after.
  snapshot(w, h) {
    const cam = this.camera, ratio = this.renderer.getPixelRatio(), pos = cam.position.clone(), turn = cam.quaternion.clone(), sun = this.sun.position.clone();
    const dir = pos.clone().sub(this.controls.target), hidden = this.model.children.filter((g) => /^door/.test(g.name) && !g.visible);
    if (dir.lengthSq() < 0.01) dir.set(0.62, 0.22, 1); // the 3D view was never on the screen
    const f = this.fit(new THREE.Box3().setFromObject(this.model), dir, w / h, 1.15);
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix(); cam.position.copy(f.center).addScaledVector(f.dir, f.dist); cam.lookAt(f.center);
    hidden.forEach((g) => { g.visible = true; });
    this.sun.position.set(0, 7, 2.4); // higher sun, no side angle: the shadow stays inside the picture
    this.renderer.render(this.scene, cam);
    const copy = Object.assign(document.createElement("canvas"), { width: w, height: h });
    copy.getContext("2d").drawImage(this.renderer.domElement, 0, 0); // same task as render, or the canvas is already empty
    hidden.forEach((g) => { g.visible = false; });
    cam.position.copy(pos); cam.quaternion.copy(turn); this.sun.position.copy(sun);
    this.renderer.setPixelRatio(ratio); this.resize(); this.dirty = true;
    return copy;
  }
  // Camera distance at which every corner of box fits, looking along -dir.
  fit(box, dir, aspect = this.w / this.h, margin = 1.08) {
    const c = box.getCenter(new THREE.Vector3()), d = dir.clone().normalize(), right = new THREE.Vector3(0, 1, 0).cross(d).normalize(), up = d.clone().cross(right);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), th = tv * aspect;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c), z = v.dot(d);
      dist = Math.max(dist, Math.abs(v.dot(right)) / th + z, Math.abs(v.dot(up)) / tv + z);
    }
    return { center: c, dist: dist * margin, dir: d };
  }
}
export { THREE };
