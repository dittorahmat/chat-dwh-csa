# Coding Standards (`chat-dwh-csap`)

## Backend (`apps/api`)
- Keep shared LLM prompt and chat history formatting helpers (e.g., `buildSummarizePrompt`, `formatHistoryEntry`) in `apps/api/src/llm/provider.ts` so all providers (`gemini.ts`, `openai-compatible.ts`) stay DRY.
- Keep SQL validation strict (`SELECT` only, single statement, forced `LIMIT`) in `apps/api/src/sql/validator.ts`.

## Frontend (`apps/web`)
- Keep frontend components DRY by extracting shared rendering helpers for repeated UI elements (e.g., SVG axis labels in `DataChart.tsx`).
