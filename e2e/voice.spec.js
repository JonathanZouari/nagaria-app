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
  await act("confirm_summary");
  await expect(page.locator("#send")).toBeVisible();
  await page.getByRole("button", { name: "סיום השיחה הקולית" }).click();
  expect(await page.evaluate(() => window.stopped)).toBe(1);
  await expect(page.locator("#send")).toBeVisible();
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
