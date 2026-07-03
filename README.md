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
- [.github/copilot-instructions.md](.github/copilot-instructions.md): persistent architecture context

## API endpoints

- `GET /api/health`: verify DB-backed API availability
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

### 4. Start the API and ingest the catalog

```powershell
npm run server
npm run ingest
```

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

- The seeded catalog is still based on the extracted vehicle set, not a broader crawl of pages, FAQs, and content chunks.
- The frontend is a prototype clone, not the live Hyundai site.
- Live DB verification still requires a real Postgres database, but it can be hosted instead of local.

## Recommended next steps

1. Replace the heuristic planner with a real single-LLM native tool-calling orchestration loop.
2. Expand ingestion beyond vehicles into page chunks, FAQs, and feature descriptions.
3. Add automated tests for the agent planner, SQL retrieval, validation, and reducer behavior.
