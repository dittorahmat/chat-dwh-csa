# PT CSAP Distribution DWH Chatbot (PoC)

Natural-language Data Warehouse (DWH) chatbot PoC for **PT CSAP Distribution**. Users ask business questions in Indonesian or English; the backend translates them into read-only PostgreSQL queries, executes them against the DWH schema, and returns a concise summary with optional tabular and chart visualizations.

## Architecture
- `apps/api` — Bun HTTP API (`src/index.ts`), PostgreSQL DWH query runner, and pluggable LLM providers (`src/llm/provider.ts`, `gemini.ts`, `openai-compatible.ts`).
- `apps/web` — React + Vite frontend (`src/components/DataChart.tsx`, etc.) with 8 auto-generated SVG/UI chart types: `bar`, `horizontal_bar`, `stacked_bar`, `line`, `area`, `pie`, `kpi`, and `combo`.
- `docker-compose.yml` — Local PostgreSQL instance for the DWH database.

## Environment Setup (`.env`)

Choose between **Gemini** or an **On-Premise / OpenAI-compatible** LLM:

### Option A: Gemini
```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_api_key_here
GEMINI_MODEL=gemini-2.5-flash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/csap_dwh
```

### Option B: On-Premise AI (Ollama / vLLM / OpenAI-compatible)
```env
LLM_PROVIDER=openai-compatible
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen2.5-coder:14b
DATABASE_URL=postgres://postgres:postgres@localhost:5432/csap_dwh
```

## Database Setup (Docker Compose)
```bash
docker compose up -d
```

## Commands
```bash
bun install          # Install workspace dependencies
bun run dev          # Start API and web dev servers concurrently
bun run dev:api      # Start API server
bun run dev:web      # Start Vite web dev server
bun test             # Run unit tests
bun run build:web    # Build production web bundle
```
