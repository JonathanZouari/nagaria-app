# A photo of the wall, and a limit on opened requests

- **Date:** 2026-12-25
- **Who:** Claude Code, Opus 5.6
- **Branch:** feat/wall-photo

## What and why
The customer can add one optional photo of the wall, and the carpenter sees it with the request. One address can open up to 20 requests a day.

## Decisions
- The browser draws the photo again as a smaller JPEG. This also removes the place and time hidden in phone photos.
- The browser never reaches the storage. The backend sends the photo, and only to the workshop screen.
- A photo without a request is waiting to be deleted. Deleting personal data removes it at once, and the daily run retries what failed.
- The address is kept only as a keyed hash that changes every day.

## Files changed
`backend/app/photos.py` (new), `customer.py`, `workshop.py`, `retention.py`, `links.py`, one migration, `frontend/api.js`, `app.js`, `request.js`. Local file storage is now on in `supabase/config.toml`: run `supabase stop` and `supabase start` once.

## Test results
Backend, browser, accessibility and logic tests pass. The whole journey now includes a real upload to local storage.

The voice agent was checked again with synthetic voices after its tools changed: 47 of 50 and 48 of 50 sizes were right. Together with the first run that is 144 of 150 (96%, the target is 95%). One size was heard correctly and still recorded wrong (500 instead of 200). It is above the limit, so the site refuses it.

## What did not work
An independent review found that a lost answer after sending with a photo locked the customer out of the personal link. Fixed, with a test that loses the answer on purpose.

## Next step
Check the upload on phones. Photos in the HEIC format open only in browsers that support it.
