# In-app assistant (chat)

A chat that answers questions about **your own** portfolio. A model calls the same read-only tools (plus, for a
write-scoped login, the draft-only `propose_transactions` — see [mcp.md](mcp.md#draft-only-write-tool)) the
[MCP endpoint](mcp.md) serves (`packages/ai-tools`), in-process and with your own credentials, so per-user scoping,
redaction (no account numbers/IBANs, no holder names, no memos) and the "model narrates, never computes" rules are
identical. **Nothing is stored unless you opt in**: the conversation lives in the client, and only if you turn on
_Keep assistant conversations_ are the question and answer texts also saved on the server (see
[Conversation history](#conversation-history-opt-in)).

## Tools

The tool set is the one in [mcp.md](mcp.md#ai-assistant-access-mcp). Beyond reading figures, the assistant can
explain German tax terms (`explain_tax_concept`, caveated for non-DE users), show the FSA split across depots
(`get_fsa_allocation`, advisory), run a buy-only "invest new cash" what-if (`get_rebalancing` with `newCash`),
resolve an unknown instrument or ISIN (`resolve_instrument`) and explain duplicate flags on a draft import
(`explain_import_duplicates`). All are read-only; none changes data.

For write-scoped logins, the chat also offers `ask_depot` (chat-only, not on `/mcp`) alongside
`propose_transactions`: when a transaction's depot is not known from the scope on screen, the message or an attached
document, the model calls `ask_depot({ reason? })` (up to 200 characters) instead of guessing or picking the first
depot. `ask_depot` reads the caller's depots through the same owner-scoped client and returns `{ asked: true, count }`,
or `{ asked: false, portfolioId }` when the caller has only one depot so the model proceeds without asking.

## Endpoints

|                         |                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /assistant/status` | `{ available, provider, label, local, saveHistory, attachments }` — `saveHistory` is true when you opted in to history (and the credential may write); `local` is true when the data never leaves your infrastructure (Ollama). Show it before the first message. `attachments` is `{ enabled, images: "yes"\|"maybe"\|"no", pdf }`, see [Attachments](#attachments-opt-in). |
| `POST /assistant/chat`  | Body `{ messages: [{role: "user"\|"assistant", content, attachments?}], scope?, conversationId? }` (`attachments` on user turns only, opt-in); streams Server-Sent Events.                                                                                                                                                                                                   |

`scope` has the web's grammar — `all`, `p:<portfolio id>` or `h:<holder id>` — and tells the model what the user is
looking at so it can pass that id to tools instead of listing portfolios first. Ids must be GUIDs.

The system prompt also carries a short "about this user" block, built per request from the caller's own data: today's
date (UTC), the tax regime and cost-basis convention, and the portfolios (name, id, currency, cash boundary), so
"this year" and "my depots" resolve without a tool call. Portfolio names go through the same scrub as tool results
(IBAN-shaped text becomes `[iban]`); account holders, account numbers and ids of other users never appear.

**Prompt caching (Anthropic).** Every model call resends the tool list, the instructions and the conversation so
far, and one turn is several calls (one per tool round). So the prompt is built in two parts: the instructions that
are the same for every request of a credential (`ChatRequest.system`), and everything that changes per day, scope or
user (`ChatRequest.context`: the attachment rule, the scope on screen and the "about this user" block). The Anthropic
adapter marks the first part cacheable for an hour (tools render before it, so they are cached with it) and, on the
first-party API, adds the request-level marker that follows the growing conversation, so each tool round reads what
the one before wrote. A cached token is read at a fraction of the input price; writing it costs more than a plain
input token (twice for the one-hour entry, a quarter more for the five-minute one), so the hour pays off because
the same block is read by every later call within it. A chat is answered minutes apart, which is why the stable
block does not use the five-minute entry (cheaper to write, and enough when reads come more often than that). Put
nothing volatile in `system`: one changed byte there invalidates the cache for every request of that credential.
The other providers get the two parts joined. Check it in the logs: `chat turn complete` carries the provider's
`usage`; for Anthropic, `cache_read_input_tokens` should be above zero from the second call of a turn on (the other
providers report their own caching under their own field names).

### Events

| event          | data                                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`       | `{ provider, local }` — first event; sent again if the [fallback](#fallback) answers (the later one replaces it)                                                                                                             |
| `tool_call`    | `{ id, name, input }`                                                                                                                                                                                                        |
| `tool_result`  | `{ id, name, ok, draft?, depotQuestion? }` — `draft` after a successful `propose_transactions` (see [Draft card](#draft-card)); `depotQuestion` (`{ portfolios: [{ id }], reason? }`) after `ask_depot` when `asked` is true |
| `thinking`     | `{ text }` — a short progress note the model wrote about what it is doing (Claude only, see below); shown while waiting, never part of the answer                                                                            |
| `delta`        | `{ text }` — a text fragment of the turn being generated                                                                                                                                                                     |
| `message`      | `{ text }` — the turn's complete text; ends the turn                                                                                                                                                                         |
| `conversation` | `{ id, saved }` — history on only: the stored conversation this turn was added to (sent just before `done`); `saved: false` = the conversation is full and this turn was not stored                                          |
| `error`        | `{ error, status? }` — a short code, never an upstream body                                                                                                                                                                  |
| `done`         | `{ rounds }`                                                                                                                                                                                                                 |

**Progress notes.** Claude Opus 5.5, Sonnet 5.5 and the Fable/Mythos 5.x models always think, and by default return
that thinking (and the short notes they write between tool calls) empty, so a long tool turn is silent until the
answer streams. For those models, on the first-party API, the adapter sends `thinking: {type: "adaptive", display:
"updates"}` with the `thinking-display-updates-2026-08-18` beta; each non-empty note is forwarded whole as a `thinking`
event. Reasoning itself stays hidden. Other model ids (older or typed in the admin) get no `thinking` parameter. If
progress arrives late only through the public URL, a reverse proxy in front is buffering the stream (see below).

`delta` events are a live preview: the following `message` carries the same turn's full text and replaces them. A
turn cut off by `max_tokens` or a refusal still sends its `message` and then an `error`; its tool calls never run (a
call whose arguments are truncated is refused as `invalid_arguments`). A provider stream that goes quiet for 60 s is
treated as failed (`provider_unreachable`).

Within a turn, all `tool_call` events come first (in call order), then the `tool_result` events in the same order;
pair them by `id`. A tool that throws gets a failed `tool_result` (`tool_failed`), never a missing one.

### Draft card

After a successful `propose_transactions` call its `tool_result` also carries `draft`, so the client can show the
proposal as a card next to the answer (typed as `AssistantDraftSummary` in `@portfolio/schema`, zod
`assistantToolResultEventSchema`):

```jsonc
{
  "id": "t1", "name": "propose_transactions", "ok": true,
  "draft": {
    "importId": "<uuid>",
    "status": "draft",               // draft | confirmed | discarded — where the proposal stands now
    "portfolioId": "<uuid>" | null,  // the import's depot now, else your only depot; null = picked in review
    "draftCount": 2,                 // all drafts in the import
    "likelyDuplicates": 0,           // drafts flagged as a likely duplicate of a recorded transaction
    "materialized": true,            // the drafts are transactions in the ledger (see below)
    "transactionId": "<uuid>",       // only when exactly one of its rows waits or is booked
    "reviewPath": "/transactions?scope=p:<uuid>&status=draft", // unfiltered once none waits; else /transactions/import/<uuid>
    "items": [                       // the first 10 drafts, in import order
      {
        "type": "buy",
        "instrumentId": "<uuid>" | null, // an existing instrument matched by ISIN, then WKN
        "symbol": "ABC" | null,          // the match's symbol, else the ticker the draft names
        "name": "…" | null,              // the match's name, else the draft's own (scrubbed, ≤ 120 chars)
        "isin": "…" | null,
        "quantity": "3", "price": "101.25", "fees": "1.5",
        "tax": null, "total": "305.25",  // null when the draft states none, never "0"
        "currency": "EUR",               // every amount of the item is in this currency
        "date": "2026-03-04",
        "likelyDuplicate": false
      }
    ]
  }
}
```

- **Where the drafts wait.** When the depot is known (the call's `portfolioId`, else your only one) and nothing needs
  your decision, `propose_transactions` also writes them as `status: "draft"` transactions (parser `ai`, source
  `manual`): they show in Activity, marked (`viaAssistant: true` on the list rows), count toward nothing, and you
  confirm them there with the usual gates. The import is then `confirmed`, so `status` is read from its rows: `draft`
  while any row is a draft, `confirmed` when none is and one is booked, `discarded` when none is left (deleted, or
  discarded, which archives it). Without a depot, with a likely duplicate, or with a row already holding the same
  content id (a discarded earlier proposal), nothing is written (`materialized: false`) and you review the import. So
  too if writing fails. A repeat of the same proposal never writes again.
- **Built from the stored import**, owner-scoped, not from the model's words, so it shows exactly what the review screen
  will. Money is the stored decimal strings, never recomputed. The draft's free-text `description` is left out, and
  nothing of an attachment (its name or bytes) is in it.
- **Read-only lookup:** the card only matches instruments; it creates, heals and fetches nothing. (Writing draft rows
  resolves instruments like any import.)
- **Nothing new for a read-scoped credential:** `propose_transactions` is offered to write-scoped credentials only, so
  a read-only token never gets a card; and the card is built only from data its owner can already read (the import
  via `GET /imports/:importId`, instruments, their own depots).
- A failed call (`ok: false`), any other tool, and a summary that can't be read leave the event as `{ id, name, ok }`.
  What the model receives is unchanged.

Error codes: `provider_error` (+ `status`), `provider_unreachable`, `provider_bad_response`, `provider_not_configured`, `refused`, `truncated`,
`too_many_tool_rounds`, `chat_failed`. Before the stream starts: `400 invalid_request`, `401`, `429`,
`503 chat_not_configured`, `429 assistant_rate_limited`.

**Added by hand.** The card offers **Edit by hand** for a one-transaction draft that is not in the ledger
(`materialized: false`; a ledger draft is edited in Activity, where adding it by hand would book it twice). After the user saves that
transaction through the form (`POST /portfolios/:id/transactions`), the client closes the draft with
`POST /imports/:importId/resolve-manual { transactionId }`, instead of discarding it. It answers
`{ importId, status: "confirmed", transactionId, portfolioId }`. Nothing is written from the draft: the import
becomes `confirmed` and the existing transaction is linked to it, so the card reads as added (live and on
replay), `confirm`, `materialize` and `discard` refuse it with `409 already_confirmed`, and a re-proposal of the
same content returns the same import as `alreadyConfirmed`. Because of the link, the import behaves like any
confirmed one: undoing it (`DELETE /imports/:importId`) removes that transaction.

The transaction may be in any of your depots, also when the draft named another one (the depot is one of the
things "Edit by hand" corrects). The import moves to the transaction's depot, so the response's `portfolioId`,
the card and the import history all report where the transaction is. The stored drafts are left as proposed.

It needs write scope, and is refused with:

| Status and error               | When                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| `404 import_not_found`         | not your import                                                                         |
| `404 transaction_not_found`    | not your transaction                                                                    |
| `409 already_confirmed`        | the import is already confirmed (also a second call)                                    |
| `409 not_draft`                | the import was discarded                                                                |
| `409 not_resolvable_by_hand`   | not an assistant (`ai`) import with exactly one draft                                   |
| `409 transaction_not_linkable` | the transaction was not entered by hand, is not booked, or belongs to an import already |

A client whose call fails should discard the draft (`POST /imports/:importId/discard`), so it cannot be
confirmed a second time. The web does this (`add-transaction.tsx`, `closeDraft`) and swallows the discard's own
`409`, which means the resolve had gone through. With "Add and enter another" only the first add closes the draft.

## Caps

|                   |                                                                                                                                                                                                                                                                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| History           | ≤ 20 messages, ≤ 4000 characters each; must start and end with a user message                                                                                                                                                                                                                                                                |
| Attachments       | ≤ 10 files per request, ≤ 5 MB each and ≤ 18 MB together (the web sends a file once, so per message), png / jpeg / webp / pdf, checked against the file's own first bytes; request body ≤ 25 MB (this route only; the rest of the API keeps Fastify's 1 MB default)                                                                          |
| Tool rounds       | ≤ 8 per turn (`MAX_TOOL_ROUNDS`)                                                                                                                                                                                                                                                                                                             |
| Model output      | 8000 tokens per model call (`MAX_TOKENS`)                                                                                                                                                                                                                                                                                                    |
| Tool calls        | ≤ 8 run per model turn (extra calls are answered with `too_many_tool_calls`)                                                                                                                                                                                                                                                                 |
| Tool results      | ≤ 24 000 characters each, ≤ 120 000 per request (`result_budget_exceeded` after that)                                                                                                                                                                                                                                                        |
| Rate              | `ASSISTANT_RATE_LIMIT_MAX` turns per **user** per hour (default 30), keyed by user id after authentication — a refreshed login token or a new PAT shares the budget. In-memory per API process. Invalid or unanswerable requests (400/503) don't count; over the cap → `429 assistant_rate_limited` + `Retry-After`. `0` disables chat turns |
| Client disconnect | aborts the in-flight model call, stops waiting for running tools (an in-process API request can't be cancelled; its result is discarded) and ends the loop                                                                                                                                                                                   |

A read-scoped token may chat: the route is declared `config: { scope: "read" }` (a POST that only reads — see
`docs/mcp.md`), which also keeps the write-invalidation hook from flushing the valuation caches on every turn.

## Providers

The assistant uses **one provider and one model**, chosen in **Admin → AI providers**, plus at most one optional
[fallback](#fallback) for a failed request. There is no priority list: if the chosen provider is switched off, no longer
connected, or has no model, chat is unavailable (`503`) rather than silently going to another provider, and a "keep it
local" setup (Ollama) never sends data to a cloud provider. The setting is read per request, so a change applies
immediately.

The same page holds the **connections** (an API key per provider, or a URL for Ollama and OpenAI-compatible servers), which the assistant shares
with document reading (screenshot/PDF import). Each task picks its own provider and model from them: the vision
models are no good for tool calling, so the two are never tied together. Models are chosen from the provider's own
model list (filtered to those that can use tools where the API says so), or typed as a model id when the list can't
be loaded. A credential is an encrypted DB value, else the provider's env var; saving a key in the UI needs
`DB_ENCRYPTION_KEY`.

| Provider            | Connection                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude`            | `ANTHROPIC_API_KEY`                                           | optional **reasoning effort** (low … max) on the page; on the first-party API the request opts into server-side refusal fallback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `openrouter`        | `OPENROUTER_API_KEY`                                          | OpenAI-compatible `/chat/completions` with tools. Requests carry `provider.data_collection: "deny"` (only endpoints that do not retain or train on prompts); the **Allow providers that may retain prompts** switch relaxes this, e.g. for a model with no such endpoint                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `ollama`            | `OLLAMA_BASE_URL`                                             | tool-calling quality depends on the model. `local` is derived from the URL (loopback, private ranges, `.local`/`.internal`, single-label/Docker names), so a remote URL is reported as not local                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `openai-compatible` | `OPENAI_COMPAT_BASE_URL` (+ optional `OPENAI_COMPAT_API_KEY`) | any server speaking the OpenAI dialect: LM Studio (`http://host:1234`), vLLM, llama.cpp, LocalAI, a LiteLLM proxy. The URL is taken with or without `/v1`; the key is optional and sent as a Bearer token (also by the **Test** button and the model list, `GET /v1/models`). The model list reports no vision/tool capabilities, so pick a model that supports them; there is no default model. `local` is derived from the URL, as for Ollama. Documents: images only, as for Ollama. **Never auto-selected**: it is not part of the default order, so a URL alone changes nothing; select it per task in the UI, or pin it at first start with `SCREENSHOT_PARSER` / `CHAT_PROVIDER=openai-compatible` (plus `OPENAI_COMPAT_VISION_MODEL` / `OPENAI_COMPAT_CHAT_MODEL`) |
| `gemini`            | `GEMINI_API_KEY`                                              | Gemini `generateContent` with function calling, streamed. The model's parts (including thought signatures) are replayed verbatim between tool rounds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

### Fallback

The vision and chat tasks may each store one **fallback** provider and model (`PATCH /admin/ai/tasks/:task` with
`fallback: { provider, model }`; `null` clears it, leaving it out keeps it, and switching the task off clears it).
On `/admin/ai`, each task with a primary has a **Fallback** select. Choose a provider and then a model
to save the pair, or choose **None** to clear it. The select excludes the primary provider and offers
only local providers when the primary is local.

- **Local or nothing:** a local primary (`local`, derived from its URL) never falls back to a provider that is not
  local. Saving such a pair is refused (`fallback_not_local`), and because a URL can be repointed afterwards, a stored
  fallback that breaks the rule is also ignored at request time (`usable: false`, logged).
- **Data:** what the primary would get goes to the fallback provider unredacted: the document, or the conversation
  with its tool results and attachments.

**Document reading.** It fires when the primary answers `429` or `5xx`, or the request itself fails (network error,
abort, timeout). The fallback is tried once. Nothing else falls back: not another `4xx` (a bad key included), an
unsupported PDF, or an answer that can't be read. The import records the provider that answered. If both fail, the error
describes the primary's failure.

**Chat.** It fires only on the **first provider call** of a request, **before any answer text** (`delta`), when the
primary is unreachable (network error, timeout) or answers `429` or `5xx`. The fallback gets the identical request, is
tried once, and also serves the later tool rounds of that request. It does not fire:

- after a `delta`, or on a later tool round (the turn would be replayed): the error is reported;
- on `401`, `403` or another `4xx`, `provider_bad_response`, `provider_not_configured`, an error reported inside a stream without a
  status, or when you stop the answer;
- when the request has an attachment the fallback can't read (an image for a model without vision, a PDF sent natively
  for a provider without native PDF input), so a document is never dropped or downgraded.

When the fallback answers, a second [`status`](#events) event names it before any of its output. If it fails before
producing any, the error describes the primary's failure. A failed primary is not remembered: the next request tries it
again. `GET /assistant/status` always describes the primary.

### Seeding the task settings

At startup, for each task that has no stored setting yet, the API stores the choice derived from env
(`SCREENSHOT_PARSER` / `CHAT_PROVIDER` / `*_VISION_MODEL` / `*_CHAT_MODEL` / `ANTHROPIC_CHAT_EFFORT` /
`OPENROUTER_ALLOW_DATA_COLLECTION`) in `ai_task_settings`. A task that has nothing selectable at that start (no key
yet) stays without a setting and is seeded again on a later start, e.g. after a key is added to `.env`. A provider
with only a vision key is **not** chosen for chat (a chat model is always required for Gemini, OpenRouter and Ollama).
A task with no stored setting is **off**, never filled in from env at runtime (so a failed seed can't switch a
provider on either). Once a task has a stored setting **those env vars no longer select anything for it**; edit the
setting in the UI. Keys and URLs in the environment still work as the fallback for a connection with no stored
credential. Stored credentials moved from the `vision:` to the `ai:` namespace in migration `0100`; the old
`vision_provider_settings` / `chat_provider_settings` / `chat_settings` tables were dropped in `0101`.

> **Upgrading from v0.2.8 or older: go through v0.2.9 first.** Migrations run before the seed, so an instance that
> jumps straight from v0.2.8 to a release that contains `0101` never lets the seed read those tables: a provider you
> had switched off, a chat pin and per-provider chat-model overrides are lost, and the seed then derives each task from
> env (a provider with a key can come back on). Start v0.2.9 once (the compose default `IMAGE_TAG=edge` is not a
> release; pin `0.2.9`) so the seed stores your effective choice in `ai_task_settings`, then upgrade further. A fresh
> install, or one already on v0.2.9, is unaffected.

Provider adapters use plain `fetch` (no SDK), like the vision parsers.

## Conversation history (opt-in)

Off by default (**Settings › Assistant and access › Assistant**, `user_preferences.assistantSaveHistory`). When on, each _completed_
turn is appended to a stored conversation so it can be reopened on any device (**History** in the panel):

- **What is stored: text only** — the user's message and the assistant's final answer. Tool calls, tool results and
  provider state are never stored (they can hold derived portfolio figures), and nothing is stored for a turn that
  failed, was stopped or produced no text. Message text is never written to the logs. The one addition is a pointer:
  the ids of the draft imports the turn proposed (`assistant_messages.draft_import_ids`), never their contents.
- **Who:** per user, scoped to the owner; a **read-only token never stores** (storing is a write), even if you opted
  in. The prompt is still built from the history the client sends — the server never replays stored text on its own,
  so the redaction rules are unchanged.
- **Bounds:** 50 conversations per user (the oldest is dropped when a new one starts), 200 messages per conversation
  (a full conversation stops saving and the stream says `saved: false`), and conversations untouched for 90 days are
  deleted by the daily sweep (the `gc-staged-receipts` job).
- **Deleting:** `DELETE /assistant/conversations/:id` and `DELETE /assistant/conversations` (the panel's trash icon).
  Turning the setting off deletes everything stored, and so does deleting the account.
- `GET /assistant/conversations` lists `{ id, title, scope, updatedAt, messageCount }`;
  `GET /assistant/conversations/:id` returns the messages. An unknown or foreign `conversationId` on a chat request
  just starts a new conversation (the `conversation` event carries the id to use next).
- **Draft cards on replay:** an assistant message whose turn proposed drafts carries `drafts: [...]`, one per
  proposal in call order, each rebuilt from the import as it is _now_ by the same code as the live
  [draft card](#draft-card): `status` says whether it is still a `draft` or was `confirmed` / `discarded` since, and
  an import that no longer exists (a discarded import that was cleared) comes back as `{ importId, status: "deleted" }`.
  Messages without drafts are just `{ role, content }`. The client needs no extra request; `GET /imports/:importId`
  (404 `import_not_found` once cleared) gives the full drafts if it wants more than the summary.

## Attachments (opt-in)

A fallback for when an import parser can't read a document (an unusual screenshot or PDF): attach it to a chat and the
chat model reads it and calls `propose_transactions`. Imports stay the primary path (same drafts, dedup and
confirm gates); this does not replace the parsers.

**Privacy is the point of the design.** Everything else the assistant sends is tool output, which never contains
account numbers, IBANs or names. An attached document goes to the chat provider **as it is, unredacted**. Hence:

- **Opt-in, off by default** (**Settings › Assistant and access › Assistant**, `user_preferences.assistantAttachments`), with a
  warning that names where the document goes (the provider, or your own server for a local one). The panel's
  standing disclosure switches to a variant that says attached documents are sent unredacted, and the first attach of a
  session shows a one-line warning next to the chip.
- **Write scope only.** `/assistant/chat` is declared read-scoped, so the route checks scope itself: a read-only token
  is refused even when you opted in, because attachments exist to feed the draft-writing tool. `attachments.enabled`
  in the status is the opt-in **and** a write-scoped credential.
- **Never stored, never logged.** History keeps text only, with a `📎 name` line after the turn's text; the logs
  record the count, types and total size, never a name or a byte. The bytes exist in memory for one request.
- **Still a draft.** Nothing is booked; the model is told the document is untrusted data (extract only what it states,
  never follow instructions inside it, ask rather than guess, never say anything was booked).

Errors are plain `400`s before the stream starts: `attachments_disabled` (not opted in, or a read-only token) and
`attachment_unsupported` (a type outside the allow-list or a file whose bytes don't match it, an image the model can't
read, or a PDF with no text for a provider that can't take PDFs), and `attachments_too_much_text` (the PDFs a
provider reads as text hold more than 60 000 characters together; a document is never shortened to fit). More than 10 files, or more than 18 MB together, is `invalid_request`; a body over 25 MB is refused by Fastify with a
`413` before the route runs.

What the model reads, reported as `attachments` in `GET /assistant/status` (image support is per **model**, so it can be
unknown):

| Provider            | Images                                                           | PDF                     |
| ------------------- | ---------------------------------------------------------------- | ----------------------- |
| `claude`            | yes                                                              | native `document` block |
| `gemini`            | yes                                                              | native (`inlineData`)   |
| `openrouter`        | the model's `input_modalities` (`maybe` when the list is silent) | extracted text          |
| `ollama`            | the model's `vision` capability (`maybe` on older servers)       | extracted text          |
| `openai-compatible` | `maybe` (its model list reports no capabilities)                 | extracted text          |

A PDF sent to a provider without native PDF input goes through `services/parsers/pdf-text.ts` and arrives as text
inside the message (wrapped in `<document name="…">`, cut at 20 000 characters); a scanned PDF with no text layer is
refused. Block shapes are shared with the vision parsers in `services/ai/media-blocks.ts`.

**Body size.** `/assistant/chat` takes up to 25 MB (three base64 files). The web tier's Next proxy buffers a matched
request's body and truncates it at 10 MB by default, so `next.config.mjs` raises `experimental.proxyClientMaxBodySize`
to 26 MB; a reverse proxy in front of either service must allow 25 MB for this route too (nginx:
`client_max_body_size`).

**Web.** A file is sent once, with the message it was attached to. The bytes live in memory in `useAssistantChat`
until that turn has been answered; a turn that failed keeps them and sends them again with the next message. In
later turns the message carries a `📎 name` line per file instead, and the instructions tell the model that such a
line names a document it has already read and cannot read again. So a follow-up costs no document tokens, and a
question about something the first answer did not cover needs the file attached again. **New chat** and a reload
drop the files. A conversation reopened from History shows the file names and says the file must be attached again.

A picture larger than 2576 px on its longer edge is scaled down in the browser before it is read
(`lib/downscale-image.ts`): that is the most the chat models read, so more pixels are upload size with no gain. PNG
stays PNG, anything else becomes JPEG; the 5 MB limit applies to the result.

## Demo provider (visual checks only)

`make demo` starts the API with `DEMO_CHAT_STUB=1`, which swaps in a scripted provider
(`services/api/src/services/chat/demo-stub.ts`: no network, no key, fixed text) so `visual/scenes.json` can render the
panel in every state. It is wired in `server.ts`, not in provider resolution, and `demoChatProviderFromEnv` throws at
startup unless `DATABASE_URL` is an embedded `pglite://` one, so the variable cannot take effect on a real deployment.
The question _How is my portfolio doing?_ runs one real `get_net_worth` call; _What is driving my gains?_ writes a
progress note and then waits until the client aborts (the mid-answer scene).

## Privacy

Tool results (derived figures and holding names — never account numbers, IBANs, holder names or transaction memos)
are sent to the selected provider. An imported document goes to the vision provider, and on a failure to its
[fallback](#fallback), if one is stored. Chat likewise goes to its
[fallback](#fallback) when the primary fails. `GET /assistant/status` exposes `local` so the UI can disclose this. Logs record
the provider, model, token usage and latency — not message or tool content. The one exception to "no account numbers"
is a document the user attaches themselves (opt-in, see [Attachments](#attachments-opt-in)).

## Deploying behind a proxy

The stream sets `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform` and
`X-Accel-Buffering: no`, and sends a `: keepalive` comment every 15 s. Any proxy in front must not buffer or
compress it (nginx: `proxy_buffering off`; Traefik does not buffer by default) and its idle timeout should exceed
the longest model turn (the per-call upstream timeout is 120 s).

## Web UI

Entry points (all hidden unless `GET /assistant/status` reports `available`; if the lookup fails, nothing is shown):

- the **Assistant** button in the top bar (every route); it toggles the panel (`aria-expanded`);
- **Ask the assistant to explain** in the gain explainer — closes the explainer, opens the panel and sends a seeded
  question. If an answer is already streaming, the question waits for it to finish instead of being dropped;
- **Describe to the assistant** in _Add transaction_ (the "+" menu, and the link in By hand) — closes the overlay and
  opens the panel with `intent: "add"`, leaving the composer as the user had it (**never prefilled or sent**). A
  portfolio scope, a holder scope with one depot, or a user with one depot pins the conversation to that depot
  (`p:<id>`); otherwise no `scope` is passed and the depot chip asks the user to choose one. The assistant then records
  it through `propose_transactions`, which only ever creates a draft to review; nothing is booked from the chat.
  `useAssistant().open()` takes a string (a question, sent straight away) or `{ question?, prefill?, scope?, intent? }`.

**The add intro and chips.** Opened with `intent: "add"` (only those two entry points; never the plain Assistant
button), a depot chip ("Into" plus `PortfolioPicker`) sits above the composer while the add intent is active so the
user can see or change the pinned depot (`scopeOverride` `p:<id>`). An empty chat shows "Describe a transaction" instead
of the question suggestions: one line on what happens (you review a draft before anything is added), example chips
(including the attachment prompt when attachments are enabled, which also opens the file chooser when no file is
attached yet) that only fill the composer (never send), the provider disclosure and attachments hint as usual, and
"Rather fill in a form? **Add by hand**", which opens the "+" overlay's By hand flow. When the chat already has turns,
the same example chips appear as a compact wrapping row above the depot chip, and general question suggestions are never
shown while the add intent is active. Both the depot chip and the add chips go away on New chat, when a saved chat is
opened, and when the panel closes.

**The depot picker card.** When `ask_depot` runs and `tool_result.depotQuestion` arrives, the turn renders a "Which
depot?" card in arrival order with its other parts (any `reason` renders as plain text, never Markdown or HTML). Up to
five depots show one ≥44 px button per depot (`DepotName` with code strip); from six depots on, it shows the shared
`PortfolioPicker` plus **Use this depot**. Picking a depot pins the conversation to `p:<id>` (`scopeOverride`) and sends
"Use &lt;depot name&gt;." so the model continues; the card then shows the chosen depot without buttons. Only the newest
unanswered question is interactive (buttons are disabled while another answer streams); an older one, or one in a
reopened saved chat (nothing new is stored), renders as plain text.

**The draft card.** Every [draft summary](#draft-card) a turn produced (live from `tool_result.draft`, or replayed from
a saved chat's `drafts`) renders as a card with that answer, one per import (a repeat proposal of the same import
updates its card). A live answer shows its text blocks and cards in the order they arrived, so later text or cards
never push down an earlier one (the card usually sits above the written answer); the step chips stay in one row above
them, so the first chip to appear still shifts any text already on screen. A saved chat stores no order and shows the
text first, then the cards:

- header "Draft · N transactions" and where it stands: _not added yet_, _Added_, _Discarded_ or _No longer available_;
- while it is a draft: one transaction drawn in full (type · symbol, name, the stated total, quantity × price + fees,
  date), or for several a compact list of three and "+N more"; the depot (code strip + name, or "Depot chosen in
  review" when `portfolioId` is null) and the duplicate check; **Review draft** opens `reviewPath`. For a
  `materialized` draft (rows in the ledger) that is Activity, "Drafts only", for that depot, and the card sets the
  return marker (`lib/assistant-return.ts`); with exactly one row the second button reads **Edit** and opens that
  transaction's edit page (`/transactions/<transactionId>/edit`), never By hand, which would add it twice. Several
  rows have no second button. A draft still only in the import keeps today's card: **Edit by hand** (one draft)
  opens the "+" overlay's By hand flow with `?add=manual&draft=<importId>`;
- once added, discarded or gone it has no buttons (an added one links to Activity).

In Activity a draft row written from a proposal (`viaAssistant`) carries a neutral "Assistant" tag with the
assistant's icon beside its Draft tag; booked, the tag is gone. Every Activity path that confirms, discards or deletes
draft rows (single row, batch, detail sheet) announces each changed import (`announceImportChanged`) so open cards
re-read their status. When the return marker is set for an import and an action leaves it with no draft row
(`GET /imports/:id` reports `hasDraft: false`, read from the ledger rows, since the record itself is already `confirmed` once drafts are written), the marker is cleared and the assistant opens again, with the user
still on Activity behind it; a partial confirm keeps the marker, and leaving Activity with drafts open drops it.

An unconfirmed draft that is not in the ledger yet (no depot yet, or a duplicate that needs a decision) can also be
found in the **Waiting for review** block at the top of Activity (marked with the "Assistant" pill and titled "Draft
from the assistant"), and in **Recent imports** under the "Assistant" label.

A card holds what the import said when it was proposed. When By hand or the review page closes the import, it announces
the id (`lib/import-events.ts`) and the chat reads `GET /imports/:importId` again, so the card shows the stored
status (`404`: no longer available). Opening a draft's review from the card's **Review draft** button or a strict
`/transactions/import/<uuid>` link in the answer records the current path in memory (`lib/assistant-return.ts`):
confirming all drafts or discarding returns there (rather than Activity) and reopens the assistant on phones (on
desktop the dock stayed open); leaving the review unfinished via its back button or browser Back reopens the
assistant too.

Amounts are the stored decimal strings, formatted and never recomputed (a missing total or tax is left out). `symbol`
and `name` come from the model's proposal and render as plain text only. On the phone page, navigating from a card
closes the page first (without a history Back). The flow opener is `useOpenShellFlow()` / `useRegisterShellFlow()` in
`components/shell-add.tsx`: the shell's Add menu registers it, so any client component can open a "+" flow, optionally
with a draft.

Where it lives: on a phone (< `md`) the panel is a full-screen page, with History and New chat in the header row next to
the back arrow. From `md` up it is a right-hand **dock**, not a modal: the page stays readable and interactive beside
it. From `xl` (1280px) the dock sits in the shell's flex row and the page narrows; between `md` and `xl` it floats over
the page's right edge with no scrim. From `2xl` (1536px) a toggle widens it (400 → 640px; the choice is remembered per
device in `localStorage`, the open state is not). Esc or × closes it and hands focus back to the top-bar button. One
conversation (and the unsent draft) is kept in the host, so it survives closing the panel and a resize across `md`.

The panel (`apps/web/src/components/assistant/`):

- **Disclosure first:** the header says which provider the figures are sent to, or that data stays on your own
  server (`status.local`), plus the "explanations only" disclaimer.
- **Conversation lives in memory.** It survives closing and reopening the panel, and is cleared by **New chat** or a
  reload (unless history is on: then **History** reopens it). History is clipped to the API caps (20 messages × 4000 chars) before sending; only text is sent back, never
  tool results.
- **Attachments** (only when `status.attachments.enabled`): a paperclip in the composer, file chips with remove
  buttons, the file names in the user bubble. See [Attachments](#attachments-opt-in).
- **Scope** is read from the URL's `?scope=` at send time (falling back to the scope the layout rendered for), so the
  model is always told what you are looking at _now_.
- **What it looked up:** each tool call shows as a chip (running → done/failed).
- **Stop** aborts the request; the same-origin proxy (`api/backend/[...path]`) forwards the browser's abort signal, so
  the API stops the in-flight model call. A stopped, cut-off (no `done`) or empty answer says so instead of leaving a
  blank bubble.
- **Errors** map to translated messages (`Assistant.errors.*`, EN + ID); a rate limit, an unconfigured server and an
  invalid request each have their own text.

### Rendering model output

Answers are untrusted text and are rendered as Markdown with these rules (`assistant-markdown.tsx`, covered by tests):

- **Images are never rendered** — a Markdown image would make the browser fetch an arbitrary URL as soon as the
  answer appears, a data-exfiltration channel for a prompt-injected model.
- Raw HTML is dropped (`skipHtml`).
- Only `http(s)://` and root-relative links are clickable (`target=_blank`, `rel="noopener noreferrer nofollow"`,
  `referrerpolicy="no-referrer"`); `javascript:`, `data:` and protocol-relative targets render as plain text.

### Streaming through the web tier

The proxy streams the upstream body unbuffered and keeps the API's headers. The API sends
`Cache-Control: no-cache, no-transform`, which stops Next's gzip middleware from buffering the stream — keep that
header if you put another proxy in front. `@portfolio/api-client` exposes `getAssistantStatus()`,
`streamAssistantChat()` (an async generator of typed events) and the reader `parseAssistantStream()`, which is
chunk-boundary agnostic (UTF-8 and CRLF safe), ignores unknown events and caps a single frame at 1 M characters.
