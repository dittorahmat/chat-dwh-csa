# ADR 0005: Multi-Dialect DWH Adapters for MDL Studio & Chatbot

- **Status**: Proposed
- **Date**: 2026-12-23
- **Extends**: [ADR 0004](0004-db-backed-mdl-studio.md)

## Context
MDL Studio currently assumes PostgreSQL (`pg.Pool` / `@neondatabase/serverless` and `WHERE table_schema = 'public'` introspection). Meanwhile, `mdl-draft.ts` already includes dialect detection (`detectDialect`) across `postgres`, `mysql`, `sqlite`, and `mssql`. Supporting non-PostgreSQL warehouses requires isolating dialect-specific drivers, schema/FK introspection queries, and LLM SQL prompt instructions.

## Decision
1. **MVP Dialects**: Support **PostgreSQL**, **MySQL/MariaDB**, and **SQLite** first; defer MSSQL to a later phase.
2. **Centralized `DIALECT_ADAPTERS` Map**: Reuse `detectDialect` from `mdl-draft.ts` (with an optional override selector in the MDL Studio UI) and centralize schema introspection, foreign-key introspection, and connection creation per dialect inside one lookup map rather than scattered `if`/`switch` cascades.
3. **Runtime-Aware Drivers**: Prefer HTTP/serverless drivers on Cloudflare Workers (e.g., `@neondatabase/serverless` for Neon) where raw TCP sockets are unavailable.
4. **LLM Prompt Awareness**: Pass the active DWH dialect into the chatbot system prompt so generated SQL matches the connected database syntax.

## Consequences
- Avoids duplicated dialect conditionals across API routes and UI.
- Allows adding MSSQL later by adding one entry to `DIALECT_ADAPTERS`.
