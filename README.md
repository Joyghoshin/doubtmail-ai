# doubtmail-ai

Agentic email-based doubt solver for CBSE Class 12 PCM and B.Tech students.
Watches an inbox via Gmail Pub/Sub push, classifies the subject/query,
routes to web search and/or NVIDIA Nemotron as needed, replies with a
structured answer, and remembers repeat doubts per sender via Convex's
native vector index.

Standalone repo by default (see note below on the module-vs-standalone
decision) — reuses the dev/prod Convex split and shared `llm-usage-tracker`
logging pattern from the rest of the portfolio.

## Pipeline

```
Gmail push (Pub/Sub) -> convex/http.ts webhook
  -> convex/gmail/ingest.ts   (history.list + messages.get, upsert thread)
  -> convex/agent/classify.ts (subject/stream classification, clean question)
  -> convex/agent/router.ts   (web search needed? + long-term memory recall)
  -> convex/agent/synthesize.ts (Nemotron answer, optional web search grounding)
  -> convex/gmail/send.ts     (reply on the same thread)
```

Long-term memory: `convex/schema.ts` defines a `doubtMemory` table with a
`vectorIndex` filtered by `senderEmail` and `subject`, so repeat doubts are
recalled per-student and per-subject rather than globally.

Short-term memory: the `threads` table holds the full message history for
the live email thread, patched on every new message.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local`, fill in:
   - Gmail OAuth2 credentials + refresh token (for the inbox this agent monitors)
   - A GCP Pub/Sub topic granting publish rights to `gmail-api-push@system.gserviceaccount.com`
   - NVIDIA API key + Nemotron model name
   - Embedding provider + dimensions (must match `schema.ts`'s `vectorIndex`)
   - Web search provider key (Tavily by default — swap in `convex/agent/webSearch.ts`)
   - `llm-usage-tracker` URL + shared secret
3. `npx convex dev` — deploys schema, gives you the deployment URL for the
   Pub/Sub push subscription (`https://<deployment>.convex.site/gmail/push`).
4. Create the Pub/Sub subscription pointing at that URL.
5. Run `gmail.watch.renewWatch` once manually (via Convex dashboard) to
   register the initial watch — the cron in `convex/crons.ts` keeps it
   renewed after that.
6. `npx convex deploy` when ready for production, same as your other apps.

## Open decisions / TODOs

- **Module vs standalone**: scaffolded as standalone. If the senders are
  always known `pcmace-ai` users, consider merging into that repo instead
  to share auth and student profile data directly — tradeoffs discussed
  in chat.
- **Nemotron model**: using `nvidia/nemotron-3-ultra-550b-a55b`. This is
  NVIDIA's largest, most reasoning-capable model in the family — great for
  hard B.Tech questions, but likely overkill (and pricier) than needed for
  routine PCM doubts. Consider whether Nemotron 3 Nano/Super handles most
  traffic more cheaply, with Ultra reserved for questions the router flags
  as complex. The `callNemotron` helper takes a `reasoning` flag for this
  model's chain-of-thought toggle — **verify the exact request param
  against NVIDIA's live API reference before deploying**, the scaffold's
  `chat_template_kwargs.thinking` is a best-guess based on common vLLM
  convention, not confirmed against this specific model's docs.
- **Embedding model**: using `nvidia/nemotron-3-embed-1b` at its native
  2048 dimensions (matches `schema.ts`'s `vectorIndex`). If you swap
  embedding models later, `EMBEDDING_DIMENSIONS` and the `dimensions`
  field in `schema.ts` must be updated together — a mismatch breaks
  vector search outright.
- **Web search provider**: stubbed with Serper.dev (2,500 free queries,
  no card). Swap freely — `convex/agent/webSearch.ts` is fully isolated.
- **`src/` dashboard**: intentionally minimal — a `ThreadList` stub with a
  TODO to add a `convex/threads.ts` query. Flesh out into a real HITL
  review screen (approve/edit before send) if you want human review in
  the loop, mirroring `rootcause-ai`.
- **Usage tracker wiring**: `convex/lib/usageTracker.ts` is ready but not
  yet called from the pipeline — add `logUsage`/`logEval` calls in
  `synthesize.ts` where the TODO is marked.
- **Gmail watch expiry**: confirm the current expiry window in Google's
  docs at build time — the cron renews daily regardless, which is safely
  ahead of any reasonable expiry, but worth a quick check.
