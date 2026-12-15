# Client-Side Export (XLSX + Chart Image) and Curated Proactive Insights

**Status:** accepted

We decided to: (1) render chart image exports (`PNG`/`JPG`) and `.xlsx` workbooks with embedded chart images on the **client-side** (browser) using Canvas + `exceljs`, and (2) power **proactive anomaly insight cards** via **curated deterministic SQL queries** combined with **24-hour cached Hybrid AI synthesis** (with graceful fallback to deterministic cards), while reserving **multi-query LLM drill-down** (max 2–3 queries) for evaluative/comparative chat questions.

## Considered Options
- **Server-side export** (e.g., Puppeteer/Sharp + server `.xlsx` generation): rejected because it adds heavy binary dependencies incompatible with Cloudflare Workers and increases server memory/CPU load.
- **LLM-generated proactive insights on page load**: rejected due to latency, token cost, and non-determinism on every initial load.

## Consequences
- `apps/web` handles SVG-to-Canvas rasterization and `.xlsx` assembly, keeping `apps/api` stateless and Cloudflare Workers–compatible.
- Proactive insight thresholds (e.g., retur >20%, DOI <7 days, dead stock >90 days, AR >60/90 days, omzet/margin drop >15%) are deterministic and fast; when an LLM is available, raw signals are synthesized into cross-domain prioritized cards and cached in memory for 24 hours (`?refresh=true` bypasses cache), falling back to deterministic cards on LLM failure.
