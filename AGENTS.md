# Repository Conventions (`chat-dwh-csap`)

## Navigation
- Domain terms: [GLOSSARY.md](GLOSSARY.md)
- Architecture decisions: [docs/adr/](docs/adr/)
- Review standards: [CODING_STANDARDS.md](CODING_STANDARDS.md)

## Verification
- Run `bun run check` (`bun test apps/api/src && bun run build:web`) before committing. When running parallel subagents in the same workspace, run targeted `bun test <file>` per subagent and `bun run check` once after all complete.
- Wire new guardrails, validators, or semantic rules into `apps/api/src/app.ts` and cover them with unit tests (never leave them as uncalled helpers).
- Run `/code-review` or check [CODING_STANDARDS.md](CODING_STANDARDS.md) before committing.
- Keep `.gitignore` intact; never stage `node_modules/`, `dist/`, `.env`, `*.tsbuildinfo`, or `.scratch/`.
- Keep `.env.example` default `DATABASE_URL` in sync with `docker-compose.yml` credentials.
- In Windows sandboxed runs, `git checkout -b` may fail on `.git/refs/heads/` lock permissions; work on the current branch if branch creation is blocked.
