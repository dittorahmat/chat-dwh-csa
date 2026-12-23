# Coding Standards (`chat-dwh-csap`)

## Backend (`apps/api`)
- Keep shared LLM prompt, chat history, and fence-stripping helpers (e.g., `buildSummarizePrompt`, `formatHistoryEntry`, `stripMarkdownFences` in `apps/api/src/llm/`) DRY and reused across providers and scripts (`mdl-draft.ts`).
- Avoid duplicating parsing logic (e.g., `PRIMARY KEY` or DDL extraction); extract a local helper when a pattern repeats.
- Keep SQL validation strict (`SELECT` only, single statement, forced `LIMIT`) in `apps/api/src/sql/validator.ts`.
- Keep `cors({ allowMethods })` in `apps/api/src/app.ts` in sync with every HTTP method used by routes (including `PATCH`).
- Type Hono `Variables` instead of casting `(c as any).get(...)`, and extract shared persistence/guard helpers (e.g., `respondAndPersist`) instead of duplicating DB insert/404 blocks.
- Branch on structured `SQLValidationResult.reason` codes rather than matching raw error message substrings.
- Always enforce both model-level and column-level `exposed !== false` checks when summarizing MDL metadata.
- Verify SQL anomaly/insight queries cover all spec conditions (including trend and margin comparisons).
- Avoid repeated `if`/`switch` cascades on union/enum types (e.g., `DbDialect`); centralize per-variant defaults and handlers in a single lookup map.
- Type Hono middleware with `MiddlewareHandler` (no `any`) and document any new environment secrets (e.g., `SETTINGS_ENCRYPTION_KEY`) in `.env.example`.

## Frontend (`apps/web`)
- Keep frontend components DRY by extracting shared rendering helpers or parameterized loops for repeated UI elements (e.g., SVG axis labels in `DataChart.tsx`, `SidebarToggleIcon` in `App.tsx`, image export buttons in `MessageExportBar.tsx`).
- Follow `design-taste-frontend` principles for visual craft, typography, spacing, and anti-slop (marketing-site contracts like `starter.html` or banning inline app icons do not apply to `apps/web`).
- When syncing state to URL (`pushState`), handle `popstate`; when collapsing sidebars/drawers, set `inert` or `hidden` so hidden controls are not keyboard-focusable.
- When backend work runs asynchronously (e.g. LLM auto-title), ensure the frontend refetches or updates so the UI reflects the final state.
- Render inline markdown (`**bold**`, `*italic*`, `` `code` ``) in assistant prose rather than raw asterisks.
- Use `min-h-full` (not `h-full`) inside `overflow-y-auto` centered containers so mobile viewports do not clip top content.
- Surface non-OK API errors in the UI (`if (!res.ok)`) instead of silently falling back to empty states, and wire new feature views into `apps/web/src/App.tsx` navigation.
- In diagram/graph UI components (e.g., `MdlErdCanvas.tsx`), share edge-direction/endpoint mapping via a single helper across layout and edge builders, and persist only the dragged node's position on `onNodeDragStop`.
