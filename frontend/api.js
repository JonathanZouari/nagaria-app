// The backend: it alone checks limits, computes prices and saves. Sizes there are in millimetres.
const OFFLINE = "לא הצלחנו לשמור. הארון נשאר כאן, ואפשר לנסות שוב.";

async function call(method, path, { code, body } = {}) {
  const headers = { ...(body && { "Content-Type": "application/json" }), ...(code && { Authorization: `Bearer ${code}` }) };
  const reply = await fetch("/api" + path, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) }).catch(() => null);
  const data = await reply?.json().catch(() => null);
  if (!reply?.ok || !data) throw Object.assign(new Error(data?.error?.message ?? OFFLINE), { code: data?.error?.code ?? "offline" });
  return data;
}

let config = null;
export async function getConfig() {
  config ??= await call("GET", "/config");
  return config;
}

export const limitsCm = ({ limits_mm }) => Object.fromEntries(Object.entries(limits_mm).map(([type, limits]) =>
  [type, Object.fromEntries(Object.entries(limits).map(([k, range]) => [k.replace(/_w/, "W"), range.map((v) => v / 10)]))]));

export function toWardrobe(s, { items }) {
  const id = (category, fits) => items.find((i) => i.category === category && fits(i))?.id;
  const tier = s.soft ? "soft" : "basic", hardware = (kind) => id("hardware", (i) => i.hardware_kind === kind && i.tier === tier);
  const body = items.find((i) => i.category === "body" && i.color === s.body);
  const front = id("front", (i) => i.color === s.front), mirror = id("front", (i) => i.material === "מראה");
  return {
    type: s.type, width_mm: s.width * 10, height_mm: s.height * 10, depth_mm: s.depth * 10, door_count: s.doors,
    body: { item_id: body?.id, thickness_mm: body?.thickness_mm }, back: { item_id: id("back", () => true) },
    fronts: Array.from({ length: s.doors }, (_, i) => ({ item_id: s.mirror && i === 0 ? mirror : front })), // right to left
    hardware: { door: hardware(s.type + "_door"), drawer: hardware("drawer"), rail: hardware("rail") },
    sections: s.sections.map((q) => ({ width_mm: Math.round(q.width * 10), shelves: q.shelves, drawers: q.drawers, rails: q.rails })),
  };
}

// Saves the wardrobe and returns the request's code and its price range, or null when only the carpenter gives a price.
// `remember` gets a new code at once, so a failure after it does not open another request.
export async function confirmDraft(spec, savedCode, remember) {
  const body = toWardrobe(spec, await getConfig());
  const save = async (code) => { await call("PATCH", "/requests/me/draft", { code, body }); return code; };
  const fresh = async () => { const { link_code } = await call("POST", "/requests"); remember(link_code); return save(link_code); };
  const code = savedCode
    ? await save(savedCode).catch((e) => { if (["bad_link", "already_submitted"].includes(e.code)) return fresh(); throw e; })
    : await fresh();
  return { code, range: (await call("POST", "/requests/me/confirm", { code })).price_range };
}

export async function submitRequest(code, contact) {
  try { await call("POST", "/requests/me/submit", { code, body: contact }); }
  catch (e) { if (e.code !== "already_submitted") throw e; } // the first answer was lost on the way, but it was saved
}
