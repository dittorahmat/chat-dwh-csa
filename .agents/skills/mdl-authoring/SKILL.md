---
name: mdl-authoring
description: Author and update MDL-inspired YAML semantic models and relationships when adding new DWH tables or modules to chat-dwh-csap.
---

# MDL Authoring Skill (`chat-dwh-csap`)

Use this skill whenever the user adds a new DWH table, column, metric, or module to the semantic layer.

## Where MDL Files Live
- Models per domain/module: `apps/api/src/semantic/models/*.yml`
- Cross-model joins: `apps/api/src/semantic/relationships.yml`
- Loader & validator: `apps/api/src/semantic/mdl.ts`

## Strict Metadata-Only Rule
- **NEVER** execute `SELECT` queries against DWH row data when authoring or drafting MDL models.
- Only read table/column metadata from system catalogs (`information_schema.columns`, SQLite `PRAGMA table_info`, etc. via `DATABASE_URL`) or local `CREATE TABLE` DDL / migration files from any SQL dialect (PostgreSQL, MySQL/MariaDB, SQLite, SQL Server, etc.).

## CLI Draft Generator
Generate a starting YAML draft from metadata using `createLLMProvider()` (`LLM_PROVIDER=on-premise` or `gemini`):
- From live DB metadata (`postgres` and `sqlite` supported out of the box; dialect auto-detected from `DATABASE_URL` or set via `--dialect`):
  `bun run mdl:draft --table <table_name> [--dialect <postgres|sqlite|mysql|mssql>] [--schema <schema>] [--out apps/api/src/semantic/models/<domain>.yml]`
  (Default schema: `public` for PostgreSQL, `dbo` for SQL Server, optional for SQLite/MySQL.)
- From any DBMS DDL file (PostgreSQL, MySQL, SQLite, SQL Server, etc.):
  `bun run mdl:draft --ddl <path/to/schema.sql> [--out apps/api/src/semantic/models/<domain>.yml]`

## Step-by-Step Workflow
1. **Inspect the source schema**: Read the SQL migration, `CREATE TABLE` DDL, or `information_schema` output for the new table(s).
2. **Choose or create a module file**: Add the model to an existing domain file in `apps/api/src/semantic/models/` (e.g., `sales.yml`, `inventory.yml`, `finance.yml`) or create a new `<domain>.yml`.
3. **Define columns & selective exposure**:
   - List every column with `name` and `type`.
   - Set `primary_key: true` on primary keys.
   - Set `exposed: false` on sensitive/internal columns (e.g. raw COGS, PII, internal audit fields) so the SQL validator blocks AI access.
4. **Define metrics (calculated fields)**: Add reusable KPIs under `metrics:` with `name`, `expression`, and `description`.
5. **Register relationships**: Add foreign-key joins in `apps/api/src/semantic/relationships.yml` with `from`, `to`, and `cardinality` (`ONE_TO_ONE`, `ONE_TO_MANY`, `MANY_TO_ONE`, `MANY_TO_MANY`).
6. **Verify**: Run `bun run check` to validate YAML syntax, cross-references, and all unit tests.
