# Voice agent

- **Date:** 2026-12-25
- **Who:** Claude Code, Opus 5.6
- **Branch:** feat/voice-agent

## What and why
Customers design the wardrobe by talking to an OpenAI Realtime agent.

## Decisions
- The backend opens each OpenAI Realtime call (unified WebRTC interface). No key or token reaches the browser.
- The agent only edits the customer's draft, through the same checks as the buttons. Prices come only from the backend after the customer confirms the summary.
- Limits: 10 minutes per call, 3 calls per request, 10 per address and 30 in total per day (`VOICE_CALLS_PER_DAY`).
- Privacy notice before the microphone opens, captions, written transcript, state in words, undo button.
- Transcripts are deleted 90 days after a request closes, quiet drafts after 90 days (daily job in the backend).

## Test results
98 backend and 24 browser tests pass, with OpenAI replaced by a fake. Measured against the real model (paid, not in CI):
- 27 spoken Hebrew samples, synthetic voices: 49 of 50 sizes correct. In the one miss the transcript also heard the two numbers swapped.
- All 6 edge cases handled: kitchen, complaint and discount go to the carpenter; "I don't know" records nothing.
- About $0.10 per minute of conversation, estimated from one short call.

## What did not work
The first prompt often asked the next question without recording what was said, and later recorded defaults when the customer did not know. Both are fixed in `agent.py`.

Not checked:
- Several real people speaking, phones, noisy rooms, a real screen reader.

## Next step
- `OPENAI_API_KEY` in the Railway backend, and a hosted Supabase `dev` project, before voice works on the dev site.

## Review
An independent review found 11 defects, all fixed. The important ones: a summary could be confirmed after the wardrobe changed by voice, the microphone stayed open when leaving while connecting, and a call cancelled while opening was not hung up.
