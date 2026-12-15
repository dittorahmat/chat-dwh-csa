import type { SemanticDictionary } from "../semantic/dictionary";
import { validateSQL } from "../sql/validator";
import type { ChatMessage, LLMProvider } from "../llm/provider";

export interface DrillDownQueryResult {
  dimension: string;
  sql: string;
  rows: Record<string, unknown>[];
  columns: string[];
}

export interface DrillDownResult {
  triggered: boolean;
  breakdowns: DrillDownQueryResult[];
}

const EVALUATIVE_PATTERNS: RegExp[] = [
  /\bkenapa\b/i,
  /\bmengapa\b/i,
  /\bpenyebab\b/i,
  /\bfaktor\b/i,
  /\bakar\s+masalah\b/i,
  /\bturun\b/i,
  /\bpenurunan\b/i,
  /\banjlok\b/i,
  /\bmerosot\b/i,
  /\bdrop\b/i,
  /\bnaik\b/i,
  /\bkenaikan\b/i,
  /\blonjakan\b/i,
  /\bmelonjak\b/i,
  /\bbandingkan\b/i,
  /\bperbandingan\b/i,
  /\bdibanding\b/i,
  /\bvs\b/i,
  /\bversus\b/i,
  /\banomali\b/i,
  /\btidak\s+normal\b/i,
  /\bjanggal\b/i,
];

const BREAKDOWN_DIMENSIONS = ["Divisi", "Principal", "Cabang", "Pelanggan"] as const;

/**
 * Detects whether a user question is evaluative or comparative
 * (e.g. asking "kenapa", "turun", "naik", "penyebab", "bandingkan", "anomali").
 */
export function isEvaluativeOrComparativeQuestion(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed) return false;
  return EVALUATIVE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Selects up to 2 breakdown dimensions that are not already the obvious
 * primary grouping in the primary SQL query.
 */
export function selectBreakdownDimensions(primarySql: string, maxCount = 2): string[] {
  const lowerSql = primarySql.toLowerCase();
  const candidates = BREAKDOWN_DIMENSIONS.filter(
    (dim) => !lowerSql.includes(dim.toLowerCase())
  );
  const pool = candidates.length >= maxCount ? candidates : [...BREAKDOWN_DIMENSIONS];
  return pool.slice(0, maxCount);
}

export interface ExecuteDrillDownParams {
  message: string;
  primarySql: string;
  systemPrompt: string;
  history?: ChatMessage[];
  llm: LLMProvider;
  semanticDictionary: SemanticDictionary;
  executeQuery: (sql: string) => Promise<{ rows: Record<string, unknown>[]; columns: string[] }>;
  maxBreakdowns?: number;
}

/**
 * Runs up to 2 lightweight read-only breakdown SQL queries (by Divisi, Principal,
 * Cabang, or Pelanggan) when an evaluative/comparative question is detected.
 * Enforces `validateSQL` on every sub-query and degrades gracefully on failure.
 */
export async function executeAutoDrillDown(
  params: ExecuteDrillDownParams
): Promise<DrillDownResult> {
  const {
    message,
    primarySql,
    systemPrompt,
    history,
    llm,
    semanticDictionary,
    executeQuery,
    maxBreakdowns = 2,
  } = params;

  if (!isEvaluativeOrComparativeQuestion(message)) {
    return { triggered: false, breakdowns: [] };
  }

  const dimensions = selectBreakdownDimensions(primarySql, Math.min(maxBreakdowns, 2));
  const registry = semanticDictionary.getRegistry();

  const settled = await Promise.all(
    dimensions.map(async (dimension): Promise<DrillDownQueryResult | null> => {
      try {
        const subQuestion = `${message} (buatkan query breakdown ringkas per ${dimension}, maksimal 10 baris teratas)`;
        const rawSubSql = await llm.generateSQL(subQuestion, systemPrompt, history);
        const validation = validateSQL(rawSubSql, registry);
        if (!validation.valid || !validation.sql) {
          return null;
        }
        const { rows, columns } = await executeQuery(validation.sql);
        return {
          dimension,
          sql: validation.sql,
          rows,
          columns,
        };
      } catch {
        // Degrade gracefully if a secondary query fails
        return null;
      }
    })
  );

  const breakdowns = settled.filter((item): item is DrillDownQueryResult => item !== null);
  return { triggered: true, breakdowns };
}

/**
 * Enriches the user question with drill-down breakdown data so the LLM
 * summarizes root-cause contributors and actionable next steps.
 */
export function buildDrillDownSynthesisPrompt(
  message: string,
  breakdowns: DrillDownQueryResult[]
): string {
  if (breakdowns.length === 0) {
    return message;
  }

  const sections = breakdowns.map((b) => {
    const preview = b.rows.slice(0, 10);
    return `- Breakdown per ${b.dimension} (${b.rows.length} baris): ${JSON.stringify(preview)}`;
  });

  return [
    message,
    "",
    "[Konteks Drill-Down Otomatis — Jelaskan akar penyebab/kontributor utama berdasarkan breakdown berikut dan berikan saran tindak lanjut yang konkret:]",
    ...sections,
  ].join("\n");
}
