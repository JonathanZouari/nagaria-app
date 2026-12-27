# Customer requests: tables and endpoints

- **Date:** 2026-12-25
- **Who:** Claude Code (Opus 5.6)
- **Branch:** feat/requests, on top of feat/pricing

## What and why
A customer can open a request, change the wardrobe, ask for a price range and send it to the carpenter. Until now nothing was saved outside the browser.

## Decisions
- Seven tables, all with row level security and no public access. Only the backend's key can read or write.
- Sending is one database function: version, quote, lines, status and log are saved together or not at all.
- The personal link is computed from the request, its link version and `LINK_SECRET`. It is not stored, and a new version cancels the old link.
- A price range is returned only when `settings.prices_approved_at` is set. The synthetic seed leaves it empty, so no synthetic price reaches a customer.
- Two changes at the same moment: the second gets 409 instead of erasing the first.
- A new width also adjusts doors and sections, and adds a section when the existing ones would be too wide.
- `httpx` moved from 0.29.0 to 0.28.1, because `supabase` 2.34.3 requires it.
- Backend tests use a real local database at a fixed local address, so they cannot reach a hosted project.

## Files changed
`supabase/`, `backend/app/{customer,database,draft,errors,links,main,wardrobe}.py`, `backend/tests/test_customer.py`, `backend/pyproject.toml`, `.github/workflows/ci.yml`, `CLAUDE.md`, `docs/06-technical-spec.md`

## Test results
78 backend tests, 12 browser tests, lint and regression pass. Breaking the two conflict checks on purpose made the matching tests fail.

An independent correctness and security review found no way to open another customer's request and no leak of costs. It found ten defects, all fixed: ordinary widths such as 245 cm were refused, errors kept contact details in memory, a missing `LINK_SECRET` left orphan drafts, and smaller input and error-message gaps.

## What did not work
- The hosted `dev` database does not exist yet, so on the development site these endpoints answer 503 `not_configured`.
- There is no rate limit on opening requests. Needed before customers use the site.
- The site still uses the browser's own model and prices.

## Next step
Create the hosted `dev` database, connect the site to these endpoints and remove the price formula from the browser.
