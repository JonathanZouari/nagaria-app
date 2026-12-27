import test from "node:test";
import assert from "node:assert/strict";
import { fileName, usesShareMenu, savePicture } from "./picture.js";

const blob = new Blob(["x"], { type: "image/jpeg" });
const windows = { userAgent: "Windows NT 10.0", platform: "Win32", maxTouchPoints: 10 };
const iphone = (share, canShare = () => true) => ({ userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5, canShare, share });
const failWith = (name) => async () => { throw Object.assign(new Error("test"), { name }); };

// Replaces the browser's link and timer, and collects the names of downloaded files.
function catchDownloads(t) {
  const names = [];
  globalThis.document = { createElement: () => ({ click() { names.push(this.download); } }) };
  t.after(() => { delete globalThis.document; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return names;
}

test("the file name holds width, height and depth", () => {
  assert.equal(fileName({ width: 200, height: 240, depth: 60 }), "aron-200x240x60.jpg");
});

test("only iPhone and iPad use the share menu", () => {
  assert.equal(usesShareMenu(iphone()), true);
  assert.equal(usesShareMenu({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(usesShareMenu({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(usesShareMenu({ userAgent: "Linux; Android 16", platform: "Linux armv8l", maxTouchPoints: 5 }), false);
  assert.equal(usesShareMenu(windows), false);
});

test("a computer downloads the file", async (t) => {
  const names = catchDownloads(t);
  assert.notEqual(await savePicture(blob, "a.jpg", windows), "");
  assert.deepEqual(names, ["a.jpg"]);
});

test("an iPhone shares the file and does not download it", async (t) => {
  const names = catchDownloads(t), shared = [];
  await savePicture(blob, "a.jpg", iphone(async ({ files }) => { shared.push(files[0].name); }));
  assert.deepEqual([shared, names], [["a.jpg"], []]);
});

test("closing the share menu, or a second tap while it opens, saves nothing", async (t) => {
  const names = catchDownloads(t);
  for (const name of ["AbortError", "InvalidStateError"]) assert.equal(await savePicture(blob, "a.jpg", iphone(failWith(name))), "");
  assert.deepEqual(names, []);
});

test("an iPhone downloads the file when sharing fails or is not supported", async (t) => {
  const names = catchDownloads(t);
  await savePicture(blob, "a.jpg", iphone(failWith("NotAllowedError")));
  await savePicture(blob, "b.jpg", iphone(undefined, () => false));
  assert.deepEqual(names, ["a.jpg", "b.jpg"]);
});
