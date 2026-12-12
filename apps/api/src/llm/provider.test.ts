import { describe, expect, it } from "bun:test";
import { createLLMProvider } from "./provider";
import { GeminiProvider } from "./gemini";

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
    }) as typeof fetch;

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
    }) as typeof fetch;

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
    }) as typeof fetch;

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
