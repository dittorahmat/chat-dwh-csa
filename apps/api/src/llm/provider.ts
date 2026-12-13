import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai-compatible";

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
