# Repository Conventions (`chat-dwh-csap`)

## Git Hygiene
- Never commit `node_modules/`, `dist/`, `.env`, `*.tsbuildinfo`, or `.scratch/`.

## Backend (`apps/api`)
- Keep shared LLM prompt and chat history formatting helpers (e.g., `buildSummarizePrompt`, `formatHistoryEntry`) in `apps/api/src/llm/provider.ts` so all providers (`gemini.ts`, `openai-compatible.ts`) stay DRY.

## Frontend (`apps/web`)
- Keep frontend components DRY by extracting shared rendering helpers for repeated UI elements.

## Verification
- Always run `bun test` and `bun run build:web` before committing.
