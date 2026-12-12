# Repository Conventions (`chat-dwh-csap`)

## Navigation
- Domain terms: [GLOSSARY.md](GLOSSARY.md)
- Architecture decisions: [docs/adr/](docs/adr/)
- Review standards: [CODING_STANDARDS.md](CODING_STANDARDS.md)

## Verification
- Run `bun run check` (`bun test apps/api/src && bun run build:web`) before committing.
- Run `/code-review` or check [CODING_STANDARDS.md](CODING_STANDARDS.md) (e.g., reuse existing helpers like `renderXAxisLabel` and `renderSeriesLegend` in `DataChart.tsx`) before committing.
- Keep `.gitignore` intact; never stage `node_modules/`, `dist/`, `.env`, `*.tsbuildinfo`, or `.scratch/`.
- Keep `.env.example` default `DATABASE_URL` in sync with `docker-compose.yml` credentials.
