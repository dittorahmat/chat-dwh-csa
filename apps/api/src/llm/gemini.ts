import {
  buildAutoEnrichPrompt,
  buildDashboardPrompt,
  buildSummarizePrompt,
  buildTitlePrompt,
  cleanGeneratedTitle,
  formatHistoryEntry,
  parseAutoEnrichResponse,
  parseDashboardSpecResponse,
  type ChatMessage,
  type LLMProvider,
  type ModelEnrichmentSuggestion,
} from "./provider";
import type { DashboardSpec } from "../dashboard/types";

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  fetchFn?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string };
}

export class GeminiProvider implements LLMProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchFn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? "gemini-2.5-flash";
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
  }

  private async callGemini(
    systemPrompt: string,
    contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>,
    generationConfig: Record<string, unknown> = { temperature: 0.1 }
  ): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig,
      }),
    });

    const data = (await res.json()) as GeminiResponse;
    if (!res.ok) {
      throw new Error(data.error?.message ?? `Gemini API error (${res.status})`);
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      throw new Error("Gemini API returned an empty response.");
    }
    return text;
  }

  async generateSQL(
    question: string,
    systemPrompt: string,
    history: ChatMessage[] = []
  ): Promise<string> {
    const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> =
      history.map((msg) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: formatHistoryEntry(msg) }],
      }));
    contents.push({ role: "user", parts: [{ text: question }] });
    return this.callGemini(systemPrompt, contents);
  }

  async summarizeResult(
    question: string,
    sql: string,
    rows: Record<string, unknown>[]
  ): Promise<string> {
    const { systemPrompt, userPrompt } = buildSummarizePrompt(question, sql, rows);
    return this.callGemini(systemPrompt, [{ role: "user", parts: [{ text: userPrompt }] }]);
  }

  async generateTitle(message: string): Promise<string> {
    const { systemPrompt, userPrompt } = buildTitlePrompt(message);
    const raw = await this.callGemini(systemPrompt, [
      { role: "user", parts: [{ text: userPrompt }] },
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
    const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> =
      history.map((msg) => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: formatHistoryEntry(msg) }],
      }));
    contents.push({ role: "user", parts: [{ text: userPrompt }] });
    const raw = await this.callGemini(dashSystemPrompt, contents, {
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: 4096,
    });
    return parseDashboardSpecResponse(raw);
  }

  async enrichModelMetadata(model: {
    name: string;
    columns: Array<{ name: string; type: string }>;
  }): Promise<ModelEnrichmentSuggestion> {
    const prompt = buildAutoEnrichPrompt(model);
    const raw = await this.callGemini(
      "Return strict JSON only.",
      [{ role: "user", parts: [{ text: prompt }] }],
      { responseMimeType: "application/json", temperature: 0.1 }
    );
    return parseAutoEnrichResponse(raw);
  }
}
