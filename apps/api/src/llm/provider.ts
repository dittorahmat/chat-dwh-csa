import { GeminiProvider } from "./gemini";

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

  throw new Error(`Unsupported LLM_PROVIDER: ${providerName}`);
}
