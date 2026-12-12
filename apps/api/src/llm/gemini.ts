import type { ChatMessage, LLMProvider } from "./provider";

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  fetchFn?: typeof fetch;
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
  private readonly fetchFn: typeof fetch;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? "gemini-2.5-flash";
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async callGemini(
    systemPrompt: string,
    contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>
  ): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.1 },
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
        parts: [
          {
            text:
              msg.role === "assistant" && msg.sql
                ? `SQL: ${msg.sql}\nRingkasan: ${msg.content}`
                : msg.content,
          },
        ],
      }));
    contents.push({ role: "user", parts: [{ text: question }] });
    return this.callGemini(systemPrompt, contents);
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
    return this.callGemini(systemPrompt, [{ role: "user", parts: [{ text: userPrompt }] }]);
  }
}
