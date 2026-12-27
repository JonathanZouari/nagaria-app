// Picture of the wardrobe for sharing: the 3D view, the sizes and the price range, if there is one.
const W = 1600, SHOT = 1460;

export const fileName = (s) => `aron-${s.width}x${s.height}x${s.depth}.jpg`;

// iPhone and iPad: only the share menu can put a picture in Photos. iPadOS reports itself as a Mac with a touch screen.
export const usesShareMenu = (nav) => /iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);

export async function drawPicture(view, s, price) {
  // A font or a texture that fails or hangs does not stop the picture.
  const parts = [view.ready, ...[500, 700, 800].map((w) => document.fonts.load(`${w} 60px Heebo`, "א1"))];
  await Promise.race([Promise.allSettled(parts), new Promise((done) => { setTimeout(done, 5000); })]);
  const H = 1960, c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d");
  g.fillStyle = "#ebe7e1"; g.fillRect(0, 0, W, SHOT); g.drawImage(view.snapshot(W, SHOT), 0, 0);
  g.fillStyle = "#fff"; g.fillRect(0, SHOT, W, H - SHOT);
  g.direction = "rtl"; g.textAlign = "center";
  const line = (text, y, font, color) => { g.font = `${font} Heebo, Arial`; g.fillStyle = color; g.fillText(text, W / 2, SHOT + y); };
  line(s.type === "sliding" ? "ארון הזזה" : "ארון פתיחה", 110, "700 64px", "#211d1a");
  line(`רוחב ${s.width} · גובה ${s.height} · עומק ${s.depth} ס״מ`, 200, "500 56px", "#211d1a");
  line(price || "המחיר יגיע מהנגר", 330, price ? "800 100px" : "800 72px", "#5a3823");
  line(price ? "הדמיה. הערכה בלבד" : "הדמיה בלבד", 430, "700 50px", "#6b5d51");
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("The picture is empty"))), "image/jpeg", 0.92));
}

// Returns the message to show next to the button.
export async function savePicture(blob, name, nav = navigator) {
  const file = new File([blob], name, { type: blob.type });
  if (usesShareMenu(nav) && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return ""; }
    catch (e) { if (["AbortError", "InvalidStateError"].includes(e.name)) return ""; } // closed by the user, or already open; any other failure falls through to a download
  }
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return "ההורדה התחילה";
}
