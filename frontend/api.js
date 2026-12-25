import { MIRROR, frontsOf } from "./model.js";
// The backend: it alone checks limits, computes prices and saves. Sizes there are in millimetres.
const OFFLINE = "לא הצלחנו לשמור. הארון נשאר כאן, ואפשר לנסות שוב.";

export async function call(method, path, { code, body } = {}) {
  const headers = { ...(body && { "Content-Type": body instanceof Blob ? body.type : "application/json" }), ...(code && { Authorization: `Bearer ${code}` }) };
  const reply = await fetch("/api" + path, { method, headers, body: body instanceof Blob ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(20000), keepalive: path.endsWith("/voice") && method === "DELETE" }).catch(() => null);
  if (reply?.status === 204) return null;
  const data = await reply?.json().catch(() => null);
  if (!reply?.ok || !data) throw Object.assign(new Error(data?.error?.message ?? OFFLINE), { code: data?.error?.code ?? "offline" });
  return data;
}

let config = null;
export async function getConfig(fresh = false) {
  if (fresh || !config) config = await call("GET", "/config");
  return config;
}

export const limitsCm = ({ limits_mm }) => Object.fromEntries(Object.entries(limits_mm).map(([type, limits]) =>
  [type, Object.fromEntries(Object.entries(limits).map(([k, range]) => [k.replace(/_w/, "W"), range.map((v) => v / 10)]))]));

// The colours that can be ordered now, or null when the price list is empty or unknown.
export function colorsOf({ items }) {
  const of = (category) => [...new Set(items.filter((i) => i.active && i.category === category).map((i) => (i.material === MIRROR ? MIRROR : i.color)))];
  return items.length ? { body: of("body"), front: of("front") } : null;
}

export function toWardrobe(s, { items: all }) {
  const items = all.filter((i) => i.active);
  const id = (category, fits) => items.find((i) => i.category === category && fits(i))?.id;
  const tier = s.soft ? "soft" : "basic", hardware = (kind) => id("hardware", (i) => i.hardware_kind === kind && i.tier === tier);
  const body = items.find((i) => i.category === "body" && i.color === s.body);
  const front = (name) => id("front", (i) => (name === MIRROR ? i.material === MIRROR : i.color === name));
  return {
    type: s.type, width_mm: s.width * 10, height_mm: s.height * 10, depth_mm: s.depth * 10, door_count: s.doors,
    body: { item_id: body?.id, thickness_mm: body?.thickness_mm }, back: { item_id: id("back", () => true) },
    fronts: frontsOf(s).map((name) => ({ item_id: front(name) })), // right to left
    hardware: { door: hardware(s.type + "_door"), drawer: hardware("drawer"), rail: hardware("rail") },
    sections: s.sections.map((q) => ({ width_mm: Math.round(q.width * 10), shelves: q.shelves, drawers: q.drawers, rails: q.rails })),
  };
}

// The other way: a saved wardrobe as the screens draw it.
export function fromWardrobe(w, { items }) {
  const find = (id) => items.find((i) => i.id === id), fronts = w.fronts.map((f) => find(f.item_id)), mirror = (i) => i?.material === MIRROR;
  const names = fronts.map((i) => (mirror(i) ? MIRROR : (i?.color ?? "לבן")));
  const spec = {
    type: w.type, width: w.width_mm / 10, height: w.height_mm / 10, depth: w.depth_mm / 10, doors: w.door_count,
    body: find(w.body.item_id)?.color ?? "לבן", front: fronts.find((i) => i && !mirror(i))?.color ?? "לבן",
    mirror: fronts.some(mirror), soft: find(w.hardware.door)?.tier === "soft",
    sections: w.sections.map((q) => ({ width: q.width_mm / 10, shelves: q.shelves, drawers: q.drawers, rails: q.rails })),
  };
  return names.join() === frontsOf(spec).join() ? spec : { ...spec, fronts: names };
}

// Saves the wardrobe and returns the request's code. `remember` gets a new code at once, so a failure after it does not open another request.
export async function saveDraft(spec, savedCode, remember) {
  const body = toWardrobe(spec, await getConfig());
  const save = async (code) => { await call("PATCH", "/requests/me/draft", { code, body }); return code; };
  const fresh = async () => { const { link_code } = await call("POST", "/requests"); remember(link_code); return save(link_code); };
  return savedCode
    ? save(savedCode).catch((e) => { if (["bad_link", "already_submitted"].includes(e.code)) return fresh(); throw e; })
    : fresh();
}

// The price range, or null when only the carpenter gives a price.
export const priceRange = async (code) => (await call("POST", "/requests/me/confirm", { code })).price_range;

export const openCall = (code, sdp) => call("POST", "/requests/me/voice", { code, body: { sdp, notice_shown: true } });
export const closeCall = (code) => call("DELETE", "/requests/me/voice", { code });
export const saveMessage = (code, body) => call("POST", "/requests/me/messages", { code, body });
export const askForCall = (code, body) => call("POST", "/requests/me/call", { code, body });

// Already sent means that the answer to the first try was lost: sending again then only fetches it.
const photoCall = (method, options) => call(method, "/requests/me/files", options).catch((e) => { if (e.code !== "already_submitted") throw e; });
export const removePhoto = (code) => photoCall("DELETE", { code });

// Drawn again as a smaller JPEG. That also removes the place and time that phones hide inside a photo.
export async function uploadPhoto(code, file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("לא הצלחנו לפתוח את התמונה. אפשר לבחור תמונה אחרת, או לשלוח בלי תמונה."); });
  const scale = Math.min(1, 2000 / Math.max(picture.width, picture.height)), canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale); canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  await photoCall("POST", { code, body: await new Promise((done) => { canvas.toBlob(done, "image/jpeg", 0.85); }) });
}

export async function submitRequest(code, contact) {
  try { await call("POST", "/requests/me/submit", { code, body: contact }); }
  catch (e) { if (e.code !== "already_submitted") throw e; } // the first answer was lost on the way, but it was saved
}
