# Repository Conventions (`chat-dwh-csap`)

## Navigation
- Domain terms: [GLOSSARY.md](GLOSSARY.md)
- Architecture decisions: [docs/adr/](docs/adr/)
- Review standards: [CODING_STANDARDS.md](CODING_STANDARDS.md)

## Verification
- Run `bun x tsc --noEmit -p apps/api/tsconfig.json && bun test apps/api/src` during backend iteration (keep `tsc --noEmit` at 0 errors and remove unused imports after refactoring), and run `bun run check` (`tsc --noEmit` on `apps/api`, `bun test apps/api/src`, and `bun run build:web`) once before committing. When running parallel subagents in the same workspace, run targeted `bun test <file>` per subagent and `bun run check` once after all complete.
- For changes touching `apps/web` UI, run a quick `/browser` visual & interactive smoke check (desktop + mobile) before finishing (see [CODING_STANDARDS.md](CODING_STANDARDS.md) for UI review rules).
- Wire new guardrails, validators, or semantic rules into `apps/api/src/app.ts` and cover them with unit tests (never leave them as uncalled helpers).
- Always wire `requireAuth` on new `/api/*` routes (enforced by `auth-routes.test.ts`), keep HTTP routes thin without direct `crypto`/`neon`/`pg`/`drizzle-orm`/`db/schema` imports (enforced by `route-seams.test.ts`), keep `CODING_STANDARDS.md` rules DRY, and verify any SQL filter/slicer injection against `db/init/01-schema.sql` without mutating base widget SQL.
- New DWH `fact_*` tables must include a `DATE` column (`tanggal`, `tanggal_snapshot`, or `tanggal_po`) and be registered in `slicer.ts` when they have `divisi_id` (enforced by `mdl.test.ts`).
- Installing npm/bun packages (`npm install` / `bun add`) requires network access (`BypassSandbox: true`); never leave `package-lock.json` in this Bun workspace.
- Run `/code-review` (use `git status -uall --short` so untracked test files are visible) or check [CODING_STANDARDS.md](CODING_STANDARDS.md) before committing.
- Keep `.gitignore` intact; never stage `node_modules/`, `dist/`, `.env`, `*.tsbuildinfo`, or `.scratch/`.
- Keep `.env.example` default `DATABASE_URL` in sync with `docker-compose.yml` credentials.
- In Windows sandboxed runs, `git checkout -b` may fail on `.git/refs/heads/` lock permissions; work on the current branch if branch creation is blocked.
- Always read and follow `.agents/skills/design-taste-frontend/SKILL.md` for visual craft when editing `apps/web` (see [CODING_STANDARDS.md](CODING_STANDARDS.md) for app-UI scope and review rules).
- During frontend iteration, run `bun x tsc --noEmit -p apps/web/tsconfig.json` for fast typechecking before running the full `bun run build:web` once at the end, and always wire new UI modal/view components into `apps/web/src/App.tsx` navigation before marking a frontend ticket done.
- **Cloudflare Workers:** Run `bun run deploy` (`build:web && wrangler deploy`) when deploying frontend+API changes, run `bun run check:worker` (`wrangler deploy --dry-run`) when touching `apps/api/src/worker.ts` or shared code, apply remote D1 migrations (`wrangler d1 execute ... --remote`) before deploying new tables, guard/avoid `node:fs` in Workers runtime paths, and use HTTP/serverless drivers (e.g., `@neondatabase/serverless`) instead of raw `pg.Pool` when connecting to external Postgres from Workers. Run `bun run db:init` locally to initialize/seed `DATABASE_URL` from `db/init/`.
- **Windows PowerShell:** `rg` is not installed; use `Get-ChildItem -Path ... -Recurse -Include ... | Select-String` for recursive code searches, and use `-Depth` (not `-maxdepth`).

## Agent skills

### Issue tracker

Local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at repo root). See `docs/agents/domain.md`.
