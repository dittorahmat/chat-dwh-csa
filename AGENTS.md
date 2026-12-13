# Repository Conventions (`chat-dwh-csap`)

## Navigation
- Domain terms: [GLOSSARY.md](GLOSSARY.md)
- Architecture decisions: [docs/adr/](docs/adr/)
- Review standards: [CODING_STANDARDS.md](CODING_STANDARDS.md)

## Verification
- Run `bun run check` (`tsc --noEmit` on `apps/api`, `bun test apps/api/src`, and `bun run build:web`) before committing. When running parallel subagents in the same workspace, run targeted `bun test <file>` per subagent and `bun run check` once after all complete.
- For changes touching `apps/web` UI, run a quick `/browser` visual & interactive smoke check (desktop + mobile) before finishing, including verifying assistant markdown rendering (inline code, bold, and bullet lists) has no literal markdown syntax (`*`, `` ` ``) leaked into the UI.
- Wire new guardrails, validators, or semantic rules into `apps/api/src/app.ts` and cover them with unit tests (never leave them as uncalled helpers).
- Run `/code-review` or check [CODING_STANDARDS.md](CODING_STANDARDS.md) before committing.
- Keep `.gitignore` intact; never stage `node_modules/`, `dist/`, `.env`, `*.tsbuildinfo`, or `.scratch/`.
- Keep `.env.example` default `DATABASE_URL` in sync with `docker-compose.yml` credentials.
- In Windows sandboxed runs, `git checkout -b` may fail on `.git/refs/heads/` lock permissions; work on the current branch if branch creation is blocked.
- Always read and follow `.agents/skills/design-taste-frontend/SKILL.md` for visual craft when editing `apps/web` (see [CODING_STANDARDS.md](CODING_STANDARDS.md) for app-UI scope and review rules).
