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
