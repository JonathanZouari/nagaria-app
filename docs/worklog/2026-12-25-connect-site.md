# The site saves requests through the backend

- **Date:** 2026-12-25
- **Who:** Claude Code (Opus 5.6)
- **Branch:** feat/connect-site

## What and why
Confirming the sizes now saves the wardrobe in the backend, which checks it and decides whether a price range may be shown. The customer then sends name, phone, city, floor and lift. The browser no longer computes a price for customers.

## Decisions
- `frontend/api.js` is the only file that talks to the backend and translates between the site's centimetres and the backend's millimetres.
- The wardrobe is saved when the customer confirms, not after every change. Until then it stays in the browser. Saving every change belongs with the voice agent.
- While the price list is not approved the customer sees "the price will come from the carpenter".
- Panel thickness in the site changed from 18 to 17 mm, to match the catalogue and the backend.
- The site now adds or drops sections when a new width needs it, like the backend.
- The workshop board stays a demo with synthetic requests and prices until its endpoints exist (phase 3).
- CI runs the browser tests against a real local database. Without a database the tests check that the customer gets a clear message.

## Files changed
`frontend/{api,app,model}.js`, `frontend/{index.html,style.css}`, `e2e/`, `compose.yaml`, `.github/workflows/ci.yml`

## Test results
Backend tests, logic tests, lint and 17 browser tests pass, with real saving in a local database.

An independent correctness and security review found nine defects, all fixed. The main one: a slow answer could appear next to a newer wardrobe. Others: older saved wardrobes were refused, contact details kept by the previous version stayed in the browser, and two tabs shared one request.

## What did not work
- One CI run failed because the local database port (56422) is in the range Linux hands out for temporary connections. The ports moved to 26420-26429.
- On the development site saving still answers "not active", because the hosted `dev` database does not exist.
- The customer does not get the personal link yet, so a request cannot be reopened from another device.
- No rate limit on opening requests.

## Next step
Create the hosted `dev` database, then the workshop endpoints and board.
