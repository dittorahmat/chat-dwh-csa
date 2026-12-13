import { describe, expect, it } from "bun:test";
import { createLLMProvider } from "./provider";
import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai-compatible";

describe("LLMProvider & GeminiProvider", () => {
  it("createLLMProvider throws when GEMINI_API_KEY is missing", () => {
    expect(() => createLLMProvider({ LLM_PROVIDER: "gemini" })).toThrow("GEMINI_API_KEY");
  });

  it("createLLMProvider returns GeminiProvider when GEMINI_API_KEY is provided", () => {
    const provider = createLLMProvider({
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-key",
      GEMINI_MODEL: "gemini-2.5-flash",
    });
    expect(provider).toBeInstanceOf(GeminiProvider);
  });

  it("GeminiProvider.generateSQL sends prompt to Gemini API and returns SQL text", async () => {
    let capturedUrl = "";
    const mockFetch = (async (url: string | URL | Request) => {
      capturedUrl = String(url);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "SELECT nama_divisi FROM dim_divisi LIMIT 10" }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn: mockFetch,
    });

    const sql = await provider.generateSQL("Tampilkan semua divisi", "SCHEMA PROMPT");
    expect(capturedUrl).toContain("gemini-2.5-flash:generateContent");
    expect(capturedUrl).toContain("key=test-key");
    expect(sql).toBe("SELECT nama_divisi FROM dim_divisi LIMIT 10");
  });

  it("GeminiProvider.summarizeResult summarizes query rows in Indonesian", async () => {
    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Terdapat 1 divisi yaitu Bahan Bangunan." }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn: mockFetch,
    });

    const summary = await provider.summarizeResult(
      "Tampilkan divisi",
      "SELECT nama_divisi FROM dim_divisi LIMIT 10",
      [{ nama_divisi: "Bahan Bangunan" }]
    );
    expect(summary).toContain("Bahan Bangunan");
  });

  it("GeminiProvider.generateSQL includes conversation history in Gemini contents", async () => {
    let capturedBody: { contents?: Array<{ role: string; parts: Array<{ text: string }> }> } = {};
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "SELECT nama_toko FROM dim_pelanggan WHERE cabang_id = 2 LIMIT 100" }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn: mockFetch,
    });

    await provider.generateSQL("Filter khusus cabang Surabaya", "SCHEMA PROMPT", [
      { role: "user", content: "Tampilkan semua pelanggan" },
      {
        role: "assistant",
        content: "Berikut daftar pelanggan.",
        sql: "SELECT nama_toko FROM dim_pelanggan LIMIT 100",
      },
    ]);

    expect(capturedBody.contents?.length).toBe(3);
    expect(capturedBody.contents?.[0]?.role).toBe("user");
    expect(capturedBody.contents?.[0]?.parts[0]?.text).toContain("Tampilkan semua pelanggan");
    expect(capturedBody.contents?.[1]?.role).toBe("model");
    expect(capturedBody.contents?.[1]?.parts[0]?.text).toContain("SELECT nama_toko FROM dim_pelanggan LIMIT 100");
    expect(capturedBody.contents?.[2]?.role).toBe("user");
    expect(capturedBody.contents?.[2]?.parts[0]?.text).toBe("Filter khusus cabang Surabaya");
  });
});

describe("OpenAICompatibleProvider", () => {
  it("createLLMProvider returns OpenAICompatibleProvider for openai-compatible and on-premise", () => {
    const p1 = createLLMProvider({
      LLM_PROVIDER: "openai-compatible",
      LLM_BASE_URL: "http://localhost:11434/v1",
      LLM_MODEL: "qwen2.5-coder:14b",
      LLM_API_KEY: "ollama",
    });
    expect(p1).toBeInstanceOf(OpenAICompatibleProvider);

    const p2 = createLLMProvider({
      LLM_PROVIDER: "on-premise",
    });
    expect(p2).toBeInstanceOf(OpenAICompatibleProvider);
  });

  it("generateSQL sends OpenAI-compatible chat/completions request with history and returns SQL", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: {
      model?: string;
      messages?: Array<{ role: string; content: string }>;
    } = {};

    const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "SELECT nama_divisi FROM dim_divisi LIMIT 10",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      baseUrl: "http://localhost:11434/v1/",
      apiKey: "ollama",
      model: "qwen2.5-coder:14b",
      fetchFn: mockFetch,
    });

    const sql = await provider.generateSQL("Filter Surabaya", "SCHEMA PROMPT", [
      { role: "user", content: "Tampilkan pelanggan" },
      { role: "assistant", content: "Berikut daftar.", sql: "SELECT * FROM dim_pelanggan LIMIT 10" },
    ]);

    expect(capturedUrl).toBe("http://localhost:11434/v1/chat/completions");
    expect(capturedHeaders["Authorization"]).toBe("Bearer ollama");
    expect(capturedBody.model).toBe("qwen2.5-coder:14b");
    expect(capturedBody.messages?.length).toBe(4);
    expect(capturedBody.messages?.[0]).toEqual({ role: "system", content: "SCHEMA PROMPT" });
    expect(capturedBody.messages?.[1]).toEqual({ role: "user", content: "Tampilkan pelanggan" });
    expect(capturedBody.messages?.[2]?.role).toBe("assistant");
    expect(capturedBody.messages?.[2]?.content).toContain("SELECT * FROM dim_pelanggan LIMIT 10");
    expect(capturedBody.messages?.[3]).toEqual({ role: "user", content: "Filter Surabaya" });
    expect(sql).toBe("SELECT nama_divisi FROM dim_divisi LIMIT 10");
  });

  it("summarizeResult summarizes query rows in Indonesian", async () => {
    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "Total omzet Bahan Bangunan mencapai Rp 1,2 miliar.",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      fetchFn: mockFetch,
    });

    const summary = await provider.summarizeResult(
      "Berapa omzet Bahan Bangunan?",
      "SELECT omzet FROM fact_penjualan LIMIT 10",
      [{ omzet: 1200000000 }]
    );
    expect(summary).toContain("1,2 miliar");
  });

  it("strips markdown fences and whitespace from generateSQL and summarizeResult", async () => {
    const mockFetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "  ```sql\nSELECT nama_divisi FROM dim_divisi LIMIT 10;\n```  ",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider = new OpenAICompatibleProvider({ fetchFn: mockFetch });
    const sql = await provider.generateSQL("Tampilkan divisi", "SCHEMA PROMPT");
    expect(sql).toBe("SELECT nama_divisi FROM dim_divisi LIMIT 10;");

    const jsonFencedFetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "\n```json\n{\"summary\": \"Total 10\"}\n```\n",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const provider2 = new OpenAICompatibleProvider({ fetchFn: jsonFencedFetch });
    const summary = await provider2.summarizeResult("Q", "SELECT 1", []);
    expect(summary).toBe('{"summary": "Total 10"}');
  });

  it("throws a clear, actionable error on malformed JSON response", async () => {
    const mockFetch = (async () => {
      return new Response("<html>502 Bad Gateway</html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      });
    }) as unknown as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      baseUrl: "http://localhost:11434/v1",
      fetchFn: mockFetch,
    });

    await expect(provider.generateSQL("Q", "SCHEMA")).rejects.toThrow(
      /invalid JSON|HTTP 502/i
    );
  });

  it("throws a clear, actionable error on HTTP error or network/timeout failure", async () => {
    const httpErrorFetch = (async () => {
      return new Response(
        JSON.stringify({ error: { message: "Model not found" } }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const p1 = new OpenAICompatibleProvider({ fetchFn: httpErrorFetch });
    await expect(p1.generateSQL("Q", "SCHEMA")).rejects.toThrow("Model not found");

    const timeoutFetch = (async () => {
      const err = new Error("The operation timed out");
      err.name = "TimeoutError";
      throw err;
    }) as unknown as typeof fetch;

    const p2 = new OpenAICompatibleProvider({
      baseUrl: "http://localhost:11434/v1",
      fetchFn: timeoutFetch,
    });
    await expect(p2.generateSQL("Q", "SCHEMA")).rejects.toThrow(
      /timed out|unreachable|http:\/\/localhost:11434\/v1/i
    );
  });
});
