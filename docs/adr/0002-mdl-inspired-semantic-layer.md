# ADR 0002: MDL-Inspired Semantic Layer

- **Status**: Accepted
- **Date**: 2026-12-12

## Context
As `chat-dwh-csap` grows to support new DWH tables and business modules (e.g., Finance/AR Aging, Purchasing, Inventory), a single hardcoded prompt string in `SemanticDictionary` becomes hard to maintain, review, and validate.

## Decision
Adopt an **MDL-inspired declarative semantic layer** in `apps/api/src/semantic/` without running an external Wren Engine service:
1. **Per-module YAML**: Models, columns, selective exposure (`exposed: false`), and KPI metrics live in `apps/api/src/semantic/models/*.yml`; joins and cardinalities live in `apps/api/src/semantic/relationships.yml`.
2. **Offline Cross-Reference Validation**: `loadMdlFromDir` merges all model files into a single registry and validates relationships and columns offline during `bun run check`.
3. **Selective Exposure Guardrail**: `validateSQL` enforces table and hidden-column rules from the loaded `MdlRegistry` at runtime in `apps/api/src/app.ts`.
4. **Authoring Skill**: `.agents/skills/mdl-authoring/SKILL.md` guides coding agents when onboarding new DWH tables.

## Consequences
- Single-runtime (Bun/TypeScript) simplicity is preserved while gaining Git-friendly, PR-reviewable semantic contracts.
- Cross-database federated joins are out of scope for now (single DWH dialect).
