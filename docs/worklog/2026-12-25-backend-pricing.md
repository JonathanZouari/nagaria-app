# Price and size limits in the backend

- **Date:** 2026-12-25
- **Who:** Claude Code (Opus 5.6)
- **Branch:** feat/pricing

## What and why
First feature of phase 1. The backend can now validate a wardrobe and compute its price, so that the browser and the AI model never do.

## Decisions
- `app/wardrobe.py` follows the structure in `docs/DATA-MODEL.md` section 5: millimetres, one front per door, sections that must fill the width.
- Prices are read from catalogue items and settings passed in; no price is written in the code. Real values can replace the synthetic ones without a code change.
- Shelves are measured by the inside width of each section, so board cost is up to 5% lower than in the old synthetic quotes. All other lines match them.
- Order: lines, markup, discount, VAT. Each line is rounded to agorot.

## Files changed
`backend/app/wardrobe.py`, `backend/app/pricing.py`, `backend/tests/test_pricing.py`, `backend/pyproject.toml`

## Test results
All backend tests pass, including the 10 synthetic requests and one price calculated by hand.

## What did not work
Nothing is connected yet: there is no endpoint or database table, and the site still computes synthetic prices in the browser.

## Next step
Database tables and request endpoints, then remove the price formula from the browser. Sizes, materials, hours and markup still need the carpenter's approval.
