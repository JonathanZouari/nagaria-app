# Planning without a mouse, a voice or sight

- **Date:** 2026-12-25
- **Who:** Claude Code, Opus 5.6
- **Branch:** feat/accessible-planning

## What and why
Closes the gaps listed in `docs/ACCESSIBILITY.md` section 9: accessibility menu, plus and minus, ready answers, errors next to the field, a table of the wardrobe, a sentence after every change, turning the wardrobe with buttons, and steps instead of scrolling on the home page. A front can now be chosen for each door.

## Decisions
- A refused size stays in its field, and the wardrobe does not change until it is corrected.
- With text above 100% the home page moves by buttons, because the scrolling scene leaves no room for large text.
- Colours the workshop no longer sells are not offered. A saved draft that has one gets another colour, and the page says so.
- The accessibility statement is not on the site: the specification says it is published only after the expert's check.

## Files changed
`frontend/access.js` (new), `app.js`, `common.js`, `model.js`, `home.js`, `api.js`, `style.css`, `backend/app/agent.py`, `e2e/access.spec.js`.

## Test results
Automatic accessibility checks pass on all tested screens in light, dark and high contrast at 150%.

## What did not work
The class name `ready` was used twice and hid the start button in dark mode. The automatic check found it.

An independent review found nine problems, all fixed. The main one: the controls were rebuilt after every change, so the keyboard lost its place and a click right after typing was swallowed. They are now updated in place.

## Next step
Try it with a real Hebrew screen reader and on phones.
