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
- [.github/copilot-instructions.md](.github/copilot-instructions.md): persistent architecture context

## API endpoints

- `GET /api/health`: verify DB-backed API availability
- `GET /api/catalog/vehicles`: read-only list of active (scraped) vehicles with current offers; falls back to the bundled catalog when the database is unavailable
- `GET /api/home/hero`: read-only homepage hero slides (scraped daily); an empty list tells the app to show its built-in hero video
- `POST /api/admin/ingest/vehicles`: ingest the extracted vehicle catalog into Postgres
- `POST /api/search`: semantic vector search
- `POST /api/search/sql`: structured SQL search by filters
- `POST /api/agent/turn`: resolve a prompt into validated website actions plus a response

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
- `OPENAI_API_KEY`: required only when `EMBEDDING_PROVIDER=openai`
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

[.github/workflows/scrape.yml](.github/workflows/scrape.yml) runs at 02:00 UTC daily and on demand (**Actions → Daily Hyundai scrape → Run workflow**, with an optional dry run). Runs never overlap (concurrency group), time out after 30 minutes, and upload logs, screenshots and HTML of failing pages as an artifact on failure.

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
- **Vehicle detail page layout** ([src/pages/VehicleDetailPage.tsx](src/pages/VehicleDetailPage.tsx)): dark theme, a full-bleed hero (scraped video with a pause button, else the hero photo with a slow zoom, else the studio image), a sticky section nav with scroll progress, scroll-in animations and hover effects ([src/lib/scrollMotion.ts](src/lib/scrollMotion.ts); disabled with "reduce motion"). Trims are a swipeable carousel of equal-height cards with fuel-type tabs, which only appear when a model family mixes powertrains, as on hyundaiusa.com.
- **Chatbot:** offer questions ("any lease deals on the Tucson?", "which SUVs have 0% APR?") use structured retrieval over `vehicle_offers` (`searchOffersSql` in [server/storage.ts](server/storage.ts)): a `searchOffers` tool for the OpenAI planner and a matching rule in the heuristic planner ([server/agent/offers.ts](server/agent/offers.ts)). A single vehicle opens its detail page; otherwise the grid is narrowed to vehicles with matching offers. Answers only quote retrieved numbers and dates.

Offer formatting and ranking live in [shared/offers.ts](shared/offers.ts) and are shared by the UI and the chatbot.

### Guided "quick questions" search

Prompts like "Guide me – recommend the best SUVs under $50,000", "help me choose" or "which SUV should I buy?" start a guided flow in the chat instead of a planner turn ([server/agent/guide.ts](server/agent/guide.ts), card in [src/components/GuideCard.tsx](src/components/GuideCard.tsx)).

- Questions: vehicle type → budget → seats → fuel type (pick up to 3, or **Help me decide**: charging outlet → daily commute → recommended fuel types pre-ticked) → what matters most. Anything already in the prompt is skipped, and only options that still match at least one vehicle are shown.
- Every answer returns a validated `update_vehicle_filters` action, so the grid narrows next to the chat with the live match count. The final step narrows the grid to just the recommended vehicle and shows follow-up chips.
- **Back** drops the last answer and **Cancel** closes the card. The flow is stateless: the client sends the answers so far to `POST /api/agent/guide`.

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

## Recommended next steps

1. Replace the heuristic planner with a real single-LLM native tool-calling orchestration loop.
2. Expand ingestion beyond vehicles into page chunks, FAQs, and feature descriptions.
3. Add automated tests for the agent planner, SQL retrieval, validation, and reducer behavior.
