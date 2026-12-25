# CLAUDE.md

Web app for a carpenter's workshop. Customers describe a wardrobe by voice, text or buttons, see it in 3D and get a non-binding price range; the carpenter reviews, corrects and approves every quote.

Specs are in `docs/` (Hebrew). Read the relevant one before changing behaviour: `PRD.md`, `DATA-MODEL.md`, `DESIGN-SPEC.md`, `ACCESSIBILITY.md`, `06-technical-spec.md` (stack, API, environments), `07-review.md` (is development unblocked?).

## Stack
- Frontend: HTML, CSS, JavaScript, Three.js; no build step. Served by Caddy.
- Backend: Python 3.13, FastAPI. Data: Supabase (Postgres, Storage), accessed only by the backend.
- Voice: OpenAI Realtime. Email: Resend. Hosting: Railway.
- Ask before adding any library, skill, framework or paid service. Check its licence first.

## Commands
- Install: `npm ci`, `npx playwright install chromium`, `uv sync` (in `backend/`)
- Run the whole site as deployed: `docker compose up --build --wait` → http://localhost:8080
- Lint: `npm run lint` · in `backend/`: `uv run ruff check . && uv run ruff format --check .`
- Test: `npm test`, `npm run e2e` (site must be running; to test saving, set `SUPABASE_URL=http://host.docker.internal:56421` and `SUPABASE_SECRET_KEY` from `supabase status` before `docker compose up`) · in `backend/`: `uv run pytest` (local database must be running)
- Database: `supabase start`; after changing a migration or the synthetic seed: `supabase db reset` (local only)
- Deploy: no manual command. Railway deploys after an approved merge.

## Rules
- Prices and limits are computed only in the backend, never by the AI model or the browser.
- The voice agent may change only the customer's draft. A sent quote is locked.
- Never show synthetic prices or rendered images to customers as real.
- Database: migrations only (`supabase migration new`), RLS on every table. Add first, remove in a later release.
- UI: Hebrew, `dir="rtl"`, CSS logical properties. Numbers and units must read correctly inside Hebrew text.
- Accessibility: WCAG AA per `docs/ACCESSIBILITY.md`. Everything works by keyboard and without voice.
- Code, commits, worklog and new docs in English. Site text in Hebrew.

## Tools
- Supabase CLI: local database and migrations. Railway CLI: dev status and logs.
- Skills: `supabase` for any Supabase work, `supabase-postgres-best-practices` before SQL, `use-railway` for Railway, `security-review` before every PR.
- Production: run nothing without the owner's approval each time, including reading customer logs.

## Git
1. Permanent branches: `main` (production) and `dev`. Start each feature from an updated `dev`: `feat/<name>` or `fix/<name>`.
2. Small commits. Pull `dev` in regularly.
3. Before a PR: E2E and regression tests, `security-review`, worklog entry. Then open a PR to `dev` and get CI green.
4. The owner approves every merge. After a merge to `dev`, its deploy and migrations run without further approval.
5. Release: PR from `dev` to `main`. A hotfix merged to `main` goes back to `dev` immediately.

## Worklog
- At the start, read the latest entries in `docs/worklog/`.
- Before every PR, add `docs/worklog/YYYY-MM-DD-<task>.md` from `TEMPLATE.md`. No secrets or personal data.

## Never
- Commit secrets, real price lists, customer data or customer photos. This repository is public.
- Delete data, tables or services without approval, even in dev.
- Push directly to `main` or `dev`.

## Done
All tests and CI pass, accessibility is checked, the worklog is written, the PR is merged to `dev`, and the owner has tried it in dev and approved.
