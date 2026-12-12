import type { ChatMessage, LLMProvider } from "./provider";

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

    const res = await this.fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        messages,
        temperature: 0.1,
      }),
    });

    const data = (await res.json()) as OpenAIChatResponse;
    if (!res.ok) {
      throw new Error(data.error?.message ?? `OpenAI-compatible API error (${res.status})`);
    }

    const text = data.choices?.[0]?.message?.content?.trim();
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
        content:
          msg.role === "assistant" && msg.sql
            ? `SQL: ${msg.sql}\nRingkasan: ${msg.content}`
            : msg.content,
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
    const systemPrompt =
      "Anda adalah analis data bisnis PT CSAP. Rangkum hasil query Data Warehouse berikut dalam Bahasa Indonesia yang ringkas, jelas, dan akurat berdasarkan data yang diberikan. Jangan mengarang angka yang tidak ada di data.";
    const sampleRows = rows.slice(0, 20);
    const userPrompt = `Pertanyaan user: ${question}\nSQL yang dijalankan: ${sql}\nJumlah baris: ${rows.length}\nData (maks 20 baris pertama): ${JSON.stringify(sampleRows)}`;

    return this.callChatCompletions([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);
  }
}
