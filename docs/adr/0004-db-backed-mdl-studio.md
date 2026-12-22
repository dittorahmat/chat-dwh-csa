# ADR 0004: DB-Backed MDL Studio (Frontend Semantic Layer Management)

- **Status**: Proposed
- **Date**: 2026-12-22
- **Supersedes (partially)**: [ADR 0002](0002-mdl-inspired-semantic-layer.md)

## Context
ADR 0002 established a YAML-based MDL-inspired semantic layer (`apps/api/src/semantic/models/*.yml` and `relationships.yml`). While Git-friendly, editing YAML files requires developer involvement and redeployment whenever new DWH tables appear, table/column descriptions need refinement, or business metrics are missed during initial mapping. Additionally, Cloudflare Workers does not provide a writable filesystem for runtime edits.

## Decision
Move MDL mapping management to a frontend **MDL Studio** backed by the App DB (PostgreSQL locally / D1 on Cloudflare Workers):
1. **App DB as Source of Truth**: Models, columns, metrics, relationships, and the single active DWH connection configuration are stored in App DB. Existing YAML files serve solely as initial seed/fallback data.
2. **Encrypted Single Active DWH Connection**: Store the active DWH connection string/credentials encrypted at rest (`AES-256-GCM` via env key) and always mask passwords in API responses. Provide *Test Connection* and *Sync/Introspect Schema* actions.
3. **Admin-Only Access**: Protect DB connection settings and all MDL mutations behind an Admin role check; regular users remain scoped to Chatbot and Dashboard consumption.
4. **Interactive ERD & Live Apply**: Support non-destructive schema sync (flagging missing columns as *orphaned*), interactive ERD relationship editing, table/column descriptions, `exposed` column toggles, and metric CRUD. Validated changes apply immediately with automatic in-memory `MdlRegistry` cache invalidation so `validateSQL` and LLM prompts reflect updates without restart.

## Consequences
- Non-developer Admins can configure DWH connections, visualize relationships as an ERD, and fill missing descriptions/metrics directly from the UI on both Bun and Cloudflare Workers.
- Requires an encryption secret env var (`SETTINGS_ENCRYPTION_KEY`) and careful role-based authorization on all new `/api/mdl/*` and `/api/settings/*` endpoints.
- Pure Git PR diff reviews for semantic changes are traded off in favor of runtime agility (optional YAML export can be added later if needed).
