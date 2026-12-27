// The customer's personal page: where the request stands, the quote, and approving it.
import { call, fromWardrobe, getConfig } from "./api.js";
import { $, attempt, day, drawing, facts, nis } from "./common.js";

const STEPS = {
  waiting_carpenter: ["הנגר בודק את הארון", "ההצעה תופיע בעמוד הזה, והנגר יעדכן אתכם."],
  approved: ["ההצעה אושרה", "הנגר יתאם איתכם מדידה."],
  measured: ["ההצעה אושרה והארון נמדד", "הנגר יעדכן כשהייצור יתחיל."],
  ready_for_production: ["הארון מוכן לייצור", "הנגר יעדכן כשהייצור יתחיל."],
  in_production: ["הארון בייצור", "הנגר יתאם איתכם התקנה כשהארון יהיה מוכן."],
  ready_to_install: ["הארון מוכן להתקנה", "הנגר יתאם איתכם מועד."],
  installed: ["הארון הותקן", "תודה שבחרתם בנו."],
  closed_lost: ["הבקשה נסגרה", "רוצים לחזור אליה? צרו קשר עם הנגר."],
};

export async function showQuote(code, resume) {
  const page = $("quote");
  page.innerHTML = '<p role="status">טוענים…</p>';
  try {
    const [mine, config] = await Promise.all([call("GET", "/requests/me", { code }), getConfig()]);
    if (mine.status === "draft") return paintDraft(page, () => resume(fromWardrobe(mine.draft.wardrobes[0], config)));
    paint(page, code, mine, config, resume);
  } catch (e) {
    page.innerHTML = '<h1>לא הצלחנו לפתוח את העמוד</h1><p id="why" role="alert"></p><div class="acts"><button type="button" class="go" id="again">לנסות שוב</button></div>';
    $("why").textContent = e.code === "offline" ? "אין חיבור לשרת. נסו שוב בעוד רגע." : e.message;
    $("again").onclick = () => showQuote(code, resume);
  }
}

function paintDraft(page, resume) {
  page.innerHTML = '<h1>הארון שלכם מחכה</h1><p>התכנון נשמר ועוד לא נשלח לנגר.</p><div class="acts"><button type="button" class="go" id="resume">להמשך התכנון</button></div>';
  $("resume").onclick = resume;
}

function paint(page, code, { status, quote, draft }, config, resume) {
  const spec = fromWardrobe(quote?.wardrobe ?? draft.wardrobes[0], config), open = status === "quote_sent" && quote?.status === "sent";
  const [title, text] = open ? [quote.expired ? "תוקף ההצעה נגמר" : "הצעת המחיר שלכם", quote.expired ? "אפשר לבקש מהנגר הצעה מעודכנת." : "בדקו את המידות והפרטים לפני שמאשרים."] : STEPS[status];
  const row = (name, value) => `<tr><th scope="row">${name}</th><td>${value}</td></tr>`;
  page.innerHTML = `<h1 tabindex="-1">${title}</h1><p>${text}</p>
    <div class="two"><div>${drawing(spec)}</div><div>
      ${quote ? `<p class="total">${nis(+quote.total)}</p><p class="note">כולל מע״מ, הובלה והתקנה.${open ? ` בתוקף עד ${day(quote.valid_until)}.` : ""}</p>` : ""}
      <table class="plainTable"><caption class="vh">פרטי הארון</caption><tbody>${row("רוחב", `${spec.width} ס״מ`)}${row("גובה", `${spec.height} ס״מ`)}${row("עומק", `${spec.depth} ס״מ`)}${quote ? row("מחיר לפני מע״מ", nis(+quote.subtotal)) + row("מע״מ", nis(+quote.vat_amount)) : ""}</tbody></table>
      <p>${facts(spec)}</p><div id="decide"></div></div></div>`;
  if (quote) {
    const print = Object.assign(document.createElement("button"), { type: "button", className: "plain noprint", textContent: "הדפסה או שמירה כ-PDF" });
    print.onclick = () => window.print(); page.append(print);
  }
  if (open) choices(quote, spec, code, resume);
}

function choices(quote, spec, code, resume) {
  const box = $("decide");
  const start = () => {
    box.innerHTML = `<div class="acts noprint">${quote.expired ? "" : '<button type="button" class="go" id="ok">אישור ההצעה</button>'}<button type="button" class="plain" id="change">${quote.expired ? "בקשת הצעה מעודכנת" : "בקשת שינוי"}</button></div>`;
    if ($("ok")) $("ok").onclick = confirm;
    $("change").onclick = change;
  };
  const send = (button, body) => attempt(button, async () => {
    await call("POST", "/requests/me/decision", { code, body: { quote_id: quote.id, ...body } });
    await showQuote(code, resume);
    $("quote").querySelector("h1").focus();
  });
  const confirm = () => {
    box.innerHTML = `<h2 tabindex="-1">מאשרים?</h2><p>ארון ${spec.width} × ${spec.height} × ${spec.depth} ס״מ, במחיר ${nis(+quote.total)} כולל מע״מ. אם במדידה יתגלה הבדל, תקבלו הצעה מעודכנת לאישור.</p><div class="acts"><button type="button" class="go" id="sure">כן, מאשרים</button><button type="button" class="plain" id="back">חזרה</button></div>`;
    box.querySelector("h2").focus(); $("back").onclick = start;
    $("sure").onclick = () => send($("sure"), { approve: true });
  };
  const change = () => {
    box.innerHTML = '<form><label>מה לשנות?<textarea id="what" required maxlength="1000" rows="4"></textarea></label><div class="acts"><button type="submit" class="go">שליחה לנגר</button><button type="button" class="plain" id="back">חזרה</button></div></form>';
    if (quote.expired) $("what").value = "אפשר לקבל הצעה מעודכנת?";
    $("what").focus(); $("back").onclick = start;
    box.querySelector("form").onsubmit = (e) => { e.preventDefault(); send(box.querySelector(".go"), { approve: false, note: $("what").value }); };
  };
  start();
}
