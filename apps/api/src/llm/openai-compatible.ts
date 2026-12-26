import {
  buildAutoEnrichPrompt,
  buildDashboardPrompt,
  buildSummarizePrompt,
  buildTitlePrompt,
  cleanGeneratedTitle,
  formatHistoryEntry,
  parseAutoEnrichResponse,
  parseDashboardSpecResponse,
  stripMarkdownFences,
  type ChatMessage,
  type LLMProvider,
  type ModelEnrichmentSuggestion,
} from "./provider";
import type { DashboardSpec } from "../dashboard/types";

export interface OpenAICompatibleProviderOptions {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  fetchFn?: typeof fetch;
}

interface OpenAIChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

export { stripMarkdownFences };

export class OpenAICompatibleProvider implements LLMProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: OpenAICompatibleProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://localhost:11434/v1").replace(/\/+$/, "");
    this.apiKey = options.apiKey ?? "ollama";
    this.model = options.model ?? "qwen2.5-coder:14b";
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async callChatCompletions(
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>
  ): Promise<string> {
    const url = `${this.baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers["Authorization"] = `Bearer ${this.apiKey}`;
    }

    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: 0.1,
        }),
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Failed to reach OpenAI-compatible endpoint at ${this.baseUrl}: ${detail}`
      );
    }

    const rawBody = await res.text();
    let data: OpenAIChatResponse;
    try {
      data = JSON.parse(rawBody) as OpenAIChatResponse;
    } catch {
      throw new Error(
        `OpenAI-compatible API returned invalid JSON (HTTP ${res.status})`
      );
    }

    if (!res.ok) {
      throw new Error(
        data.error?.message ?? `OpenAI-compatible API error (HTTP ${res.status})`
      );
    }

    const rawContent = data.choices?.[0]?.message?.content;
    const text = rawContent ? stripMarkdownFences(rawContent) : "";
    if (!text) {
      throw new Error("OpenAI-compatible API returned an empty response.");
    }
    return text;
  }

  async generateSQL(
    question: string,
    systemPrompt: string,
    history: ChatMessage[] = []
  ): Promise<string> {
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      ...history.map((msg) => ({
        role: msg.role,
        content: formatHistoryEntry(msg),
      })),
      { role: "user", content: question },
    ];

    return this.callChatCompletions(messages);
  }

  async summarizeResult(
    question: string,
    sql: string,
    rows: Record<string, unknown>[]
  ): Promise<string> {
    const { systemPrompt, userPrompt } = buildSummarizePrompt(question, sql, rows);

    return this.callChatCompletions([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);
  }

  async generateTitle(message: string): Promise<string> {
    const { systemPrompt, userPrompt } = buildTitlePrompt(message);
    const raw = await this.callChatCompletions([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);
    return cleanGeneratedTitle(raw, message.slice(0, 60));
  }

  async generateDashboard(
    question: string,
    systemPrompt: string,
    history: ChatMessage[] = [],
    currentDashboard?: DashboardSpec
  ): Promise<DashboardSpec> {
    const { systemPrompt: dashSystemPrompt, userPrompt } = buildDashboardPrompt(
      question,
      systemPrompt,
      currentDashboard
    );
    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: dashSystemPrompt },
      ...history.map((msg) => ({
        role: msg.role,
        content: formatHistoryEntry(msg),
      })),
      { role: "user", content: userPrompt },
    ];
    const raw = await this.callChatCompletions(messages);
    return parseDashboardSpecResponse(raw);
  }

  async enrichModelMetadata(model: {
    name: string;
    columns: Array<{ name: string; type: string }>;
  }): Promise<ModelEnrichmentSuggestion> {
    const prompt = buildAutoEnrichPrompt(model);
    const raw = await this.callChatCompletions([
      { role: "system", content: "Return strict JSON only." },
      { role: "user", content: prompt },
    ]);
    return parseAutoEnrichResponse(raw);
  }
}
