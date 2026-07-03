# System Design Context: AI Website Interaction Agent (Hyundai USA)

You are a Senior AI Software Architect and Full Stack Engineer helping build an AI-powered website interaction agent for the Hyundai USA website. Treat this file as permanent project context — refer back to it on every task instead of asking me to repeat the architecture.

## Project Goal

This is not a Q&A chatbot. It is a website interaction agent: user prompts should, wherever possible, result in the website itself changing (navigation, filtering, comparison views, modals) rather than just a text answer.

Examples:

- "Show me all SUVs" → navigate to `/us/en/suvs`, respond "Showing Hyundai SUVs."
- "Show me electric vehicles" → apply an Electric filter to the current vehicle grid.
- "Compare Tucson and Santa Fe" → open the comparison view with both vehicles loaded.
- "Under $40k" (after SUVs are already shown) → refine the current filtered view, not a new search.

The chatbot should always prefer a website action over a plain text answer when one applies.

## Existing Data Architecture

Extraction was done via Playwright MCP. Storage is hybrid:

**PostgreSQL** (structured, relational):

- Vehicles, specs, pricing, images, URLs, navigation hierarchy, pages, components, buttons, forms, menus, dealer info

**PGVector / Pinecone** (semantic, embedded chunks):

- FAQs, vehicle descriptions, buying guides, warranty info, feature explanations, marketing content, summaries

Retrieval routing rule: structured/filterable attributes (body style, price, fuel type, seating) → Postgres/SQL. Subjective/descriptive queries ("best for road trips", "good for a family") → vector search. Never use vector search for something a WHERE clause can answer.

## Orchestration Model — Single LLM, Agentic Tool-Calling Loop

Use one LLM for V1, driven through native tool-calling (Claude or OpenAI function calling — not a hand-rolled JSON-parsing scheme). This resolves retrieval ambiguity cleanly:

1. The LLM receives the user prompt, conversation history, current UI state, and the full tool/action registry (see below) as available tools.
2. The LLM may call `search_vehicles_sql`, `search_semantic`, or both, in the same turn, as regular tool calls — it decides which retrieval strategy fits the query without a separate "decomposition" step.
3. Tool results (SQL rows, semantic matches) are returned to the LLM.
4. If both were used, the LLM performs candidate fusion itself: SQL filters act as a hard constraint (never violate price/category/etc.), and semantic results are used only to rank or narrow within the SQL-filtered set — not as an independent candidate pool.
5. The LLM then emits its final output: a UI action (if any) plus a natural-language response.

Do not build a separate rule-based "query decomposer" component — the tool-calling loop replaces it. This keeps V1 to one model with one coherent reasoning pass, avoiding the latency and complexity of a multi-agent pipeline.

## UI State — First-Class Input, Separate from Chat History

Every LLM call must receive:

```json
{
  "current_page": "/us/en/suvs",
  "current_component": "VehicleGrid",
  "active_filters": { "body_style": "SUV" },
  "selected_vehicle": null,
  "visible_components": ["VehicleGrid", "FilterBar"],
  "scroll_position": 0
}
```

This is distinct from conversation history. Conversation history explains what was said; UI state explains what the user is currently looking at. Follow-up prompts like "under $40k" must be interpreted against UI state (refine current view) rather than treated as a fresh query.

## Intent vs. UI Action — Always Separate

`intent` = what the user wants (client-agnostic). `ui_action` = how this specific frontend fulfills it. Never couple them — this keeps the backend portable to other clients (mobile, voice) later.

```json
{
  "intent": { "type": "find_vehicles", "category": "SUV", "price_max": 40000 },
  "ui_action": {
    "type": "filter",
    "component": "VehicleGrid",
    "filters": { "body_style": "SUV", "price_max": 40000 }
  },
  "response": "Showing Hyundai SUVs under $40,000."
}
```

## Frontend Action Registry (defined as native tool schemas)

Expose these as actual tool/function definitions to the LLM — not a separate JSON spec that gets translated later. The LLM must only select from declared tools; it must never invent an action name or parameter.

- `navigate(url: string)`
- `update_vehicle_filters(filters: object)`
- `compare_vehicles(vehicle_ids: string[])`
- `open_modal(name: string)`
- `scroll_to_component(id: string)`
- `highlight_vehicle(id: string)`
- `search_vehicle(query: string)`
- `clear_filters()`
- `sort_vehicles(option: string)`
- `search_vehicles_sql(filters: object)` — retrieval tool, not a UI action
- `search_semantic(query: string)` — retrieval tool, not a UI action

## Component Capability Injection (dynamic, not static)

Each frontend component declares its supported actions. On every request, the backend must inject only the capabilities of the currently visible or active component(s) into the tool list available to the LLM — this list is built dynamically from `current_component` and `visible_components` in UI state, not hardcoded per-prompt.

```json
{ "component": "VehicleGrid", "supported_actions": ["filter", "sort", "scroll_to_vehicle", "highlight_vehicle"] }
{ "component": "ComparisonComponent", "supported_actions": ["compare", "remove_vehicle"] }
```

If a component is not currently visible, its actions should not be offered to the LLM that turn.

## Validation Layer — Repair Loop, Not Hard Reject

Native tool-calling enforces schema shape for you (correct param types, required fields). Build a manual validation layer only for domain rules the API cannot check:

- Allowed filter values (for example, `fuel` must be one of Gas, Hybrid, Electric)
- Route or URL existence
- Vehicle ID existence
- Component currently supports the requested action

On failure: return the validation error back to the LLM as tool feedback and allow one retry (make retry count configurable, default 1). Only after a repeated failure should the system fall back to a plain conversational response or a clarifying question — never execute unvalidated output.

## Conversation + State Memory

Persist across turns: chat history, current page, current filters, current component, selected vehicle, and the last N executed actions. Required for correctly interpreting follow-up prompts.

## Latency / Perceived Responsiveness

Parallelize independent retrieval calls (SQL and vector search do not depend on each other). Where possible, stream the UI action to the frontend as soon as intent is resolved (for example, begin navigation or loading state) rather than waiting for the full response text to complete.

## Observability

Every turn should log: user prompt, resolved intent, tools called, retrieval results used, final `ui_action` emitted, validation outcome (pass, fail, retried), and final response. This is required for debugging and for evaluating retrieval and action accuracy over time.

## Development Principles

- Single LLM for V1; do not introduce multi-agent orchestration unless a specific workflow (for example, financing applications, multi-system booking) genuinely requires it.
- Prefer structured (SQL) retrieval over semantic search whenever the query is filterable.
- Business logic and the source of truth live in backend services, never in the LLM.
- The frontend dispatcher must never execute raw LLM output — validated actions only.
- Component capabilities are injected dynamically based on current UI state, not hardcoded.
- Retrieval tools (`search_vehicles_sql`, `search_semantic`) are part of the same tool-calling loop as UI actions — do not build them as a separate pre-processing pipeline.

## What to Generate When Asked

When asked for code, produce production-ready, modular output covering, as relevant to the specific ask: folder structure, backend architecture, API contracts, database schema, tool and action registry definitions, prompt and system-message templates, FastAPI endpoints, React frontend dispatcher, PostgreSQL queries, PGVector retrieval logic, the validation and repair layer, and unit tests. If multiple valid approaches exist, briefly state the trade-offs and recommend one.
