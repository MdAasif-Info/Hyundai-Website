# Hyundai Interaction Agent Prototype

This workspace contains a React + TypeScript prototype for a Hyundai USA website interaction agent. The goal is action-first behavior: prompts should mutate the website state when possible through navigation, filtering, sorting, highlighting, and comparison, rather than defaulting to plain text answers.

## What is implemented

- A React frontend that maintains first-class UI state and applies backend-planned UI actions.
- A backend API that accepts prompt turns with UI state and returns `intent`, `ui_action`, validation status, and response text.
- A hybrid retrieval layer:
  - Structured/filterable lookups use PostgreSQL.
  - Semantic lookups use pgvector similarity search.
- A pgvector ingestion path for the extracted Hyundai vehicle catalog.
- A validation and one-step repair loop for emitted UI actions.

## Key files

- [src/App.tsx](src/App.tsx): frontend interaction surface and action dispatcher
- [src/lib/uiState.ts](src/lib/uiState.ts): UI-state reducer and visible vehicle derivation
- [src/lib/searchApi.ts](src/lib/searchApi.ts): frontend API client
- [shared/agent.ts](shared/agent.ts): shared action, state, and turn contracts
- [server/index.ts](server/index.ts): API entry point
- [server/storage.ts](server/storage.ts): Postgres + pgvector storage and retrieval
- [server/agent/service.ts](server/agent/service.ts): prompt planning and observability logging
- [server/agent/registry.ts](server/agent/registry.ts): dynamic component capability injection
- [server/agent/validation.ts](server/agent/validation.ts): action validation and repair
- [server/sql/schema.sql](server/sql/schema.sql): relational schema and pgvector index
- [server/sql/002_scraper_sync.sql](server/sql/002_scraper_sync.sql): change tracking, offers and scrape-run tables
- [scraper/](scraper): daily Playwright scraper ([scraper/config.ts](scraper/config.ts) holds every URL and selector)
- [server/catalogStore.ts](server/catalogStore.ts): in-memory catalog shared by the API and agent
- [.github/workflows/scrape.yml](.github/workflows/scrape.yml): daily scrape schedule
- [server/voice/](server/voice): speech-to-text and text-to-speech endpoints (`/api/voice/*`)
- [src/lib/voice/](src/lib/voice): recorder, silence detection, playback and live audio levels for the voice UI
- [.github/copilot-instructions.md](.github/copilot-instructions.md): persistent architecture context

## API endpoints

- `GET /api/health`: verify DB-backed API availability
- `GET /api/catalog/vehicles`: read-only list of active (scraped) vehicles with current offers; falls back to the bundled catalog when the database is unavailable
- `GET /api/home/hero`: read-only homepage hero slides (scraped daily); an empty list tells the app to show its built-in hero video
- `POST /api/admin/ingest/vehicles`: ingest the extracted vehicle catalog into Postgres
- `POST /api/search`: semantic vector search
- `POST /api/search/sql`: structured SQL search by filters
- `POST /api/agent/turn`: resolve a prompt into validated website actions plus a response
- `GET /api/voice/config`: whether server speech is available
- `POST /api/voice/transcribe`: raw audio body (`audio/webm`, `audio/mp4`, …, max 5 MB) → `{ ok, text }`
- `POST /api/voice/speak`: `{ text }` (max 4,000 characters) → `audio/mpeg`

## Setup

### 1. Install dependencies

```powershell
npm install
```

### 2. Create your environment file

```powershell
Copy-Item .env.example .env
```

### 3. Point `DATABASE_URL` at hosted Postgres + pgvector

The fastest path is to skip local infra entirely and use a hosted Postgres provider with `pgvector` enabled.

Good options:

- Neon
- Supabase
- Railway

Once you have a database URL, put it in `.env`:

```env
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require
```

If your provider requires SSL, keep the provider's recommended query parameters on the URL.

### 4. Start the API and load the catalog

```powershell
npm run server
npm run scrape
```

`npm run scrape` pulls the current lineup, prices and offers from hyundaiusa.com (see [Daily scraper](#daily-scraper)). The older `npm run ingest` still seeds the bundled static data; the next scrape overwrites it.

### 5. Start the frontend

```powershell
npm run dev
```

Or run API and frontend together in another shell:

```powershell
npm run dev:full
```

## Optional local database

If you do want a local Postgres + pgvector instance later, Docker Compose is still available:

```powershell
npm run db:up
```

To inspect logs:

```powershell
npm run db:logs
```

To stop the database:

```powershell
npm run db:down
```

## Environment variables

See [.env.example](.env.example).

- `PORT`: API port
- `DATABASE_URL`: Postgres connection string for Neon, Supabase, Railway, or local Postgres
- `EMBEDDING_PROVIDER`: `mock` for deterministic local embeddings, `openai` for real embeddings
- `EMBEDDING_DIMENSIONS`: vector dimension count, must match the provider
- `EMBEDDING_MODEL`: embedding model name when using a hosted provider
- `PLANNER_PROVIDER`: `heuristic` or `openai` for the backend turn planner
- `PLANNER_MODEL`: model name for the native tool-calling planner
- `PLANNER_MAX_ITERATIONS`: max tool-calling loop iterations before the planner aborts
- `OPENAI_API_KEY`: required when `EMBEDDING_PROVIDER=openai` or `PLANNER_PROVIDER=openai`; also turns on server voice
- `VOICE_ENABLED`: set `false` to turn server voice off (default on when `OPENAI_API_KEY` is set)
- `VOICE_STT_MODEL`, `VOICE_TTS_MODEL`, `VOICE_TTS_VOICE`: speech-to-text model, text-to-speech model and voice (defaults `gpt-4o-mini-transcribe`, `gpt-4o-mini-tts`, `alloy`)
- `OFFERS_ZIPS`: scraper only; comma-separated ZIP codes whose regional offers are scraped (default `92708`)
- `SCRAPER_MIN_VEHICLES`, `SCRAPER_MIN_OFFERS`: scraper safety thresholds (defaults 10 and 1)
- `LOG_LEVEL`: scraper log level (`debug`, `info`, `warn`, `error`)

## Daily scraper

The [scraper/](scraper) folder keeps the database in sync with hyundaiusa.com once a day. It uses the Playwright library (headless Chromium), `pg` and `pgvector`.

### How it works

1. **Scrape (API first).** hyundaiusa.com loads its data from JSON endpoints, so the scraper calls them directly through the browser context (same cookies and user agent as a visitor):
   - `byo.build.json`: current models, model year, body style, starting MSRP, image
   - `buildoptions.byo-options.json?model=…`: trims, trim prices, horsepower, MPG, seats, drivetrain
   - `incentiveAws.featuredOfferByZip.service?zip=…`: lease, APR and cash offers plus special programs, with validity dates

   Upcoming launches and concepts have no API and are read from the vehicles page DOM. If the model list API fails, the model cards in the DOM are used as a fallback. The homepage hero carousel (`.hero-carousel-v3`) is also read from the DOM, once at desktop width and once at mobile width, because the site serves a different image crop for each. Requests use a realistic user agent, a random 1.5–3.5 s delay, timeouts, and retries with exponential backoff.

   Each model page (`/us/en/vehicles/<slug>`) is also visited once ([scraper/extractors/modelPage.ts](scraper/extractors/modelPage.ts)) for:
   - **Hero video:** the Scene7 player's `data-asset` is resolved (via `?req=set,json`) to one progressive MP4 rendition, at most `SCRAPER_HERO_VIDEO_MAX_HEIGHT` (default 1080). Pages without a hero video use the first clip that belongs to that model (SmartSense safety demos are skipped). Otherwise only the hero photo (`heroImageUrl`) is stored.
   - **Trim cards** (`.tc4-slide`): each trim's description, key specifications and paint swatches are merged into the API trims by trim name and fuel type. Price and the list of trims still come from the API.
   - **Hyundai SmartSense** ([scraper/extractors/smartSense.ts](scraper/extractors/smartSense.ts)): every card of the SmartSense carousel (`.cc-container`) gives the name, description and illustration. Availability comes from the card's wording ("Standard.", "Standard on Limited.", "Available."), or from the page's "Safety/SmartSense" specs table (`.sa-item-row`) when a card has none. Pages without the carousel (e.g. PALISADE) get their features from that table for their own trims, with descriptions and images borrowed from the same feature on other models. The scraped list replaces the hand-curated `safetyFeatures`.

   If a model page cannot be loaded, that vehicle's row is left unchanged for the day. These fields are stored in `raw_payload` (and `trims`), so no new columns are needed.
2. **Validate.** Each record is sanity-checked (year, prices, URLs, dates). The run **aborts before writing anything** (exit code 1) if there are zero or too few vehicles, too many invalid records or failed requests, or if it would deactivate more than 30% of the catalog or shrink offers by more than 80%.
3. **Detect changes.** A SHA-256 `content_hash` of each record's canonical JSON is compared with the stored hash. New rows are inserted, changed rows updated (`last_updated` set), unchanged rows left alone. Rows no longer on the site get `is_active = false`. Deactivation only applies to sources that were read completely, so a failed page can never hide existing rows.
4. **Embed.** Only new or changed rows are embedded, in batches, with 429/5xx retries that honour `Retry-After`. The embedding provider, model and dimensions are part of the hash, so changing them re-embeds everything once.
5. **Write.** One transaction per batch of 25 upserts; deactivations run in their own transaction. Neon cold starts are handled with a connection retry.
6. **Report.** JSON-line logs, a final summary (pages scraped and failed; records scanned, added, updated, unchanged, deactivated, failed), `artifacts/summary.json`, a row in `scrape_runs`, and a table on the GitHub Actions run page.

Vehicle IDs are stable keys mapped from each model's page slug in `vehicleIdOverrides` in [scraper/config.ts](scraper/config.ts) (for example `tucson` → `tucson-2026`), so a model-year rollover updates the same row instead of creating a new one. The `year` column holds the real model year. Curated content in [src/data/hyundaiData.ts](src/data/hyundaiData.ts) (FAQs, safety features, awards) is kept and merged under the scraped prices, trims and specs.

### Database migration

[server/sql/002_scraper_sync.sql](server/sql/002_scraper_sync.sql) is idempotent and runs automatically, from the scraper and at API startup. It adds:

- `vehicle_catalog`: `content_hash`, `is_active`, `last_updated`, `last_seen_at`, `source_url`, and a partial index on active rows
- `vehicle_offers`: one row per offer (`region`, `model_year`, `offer_type`, `amount`, `apr`, `term_months`, `monthly_payment`, `due_at_signing`, `valid_from`, `valid_to`, embedding, hash, `is_active`)
- `hero_slides`: homepage carousel slides (text, offer figures, CTA, desktop and mobile image, legal line, position). Not embedded. Replaced only when the homepage was read successfully.
- `scrape_runs`: one summary row per run

Older databases missing `vehicle_catalog` columns (`awards`, `faqs`, `trims`, …) are repaired automatically by the same migration.

The API, the chatbot's SQL and vector search, and the agent's vehicle validation only see `is_active` rows.

### Run locally

```powershell
npx playwright install chromium   # once
npm run scrape:dry-run            # scrape + diff, no embeddings and no writes
npm run scrape                    # full run
npm run scrape:discover           # list the JSON endpoints the pages call today
```

The scraper reads `.env` when it exists. `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` **must match the API server's values**, because stored vectors and query vectors have to share the same space. The recommended production setting is `EMBEDDING_PROVIDER=openai`, `EMBEDDING_MODEL=text-embedding-3-small`, `EMBEDDING_DIMENSIONS=256` (OpenAI returns 256-dimension vectors natively, so the existing `vector(256)` columns are unchanged).

### GitHub Actions

[.github/workflows/scrape.yml](.github/workflows/scrape.yml) runs at 02:00 UTC daily on `ubuntu-24.04` (pinned: on `ubuntu-latest`, now 26.04, `playwright install --with-deps` fails with a 403 from the image's packages.microsoft.com apt source) and on demand (**Actions → Daily Hyundai scrape → Run workflow**, with an optional dry run). Runs never overlap (concurrency group), time out after 30 minutes, and upload logs, screenshots and HTML of failing pages as an artifact on failure.

> **Use "Run workflow", not "Re-run jobs".** Re-running an existing run always checks out that run's original commit, so it scrapes with old code. To scrape with the latest `main`, start a new run (or `gh workflow run scrape.yml --ref main`).

Add these under **Settings → Secrets and variables → Actions**:

| Name | Type | Value |
|---|---|---|
| `DATABASE_URL` | Secret | Neon **pooled** connection string (host contains `-pooler`, keep `?sslmode=require`) |
| `OPENAI_API_KEY` | Secret | OpenAI key used for embeddings |
| `OFFERS_ZIPS` | Variable (optional) | e.g. `92708,10001,60601` to sample offers from more regions |

The workflow sets the embedding provider, model and dimensions itself. Keep them in sync with the server's environment.

### When the site changes

1. Run `npm run scrape:discover` (optionally with extra URLs: `npm run scrape:discover -- https://www.hyundaiusa.com/us/en/vehicles/tucson`) and look for the JSON endpoints in the table or in `artifacts/discovery.json`.
2. Update the endpoint, selector or ID mapping in [scraper/config.ts](scraper/config.ts); this is the only file with site-specific URLs and selectors.
3. If the JSON shape changed, adjust the field mapping in [scraper/extractors/vehicles.ts](scraper/extractors/vehicles.ts) or [scraper/extractors/offers.ts](scraper/extractors/offers.ts) (types at the top of each file).
4. Run `npm run scrape:dry-run` and check the "change plan" log line before a real run.
5. Failed runs upload screenshots and HTML of failing pages; download them from the workflow run's artifacts.

### Frontend data source

The React app renders the bundled catalog immediately, then replaces it with `GET /api/catalog/vehicles` ([src/lib/vehicleCatalog.ts](src/lib/vehicleCatalog.ts)). If that request fails, times out (5 s) or returns nothing valid, the bundled data stays. `DATABASE_URL` is only read by the server; the browser only receives vehicle fields. The server keeps the same catalog in memory ([server/catalogStore.ts](server/catalogStore.ts)), refreshed every 5 minutes, so the agent's vehicle validation recognises newly scraped models.

### Hero carousel and offers in the UI

- **Home hero:** [src/components/HeroCarousel.tsx](src/components/HeroCarousel.tsx) shows the scraped slides. It starts playing on load and auto-advances every 4 s, pauses on hover or keyboard focus, has previous/next, dots and pause controls, and supports swiping. Only the current and next slide images are loaded. Links to vehicles in our catalog open the in-app detail page; other links open hyundaiusa.com. If the site has no offer slide, one is generated from the best current offer ([src/lib/heroSlides.ts](src/lib/heroSlides.ts)). With no slides, the old hero video is shown.
- **Vehicle cards:** a badge with the most attractive offer (low APR ≤ 2.9%, otherwise savings, then lease) links to `/vehicles/<id>#offers`.
- **Vehicle detail page:** a "Current offers" section lists every active offer with type, trim, validity date and region.
- **Vehicle detail page layout** ([src/pages/VehicleDetailPage.tsx](src/pages/VehicleDetailPage.tsx)): dark theme, a full-bleed hero (scraped video with a pause button, else the hero photo with a slow zoom, else the studio image), a sticky section nav with scroll progress, scroll-in animations and hover effects ([src/lib/scrollMotion.ts](src/lib/scrollMotion.ts); disabled with "reduce motion"). Trims are a swipeable carousel of equal-height cards with fuel-type tabs, which only appear when a model family mixes powertrains, as on hyundaiusa.com. The safety section lists every scraped Hyundai SmartSense feature with its availability. **Back to lineup** returns straight to the vehicle grid (with its filters) without passing through the home page.
- **Chatbot:** offer questions ("any lease deals on the Tucson?", "which SUVs have 0% APR?") use structured retrieval over `vehicle_offers` (`searchOffersSql` in [server/storage.ts](server/storage.ts)): a `searchOffers` tool for the OpenAI planner and a matching rule in the heuristic planner ([server/agent/offers.ts](server/agent/offers.ts)). A single vehicle opens its detail page; otherwise the grid is narrowed to vehicles with matching offers. Answers only quote retrieved numbers and dates.

Offer formatting and ranking live in [shared/offers.ts](shared/offers.ts) and are shared by the UI and the chatbot.

### Comparison view and chat replies

- **Comparison** ([src/components/ComparisonPanel.tsx](src/components/ComparisonPanel.tsx)): 2 or 3 vehicles side by side in equal-width columns, with background-free car images, hover highlighting of a column, and larger spec text. Comparison answers list the key differences ([server/agent/deterministicPromptIntents.ts](server/agent/deterministicPromptIntents.ts)), and rows the user asked about ("compare their performance", "drivetrain") are highlighted. The view closes on the next prompt that is not itself a comparison (`closeComparisonUnlessComparing` in [src/lib/uiState.ts](src/lib/uiState.ts)); the selected vehicles stay ticked.
- **Greetings and small talk** ("hi", "how are you", "thanks", "bye", "what can you do") get a friendly reply and starter suggestions, without changing the page ([server/agent/smallTalk.ts](server/agent/smallTalk.ts)).

### Guided "quick questions" search

Prompts like "Guide me – recommend the best SUVs under $50,000", "suggest me some vehicles", "help me choose" or "which SUV should I buy?" start a guided flow in the chat instead of a planner turn ([server/agent/guide.ts](server/agent/guide.ts), card in [src/components/GuideCard.tsx](src/components/GuideCard.tsx)).

- Questions: vehicle type → budget → seats → fuel type (pick up to 3, or **Help me decide**: charging outlet → daily commute → recommended fuel types pre-ticked) → what matters most. Anything already in the prompt is skipped, and only options that still match at least one vehicle are shown.
- The budget question is a slider from the cheapest to the most expensive model in the catalog (the lower end is fixed); **Show vehicles** applies the maximum, **No limit** skips it.
- Every answer returns a validated `update_vehicle_filters` action, so the grid narrows next to the chat with the live match count. The grid shows every vehicle when the flow starts; the final step narrows it to just the recommended vehicle, describes it (price, seats, power, efficiency, drivetrain, SmartSense count, current offer) and shows follow-up chips.
- **Back** drops the last answer and **Cancel** closes the card. The flow is stateless: the client sends the answers so far to `POST /api/agent/guide`.

### Voice chat

The mic in the chat composer turns speech into a normal chat turn, and the answer is read aloud.

1. Tap the mic and speak. Recording stops after **2 seconds of silence**, on a second tap, or at 30 seconds; Esc cancels ([src/lib/voice/useVoiceRecorder.ts](src/lib/voice/useVoiceRecorder.ts)).
2. The audio goes to `POST /api/voice/transcribe` (OpenAI `gpt-4o-mini-transcribe`, primed with Hyundai model names). Audio is never stored; only the transcript becomes a chat message, marked with a small mic.
3. The transcript is sent to `POST /api/agent/turn` with `input_source: { type: 'voice' }` and planned exactly like typed text, so the page updates the same way.
4. The reply is shortened for speech by [shared/spokenText.ts](shared/spokenText.ts) (no lists, "TUCSON" → "Tucson", "hp" → "horsepower", top match summarised) and played via `POST /api/voice/speak` (`gpt-4o-mini-tts`).
5. A guided search started by voice ("guide me") reads each question with its options aloud, and the answer can be spoken ("an SUV", "about 35,000 dollars" (any spoken amount becomes the maximum price), "hybrid and electric", "go back", "cancel"); see [shared/guideVoice.ts](shared/guideVoice.ts). Tapped answers are followed by the next question read aloud too.

**Voice mode.** Tapping the mic switches the panel to a voice-only view, like the Hyundai site: the transcript and typing area are hidden, the last thing said is shown above a large animated wave that follows your voice while listening and the assistant's voice while it speaks ([src/components/VoiceWave.tsx](src/components/VoiceWave.tsx)), and a small wave with the status replaces the text box. After each spoken reply the mic opens again by itself, so the conversation continues hands-free. **Stop** under the wave cuts a reply short and hands the turn back to you. If a recording has no clear speech, the assistant says "I'm sorry, I didn't understand that. Could you repeat your question?" and listens once more; after a second miss it says so and waits for a tap on the mic. Clicks and short noises never count as speech (about 0.3 s of voice is needed), and transcripts that are really silence (the model echoing its vocabulary hint, or stock phrases like "Thanks for watching") are rejected by the server. The chat icon in the header leaves voice mode and shows the full transcript.

Replies are only spoken for spoken questions; **Listen** under any reply reads it aloud on demand. Typing, a new question or the mic stops playback. Without server voice (no key, or `VOICE_ENABLED=false`) the browser's own speech recognition (Chrome/Edge) and voice are used. The microphone needs HTTPS or `localhost`. The voice endpoints are limited to 30 requests per minute per client. `npm run server` starts Node with `--use-system-ca` so calls to OpenAI work on networks that inspect HTTPS with their own certificate; without it every voice request fails with `fetch failed`.

Questions the assistant can't map to Hyundai content or a site action (typed or spoken) get "I don't know how to answer that. Can you try asking it in a different way?" with starter suggestions, and the page is left unchanged (intent `unanswerable`).

## Retrieval behavior

Use SQL for structured, filterable prompts such as:

- SUVs
- electric vehicles
- under $40k
- compare models with known IDs

Use semantic search for subjective prompts such as:

- best for road trips
- good for a family
- fun to drive

The current agent planner follows that rule:

- structured prompts call SQL retrieval in [server/storage.ts](server/storage.ts)
- subjective prompts call vector search in [server/storage.ts](server/storage.ts)
- when `PLANNER_PROVIDER=openai`, the backend uses a single-LLM native tool-calling loop before returning a validated UI action

## Current limitations

- The bundled static catalog in `src/data/hyundaiData.ts` is only a fallback; live prices, trims and offers come from the daily scraper.
- The frontend is a prototype clone, not the live Hyundai site.
- Live DB verification still requires a real Postgres database, but it can be hosted instead of local.
- Offers are regional; only the ZIP codes in `OFFERS_ZIPS` are sampled.

