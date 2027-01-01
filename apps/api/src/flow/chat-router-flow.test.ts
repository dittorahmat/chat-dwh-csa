import { describe, expect, test } from "bun:test";
import { parseRouteDecision, runChatRouterFlow } from "./chat-router-flow";
import { SemanticDictionary } from "../semantic/dictionary";
import type { LLMProvider } from "../llm/provider";

const semanticDictionary = new SemanticDictionary();
const registry = semanticDictionary.getRegistry();

describe("parseRouteDecision", () => {
  test("parses dwh, pdf, hybrid and defaults malformed text to dwh", () => {
    expect(parseRouteDecision("dwh")).toBe("dwh");
    expect(parseRouteDecision("pdf")).toBe("pdf");
    expect(parseRouteDecision("HYBRID")).toBe("hybrid");
    expect(parseRouteDecision("tidak yakin")).toBe("dwh");
  });
});

describe("runChatRouterFlow", () => {
  test("skips router and runs DWH directly when user has no PDF documents", async () => {
    const llm: LLMProvider = {
      generateSQL: async () => "SELECT tanggal FROM fact_penjualan LIMIT 5",
      summarizeResult: async () => "Penjualan OK",
    };

    const outcome = await runChatRouterFlow({
      llm,
      message: "penjualan hari ini",
      documentTitles: [],
      retrieveChunks: async () => [],
      dwhDeps: {
        llm,
        executeQuery: async () => ({
          columns: ["tanggal"],
          rows: [{ tanggal: "2025-01-01" }],
        }),
        registry,
        semanticDictionary,
        systemPrompt: "sys",
        history: [],
        message: "penjualan hari ini",
      },
    });

    expect(outcome.route).toBe("dwh");
    if (outcome.route === "dwh") {
      expect(outcome.dwhOutcome.status).toBe("ok");
    }
  });

  test("routes to pdf branch and returns source citations", async () => {
    let call = 0;
    const llm: LLMProvider = {
      generateSQL: async () => "SELECT 1",
      summarizeResult: async () => {
        call += 1;
        return call === 1 ? "pdf" : "Cuti tahunan adalah 12 hari [1].";
      },
    };

    const outcome = await runChatRouterFlow({
      llm,
      message: "berapa jatah cuti tahunan?",
      documentTitles: ["Peraturan HR"],
      retrieveChunks: async () => [
        {
          documentId: "d1",
          title: "Peraturan HR",
          filename: "hr.pdf",
          chunkIndex: 0,
          snippet: "Cuti tahunan karyawan tetap 12 hari kerja.",
          score: 2.1,
        },
      ],
      dwhDeps: {
        llm,
        executeQuery: async () => ({ columns: [], rows: [] }),
        registry,
        semanticDictionary,
        systemPrompt: "sys",
        history: [],
        message: "berapa jatah cuti tahunan?",
      },
    });

    expect(outcome.route).toBe("pdf");
    expect(outcome.sources).toHaveLength(1);
    if (outcome.route === "pdf") {
      expect(outcome.answer).toContain("12 hari");
    }
  });

  test("routes to hybrid branch combining DWH outcome and PDF citations", async () => {
    const llm: LLMProvider = {
      generateSQL: async () => "SELECT tanggal, total_penjualan FROM fact_penjualan LIMIT 5",
      summarizeResult: async (prompt) => {
        if (prompt.includes("Tentukan sumber terbaik")) return "hybrid";
        if (prompt.includes("Gabungkan hasil data DWH")) return "Gabungan DWH + PDF OK";
        return "DWH OK";
      },
    };

    const outcome = await runChatRouterFlow({
      llm,
      message: "apakah penjualan sudah sesuai target di dokumen?",
      documentTitles: ["Target 2025"],
      retrieveChunks: async () => [
        {
          documentId: "d2",
          title: "Target 2025",
          filename: "target.pdf",
          chunkIndex: 0,
          snippet: "Target penjualan bulanan adalah 100 juta.",
          score: 1.8,
        },
      ],
      dwhDeps: {
        llm,
        executeQuery: async () => ({
          columns: ["tanggal", "total_penjualan"],
          rows: [{ tanggal: "2025-01-01", total_penjualan: 120000000 }],
        }),
        registry,
        semanticDictionary,
        systemPrompt: "sys",
        history: [],
        message: "apakah penjualan sudah sesuai target di dokumen?",
      },
    });

    expect(outcome.route).toBe("hybrid");
    expect(outcome.sources).toHaveLength(1);
    if (outcome.route === "hybrid") {
      expect(outcome.answer).toBe("Gabungan DWH + PDF OK");
      expect(outcome.dwhOutcome.status).toBe("ok");
    }
  });
});
