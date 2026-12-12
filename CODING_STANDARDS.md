# Coding Standards (`chat-dwh-csap`)

## Backend (`apps/api`)
- Keep shared LLM prompt, chat history, and fence-stripping helpers (e.g., `buildSummarizePrompt`, `formatHistoryEntry`, `stripMarkdownFences` in `apps/api/src/llm/`) DRY and reused across providers and scripts (`mdl-draft.ts`).
- Avoid duplicating parsing logic (e.g., `PRIMARY KEY` or DDL extraction); extract a local helper when a pattern repeats.
- Keep SQL validation strict (`SELECT` only, single statement, forced `LIMIT`) in `apps/api/src/sql/validator.ts`.

## Frontend (`apps/web`)
- Keep frontend components DRY by extracting shared rendering helpers for repeated UI elements (e.g., SVG axis labels in `DataChart.tsx`).
