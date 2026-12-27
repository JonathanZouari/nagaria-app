// A conversation with a fake OpenAI: the browser's side is real, nothing is charged.
import { expect, test } from "@playwright/test";

const wide = { type: "function_call", status: "completed", name: "update_wardrobe", call_id: "c1", arguments: JSON.stringify({ width_cm: 240, height_cm: 500 }) };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.sent = []; window.stopped = 0;
    navigator.mediaDevices.getUserMedia = async () => { if (window.noMic) throw new DOMException("", "NotAllowedError"); return { getTracks: () => [{ stop: () => window.stopped++ }] }; };
    window.RTCPeerConnection = class {
      createDataChannel() { window.channel = { readyState: "open", send: (m) => window.sent.push(JSON.parse(m)) }; return window.channel; }
      addTrack() {}
      async createOffer() { return { type: "offer", sdp: "v=0" }; }
      async setLocalDescription(d) { this.localDescription = d; }
      async setRemoteDescription() { setTimeout(() => window.channel.onopen(), 10); }
      close() {}
    };
    window.hear = (e) => window.channel.onmessage({ data: JSON.stringify(e) });
  });
  const answer = (json) => (route) => route.fulfill({ json });
  await page.route("**/api/requests", answer({ link_code: "x" }));
  await page.route("**/api/requests/me/*", answer({}));
  await page.route("**/api/requests/me/voice", (route) => (route.request().method() === "DELETE" ? route.fulfill({ status: 204 }) : route.fulfill({ json: { sdp: "v=0", conversation_id: "k", max_seconds: 600 } })));
  await page.route("**/api/requests/me/confirm", answer({ price_range: null }));
});

async function start(page) {
  await page.goto("/#plan");
  await page.getByRole("button", { name: "שיחה קולית עם הסוכן" }).click();
  await page.getByRole("button", { name: "מתחילים לדבר" }).click();
  await expect(page.locator("#callState")).toHaveText("הסוכן מקשיב");
}

test("the microphone opens only after the privacy notice", async ({ page }) => {
  await page.goto("/#plan");
  await page.getByRole("button", { name: "שיחה קולית עם הסוכן" }).click();
  await expect(page.locator("#dlg")).toContainText("סוכן AI");
  await page.getByRole("button", { name: "ממשיכים בכתב" }).click();
  await expect(page.locator("#planText")).toBeFocused();
  expect(await page.evaluate(() => window.sent)).toEqual([]);
});

test("what the agent hears changes the wardrobe, and can be undone", async ({ page }) => {
  await start(page);
  await page.evaluate((call) => {
    window.hear({ type: "input_audio_buffer.committed", item_id: "i1" });
    window.hear({ type: "response.done", response: { status: "completed", output: [call] } });
    window.hear({ type: "conversation.item.input_audio_transcription.completed", item_id: "i1", transcript: "רוחב שתיים ארבעים" });
    window.hear({ type: "response.output_audio_transcript.done", transcript: "רשמתי רוחב 240." });
  }, wide);
  await expect(page.locator("#sum")).toContainText("240 × 240 × 60");
  await expect(page.locator("#log .me")).toHaveText("רוחב שתיים ארבעים");
  await expect(page.locator("#log")).toContainText("רשמתי רוחב 240.");
  const output = await page.waitForFunction(() => window.sent.find((e) => e.item?.type === "function_call_output")?.item);
  const { call_id, output: text } = await output.jsonValue();
  expect(call_id).toBe("c1");
  expect(JSON.parse(text).wardrobe.width_cm).toBe(240);
  expect(JSON.parse(text).problems).toHaveLength(1); // 500 high was refused
  expect(await page.evaluate(() => window.sent.at(-1).type)).toBe("response.create");
  await page.getByRole("button", { name: "ביטול השינוי האחרון" }).click();
  await expect(page.locator("#sum")).toContainText("200 × 240 × 60");
});

test("an interrupted action is not carried out", async ({ page }) => {
  await start(page);
  await page.evaluate((call) => window.hear({ type: "response.done", response: { status: "cancelled", output: [{ ...call, status: "incomplete" }] } }), wide);
  await expect(page.locator("#sum")).toContainText("200 × 240 × 60");
});

test("the agent shows the summary, and only then the contact form", async ({ page }) => {
  await start(page);
  const act = (name) => page.evaluate((n) => window.hear({ type: "response.done", response: { status: "completed", output: [{ type: "function_call", status: "completed", name: n, call_id: n, arguments: "{}" }] } }), name);
  await act("show_summary");
  await expect(page.getByRole("heading", { name: "הכול נכון?" })).toBeVisible();
  await expect(page.locator("#send")).toHaveCount(0);
  await act("confirm_summary"); // before the customer said anything
  await expect.poll(() => page.evaluate(() => window.sent.filter((e) => e.item?.type === "function_call_output").length)).toBe(2);
  await expect(page.locator("#send")).toHaveCount(0);
  await page.evaluate(() => window.hear({ type: "input_audio_buffer.committed", item_id: "i2" }));
  await act("confirm_summary");
  await expect(page.locator("#send")).toBeVisible();
  await page.locator("#who").fill("לקוח לדוגמה");
  // A change by voice takes the customer back to a new summary, and keeps what was typed.
  await page.evaluate((call) => window.hear({ type: "response.done", response: { status: "completed", output: [call] } }), wide);
  await expect(page.locator("#send")).toHaveCount(0);
  await expect(page.locator("#dlg svg").first()).toContainText("240");
  await page.getByRole("button", { name: "המידות נכונות" }).click();
  await expect(page.locator("#who")).toHaveValue("לקוח לדוגמה");
  await page.getByRole("button", { name: "סיום השיחה הקולית" }).click();
  expect(await page.evaluate(() => window.stopped)).toBe(1);
  await expect(page.locator("#send")).toBeVisible();
});

test("the picture keeps the call in reach, and a change by voice closes it", async ({ page }) => {
  await start(page);
  await page.locator("#finish").click();
  const show = async () => {
    await page.getByRole("button", { name: "המידות נכונות" }).click();
    await page.getByRole("button", { name: "הצגת תמונה" }).click();
    await expect(page.locator("#shotDlg")).toBeVisible();
  };
  await show();
  await page.evaluate(() => window.hear({ type: "response.output_audio_transcript.done", transcript: "יפה מאוד." }));
  await expect(page.locator("#shotDlg .said")).toHaveText("יפה מאוד.");
  await page.evaluate((call) => window.hear({ type: "response.done", response: { status: "completed", output: [call] } }), wide);
  await expect(page.locator("#shotDlg")).toBeHidden();
  await expect(page.locator("#dlg svg").first()).toContainText("240");
  await show();
  await expect(page.locator("#shotImg")).toHaveAttribute("alt", /רוחב 240/);
  await page.locator("#shotDlg").getByRole("button", { name: "סיום השיחה הקולית" }).click();
  expect(await page.evaluate(() => window.stopped)).toBe(1);
  await expect(page.locator(".incall")).toHaveCount(0);
  await expect(page.locator("#shotGet")).toBeFocused();
});

test("leaving while it connects closes the microphone", async ({ page }) => {
  let release; const held = new Promise((r) => { release = r; });
  await page.route("**/api/requests/me/voice", async (route) => { await held; await route.fulfill({ json: { sdp: "v=0", conversation_id: "k", max_seconds: 600 } }).catch(() => {}); });
  await page.goto("/#plan");
  await page.getByRole("button", { name: "שיחה קולית עם הסוכן" }).click();
  await page.getByRole("button", { name: "מתחילים לדבר" }).click();
  await expect(page.locator("#callState")).toHaveText("מתחברים…");
  await page.waitForFunction(() => window.channel);
  await page.evaluate(() => { location.hash = "#home"; });
  await expect.poll(() => page.evaluate(() => window.stopped)).toBe(1);
  release();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.sent)).toEqual([]);
});

test("a typed message waits until the agent finished its answer", async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.hear({ type: "response.created" }));
  await page.locator("#planText").fill("עומק שישים");
  await page.locator("#planText").press("Enter");
  const asked = () => page.evaluate(() => window.sent.filter((e) => e.type === "response.create").length);
  expect(await asked()).toBe(1); // only the greeting
  await page.evaluate(() => window.hear({ type: "response.done", response: { status: "completed", output: [] } }));
  expect(await asked()).toBe(2);
});

test("without a microphone the customer can go on in writing", async ({ page }) => {
  await page.addInitScript(() => { window.noMic = true; });
  await page.goto("/#plan");
  await page.getByRole("button", { name: "שיחה קולית עם הסוכן" }).click();
  await page.getByRole("button", { name: "מתחילים לדבר" }).click();
  await expect(page.locator("#callState")).toHaveText("אין גישה למיקרופון. אפשר להמשיך בכתב.");
  await page.locator("#planText").fill("גובה שתיים שלושים");
  await page.locator("#planText").press("Enter");
  await expect(page.locator("#sum")).toContainText("200 × 230 × 60");
});
