import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai-compatible";
import type { DashboardSpec } from "../dashboard/types";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sql?: string;
}

export interface LLMProvider {
  generateSQL(
    question: string,
    systemPrompt: string,
    history?: ChatMessage[]
  ): Promise<string>;
  summarizeResult(
    question: string,
    sql: string,
    rows: Record<string, unknown>[]
  ): Promise<string>;
  generateTitle?(message: string): Promise<string>;
  generateDashboard?(
    question: string,
    systemPrompt: string,
    history?: ChatMessage[],
    currentDashboard?: DashboardSpec
  ): Promise<DashboardSpec>;
  enrichModelMetadata?(model: {
    name: string;
    columns: Array<{ name: string; type: string }>;
  }): Promise<ModelEnrichmentSuggestion>;
}

export function formatHistoryEntry(msg: ChatMessage): string {
  return msg.role === "assistant" && msg.sql
    ? `SQL: ${msg.sql}\nRingkasan: ${msg.content}`
    : msg.content;
}

export function buildSummarizePrompt(
  question: string,
  sql: string,
  rows: Record<string, unknown>[]
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt =
    "Anda adalah analis data bisnis PT CSAP. Rangkum hasil query Data Warehouse berikut dalam Bahasa Indonesia yang ringkas, jelas, dan akurat berdasarkan data yang diberikan. Jangan mengarang angka yang tidak ada di data.";
  const sampleRows = rows.slice(0, 20);
  const userPrompt = `Pertanyaan user: ${question}\nSQL yang dijalankan: ${sql}\nJumlah baris: ${rows.length}\nData (maks 20 baris pertama): ${JSON.stringify(sampleRows)}`;
  return { systemPrompt, userPrompt };
}

export function buildTitlePrompt(message: string): {
  systemPrompt: string;
  userPrompt: string;
} {
  return {
    systemPrompt:
      "Buat judul singkat (3-6 kata) dalam Bahasa Indonesia untuk percakapan analitik data berikut. Balas hanya dengan judulnya saja tanpa tanda kutip, tanpa markdown, dan tanpa titik di akhir.",
    userPrompt: message,
  };
}

export function truncateTitle(title: string, maxLength = 60): string {
  const normalized = title.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 3)}...`;
}

export function cleanGeneratedTitle(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/^["'`*#\s]+|["'`*.\s]+$/g, "")
    .trim();
  if (!cleaned) return fallback;
  return truncateTitle(cleaned);
}

export function buildDashboardPrompt(
  question: string,
  systemPrompt: string,
  currentDashboard?: DashboardSpec
): { systemPrompt: string; userPrompt: string } {
  const dashboardInstruction = [
    systemPrompt,
    "",
    "TUGAS DASHBOARD BI:",
    "Hasilkan spesifikasi Dashboard multi-widget dalam format JSON VALID SAJA (tanpa markdown code fence, tanpa teks penjelasan di luar JSON).",
    "Struktur JSON:",
    '{ "title": string, "summary": string, "widgets": [ { "id": string, "type": "kpi" | "chart" | "table", "title": string, "sql": string, "span"?: number, "chartType"?: "bar" | "horizontal_bar" | "stacked_bar" | "line" | "area" | "pie" | "combo", "xKey"?: string, "yKeys"?: string[], "valueKey"?: string, "format"?: "currency" | "number" | "percent" } ] }',
    "Aturan:",
    "- Setiap widget wajib memiliki SQL SELECT read-only yang valid sesuai skema DWH di atas.",
    "- Gunakan kombinasi 2-3 widget kpi, 1-2 widget chart, dan 1 widget table bila relevan.",
    "- Untuk widget table, boleh menggunakan hingga LIMIT 500.",
  ].join("\n");

  const userPrompt = currentDashboard
    ? `Dashboard saat ini (edit/perbarui sesuai instruksi user):\n${JSON.stringify(currentDashboard)}\n\nInstruksi user: ${question}`
    : question;

  return { systemPrompt: dashboardInstruction, userPrompt };
}

export function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\r?\n?([\s\S]*?)\r?\n?```$/);
  return (fenceMatch ? fenceMatch[1] : trimmed).trim();
}

function parseJsonResilient(raw: string): unknown {
  const cleaned = stripMarkdownFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const candidate = start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    try {
      return JSON.parse(candidate);
    } catch {
      const sanitized = candidate.replace(/[\u0000-\u001F]+/g, " ");
      return JSON.parse(sanitized);
    }
  }
}

export function parseDashboardSpecResponse(raw: string): DashboardSpec {
  const parsed = parseJsonResilient(raw) as Partial<DashboardSpec>;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.widgets)) {
    throw new Error("LLM returned invalid DashboardSpec JSON: missing widgets array.");
  }
  return {
    title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : "Dashboard Analisis",
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : undefined,
    widgets: parsed.widgets.map((w, idx) => ({
      ...w,
      id: typeof w.id === "string" && w.id.trim() ? w.id.trim() : `widget-${idx + 1}`,
      type: w.type === "kpi" || w.type === "chart" || w.type === "table" ? w.type : "table",
      title: typeof w.title === "string" && w.title.trim() ? w.title.trim() : `Widget ${idx + 1}`,
      sql: typeof w.sql === "string" ? w.sql.trim() : "",
    })),
    slicer: parsed.slicer,
  };
}

export interface ModelEnrichmentSuggestion {
  description?: string;
  columns?: Array<{ name: string; description?: string }>;
  metrics?: Array<{ name: string; expression: string; description?: string }>;
}

export function buildAutoEnrichPrompt(model: {
  name: string;
  columns: Array<{ name: string; type: string }>;
}): string {
  const colList = model.columns
    .map((col) => `- ${col.name} (${col.type})`)
    .join("\n");
  return [
    "Kamu adalah data architect DWH Indonesia. Buat deskripsi bisnis singkat (Bahasa Indonesia) dan saran metrik KPI SQL untuk tabel berikut.",
    `Tabel: ${model.name}`,
    `Kolom:\n${colList}`,
    "Jawab HANYA JSON valid tanpa markdown fence dengan bentuk:",
    '{"description":"...","columns":[{"name":"...","description":"..."}],"metrics":[{"name":"snake_case","expression":"SUM(...)","description":"..."}]}',
    "Jika tabel dimensi (dim_*), metrics boleh array kosong [].",
  ].join("\n\n");
}

export function parseAutoEnrichResponse(raw: string): ModelEnrichmentSuggestion {
  const parsed = parseJsonResilient(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("LLM returned invalid auto-enrich JSON.");
  }
  return parsed as ModelEnrichmentSuggestion;
}

export async function enrichModelWithLlm(
  llm: LLMProvider,
  model: { name: string; columns: Array<{ name: string; type: string }> }
): Promise<ModelEnrichmentSuggestion> {
  if (llm.enrichModelMetadata) {
    return llm.enrichModelMetadata(model);
  }
  const prompt = buildAutoEnrichPrompt(model);
  const raw = await llm.generateSQL(prompt, "Return strict JSON only.", []);
  return parseAutoEnrichResponse(raw);
}

export function createLLMProvider(
  env: Record<string, string | undefined> = process.env
): LLMProvider {
  const providerName = (env.LLM_PROVIDER ?? "gemini").toLowerCase();

  if (providerName === "gemini") {
    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required for GeminiProvider.");
    }
    const model = env.GEMINI_MODEL ?? "gemini-2.5-flash";
    return new GeminiProvider({ apiKey, model });
  }

  if (providerName === "openai-compatible" || providerName === "on-premise") {
    return new OpenAICompatibleProvider({
      baseUrl: env.LLM_BASE_URL ?? "http://localhost:11434/v1",
      apiKey: env.LLM_API_KEY ?? "ollama",
      model: env.LLM_MODEL ?? "qwen2.5-coder:14b",
    });
  }

  throw new Error(`Unsupported LLM_PROVIDER: ${providerName}`);
}
