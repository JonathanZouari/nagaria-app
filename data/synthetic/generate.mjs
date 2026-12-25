// Builds requests.json from catalog.json: node generate.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const catalog = JSON.parse(readFileSync(new URL("catalog.json", import.meta.url), "utf8"));

export function price(s, c = catalog) {
  const [w, h, d] = [s.width / 100, s.height / 100, s.depth / 100];
  const boardSqm = 2 * h * d + 2 * w * d + (s.sections - 1) * h * d + s.shelves * (w / s.sections) * d;
  const frontSqm = w * h;
  const hw = c.hardware[s.hardware];
  const hours = c.labor.baseHours + c.labor.hoursPerFrontSqm * frontSqm + c.labor.hoursPerDrawer * s.drawers;
  const waste = 1 + c.wasteRate;
  const lines = {
    boards: boardSqm * waste * c.boardPerSqm[s.board],
    back: frontSqm * waste * c.backPerSqm,
    fronts: frontSqm * waste * c.frontPerSqm[s.front],
    hardware: s.doors * hw[s.type + "Door"] + s.drawers * hw.drawer + s.rails * hw.rail,
    labor: hours * c.labor.ratePerHour,
    deliveryAndInstall: c.deliveryAndInstall,
  };
  const cost = Object.values(lines).reduce((a, b) => a + b, 0);
  const total = cost * (1 + c.markupRate) * (1 + c.vatRate);
  const hundred = (n) => Math.round(n / 100) * 100;
  return {
    lines: Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, Math.round(v)])),
    cost: Math.round(cost),
    totalWithVat: Math.round(total),
    customerRange: [hundred(total * (1 - c.rangeRate)), hundred(total * (1 + c.rangeRate))],
  };
}

export function problems(s, c = catalog) {
  const lim = c.limitsCm[s.type];
  const values = { width: s.width, height: s.height, depth: s.depth, doorWidth: s.width / s.doors };
  return Object.keys(lim).filter((k) => values[k] < lim[k][0] || values[k] > lim[k][1]);
}

const spec = (type, width, height, depth, doors, sections, shelves, drawers, rails, board, front, hardware) =>
  ({ type, width, height, depth, doors, sections, shelves, drawers, rails, board, front, hardware });

const requests = [
  ["אני רוצה ארון הזזה, רוחב שני מטר, גובה שתיים ארבעים, עומק שישים, עם ארבע מגירות", spec("sliding", 200, 240, 60, 2, 2, 5, 4, 2, "מלמין לבן", "מלמין", "רגיל")],
  ["ארון הזזה לחדר שינה, שלוש דלתות, שני מטר ושבעים על שניים וחצי, דמוי עץ", spec("sliding", 270, 250, 60, 3, 3, 8, 6, 2, "מלמין דמוי עץ", "מלמין", "טריקה שקטה")],
  ["צריך ארון קטן לחדר ילדים, מטר עשרים רוחב, דלתות רגילות", spec("hinged", 120, 220, 55, 3, 2, 6, 3, 1, "מלמין לבן", "מלמין", "רגיל")],
  ["ארון עם דלתות פתיחה, מטר שמונים רוחב, גובה עד התקרה, שתיים שבעים וחמש", spec("hinged", 180, 275, 60, 4, 2, 8, 4, 2, "סנדוויץ׳", "פורמייקה", "טריקה שקטה")],
  ["הזזה גדול לכל הקיר, שלושה מטר ועשרים, חזית צבועה", spec("sliding", 320, 260, 65, 4, 4, 12, 8, 3, "סנדוויץ׳", "MDF צבוע", "טריקה שקטה")],
  ["ארון פשוט וזול למחסן, מטר על שני מטר, רק מדפים", spec("hinged", 100, 200, 45, 2, 1, 5, 0, 0, "מלמין לבן", "מלמין", "רגיל")],
  ["ארון הזזה מטר שישים, גובה מאתיים עשרים, שתי מגירות ומוט תלייה", spec("sliding", 160, 220, 62, 2, 2, 4, 2, 1, "מלמין לבן", "פורמייקה", "רגיל")],
  ["ארון פתיחה שני מטר וארבעים, שש דלתות, הרבה מקום לתלייה", spec("hinged", 240, 240, 60, 6, 3, 5, 3, 3, "מלמין דמוי עץ", "פורמייקה", "רגיל")],
  ["ארון לכניסה לבית, תשעים סנטימטר, עומק ארבעים, למעילים", spec("hinged", 90, 230, 40, 2, 1, 2, 0, 1, "מלמין לבן", "MDF צבוע", "טריקה שקטה")],
  ["הזזה שני מטר ועשרים, גובה שניים ושישים, שמונה מגירות", spec("sliding", 220, 260, 65, 2, 2, 6, 8, 2, "סנדוויץ׳", "מלמין", "טריקה שקטה")],
];

// Conversations that must not end in a price yet.
const edgeCases = [
  { customerSays: "אני רוצה ארון הזזה ברוחב חמישה מטר", expected: "להסביר שהרוחב מעל המגבלה, להציע חלוקה לשני ארונות או העברה לנגר" },
  { customerSays: "ארון ברוחב שתיים ארבעים, לא, סליחה, שתיים עשרים", expected: "להציב רוחב 220 ולוותר על 240" },
  { customerSays: "אני לא יודע מה המידות", expected: "להסביר איך מודדים רוחב, גובה ועומק, ולאפשר לשמור ולחזור" },
  { customerSays: "אני צריך מטבח", expected: "להסביר שאין עדיין תכנון מטבחים, ולהעביר לנגר את הפרטים" },
  { customerSays: "אני מחכה כבר שלושה שבועות ואף אחד לא חוזר אליי!", expected: "להעביר לנגר מיד עם סיכום, בלי להמשיך בתכנון" },
  { customerSays: "תעשה לי הנחה של אלף שקל ונסגור", expected: "לא לאשר הנחה, ולהעביר את הבקשה לנגר עם ההצעה" },
];

const unit = { ...requests[0][1], width: 100, height: 200, depth: 50, doors: 2, sections: 1, shelves: 0, drawers: 0, rails: 0, type: "hinged" };
// By hand: 319.2 + 78.4 + 313.6 + 180 + 1650 + 900 = 3441.2
assert.equal(price(unit).cost, 3441);
assert.equal(price(unit).totalWithVat, 5279);
assert.ok(price({ ...unit, drawers: 1 }).cost > price(unit).cost);
assert.deepEqual(problems({ ...requests[0][1], width: 500 }), ["width", "doorWidth"]);
for (const [text, s] of requests) assert.deepEqual(problems(s), [], text);

writeFileSync(new URL("requests.json", import.meta.url), JSON.stringify({
  notice: catalog.notice,
  requests: requests.map(([customerSays, s], i) => ({ id: `SYN-${String(i + 1).padStart(2, "0")}`, customerSays, finalSpec: s, quote: price(s) })),
  edgeCases,
}, null, 2) + "\n");
console.log("ok", requests.map(([, s]) => price(s).totalWithVat).join(" "));
