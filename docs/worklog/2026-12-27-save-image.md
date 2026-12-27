# A picture of the wardrobe to keep or share

- **Date:** 2026-12-27
- **Who:** Claude Code, Opus 5.6
- **Branch:** feat/save-image

## What and why
After confirming the sizes, the customer can open a picture of the wardrobe with its sizes and price, and download it if they want to.

## Decisions
- One button, in the summary next to the price. The picture is shown first; nothing is saved until the customer asks.
- The price comes only from the backend. Until the workshop approves its price list, the picture says that the carpenter will give the price.
- Every picture is marked as a computer image ("הדמיה"), because a forwarded picture loses the site's notes.
- The doors are always in the picture, also while the customer looks inside.
- Computers and Android download a JPEG. iPhone and iPad open the share menu, the only way a site can reach Photos.
- During a voice call the picture repeats the call controls, and a change by voice closes an old picture.

## Files changed
`frontend/picture.js` (new), `viewer.js`, `app.js`, `index.html`, `style.css`. Tests: `frontend/picture.test.mjs` and `e2e/picture.spec.js` (new), `e2e/voice.spec.js`.

## Test results
Lint, 7 logic tests, 126 backend tests and 47 browser tests pass. The backend was not changed.

- `code-review`: 9 findings, all fixed: call controls, a closed or outdated summary, a failing font, a view that was never shown, missing doors, a double tap on iPhone, a late 3D view and wood that is still loading.
- `security-review` of this change: no findings.

## What did not work
- Two copies of `workshop.spec.js` at the same time disturb each other, also on `dev`. An interrupted run can leave the local price list approved, and then `site.spec.js` fails. Run the workshop tests alone.

## Next step
Check on a real iPhone and Android phone, and how the picture looks in WhatsApp. The share menu needs HTTPS, so this waits for a deployed site.
