import { describe, expect, test } from "bun:test";
import { runTextToSqlFlow } from "./text-to-sql-flow";
import { SemanticDictionary } from "../semantic/dictionary";
import type { LLMProvider } from "../llm/provider";

const semanticDictionary = new SemanticDictionary();
const registry = semanticDictionary.getRegistry();

function makeMockLlm(sqlSequence: string[]): LLMProvider {
  let idx = 0;
  return {
    generateSQL: async () => {
      const next = sqlSequence[Math.min(idx, sqlSequence.length - 1)]!;
      idx += 1;
      return next;
    },
    summarizeResult: async () => "Summary OK",
  };
}

describe("runTextToSqlFlow", () => {
  test("succeeds on first try for valid SQL", async () => {
    const outcome = await runTextToSqlFlow({
      llm: makeMockLlm(["SELECT tanggal, total_penjualan FROM fact_penjualan LIMIT 10"]),
      executeQuery: async () => ({
        columns: ["tanggal", "total_penjualan"],
        rows: [{ tanggal: "2025-01-01", total_penjualan: 1000 }],
      }),
      registry,
      semanticDictionary,
      systemPrompt: "sys",
      history: [],
      message: "penjualan hari ini",
    });

    expect(outcome.status).toBe("ok");
    if (outcome.status === "ok") {
      expect(outcome.attempts).toBe(1);
      expect(outcome.answer).toBe("Summary OK");
      expect(outcome.rows).toHaveLength(1);
    }
  });

  test("retries on DB execution error and succeeds on attempt 2", async () => {
    let queryCalls = 0;
    const prompts: string[] = [];
    const llm: LLMProvider = {
      generateSQL: async (msg) => {
        prompts.push(msg);
        return queryCalls === 0
          ? "SELECT bad_col FROM fact_penjualan LIMIT 10"
          : "SELECT tanggal FROM fact_penjualan LIMIT 10";
      },
      summarizeResult: async () => "Recovered OK",
    };

    const outcome = await runTextToSqlFlow({
      llm,
      executeQuery: async () => {
        queryCalls += 1;
        if (queryCalls === 1) {
          throw new Error('column "bad_col" does not exist');
        }
        return { columns: ["tanggal"], rows: [{ tanggal: "2025-01-01" }] };
      },
      registry,
      semanticDictionary,
      systemPrompt: "sys",
      history: [],
      message: "cek tanggal penjualan",
    });

    expect(outcome.status).toBe("ok");
    if (outcome.status === "ok") {
      expect(outcome.attempts).toBe(2);
      expect(outcome.answer).toBe("Recovered OK");
    }
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('column "bad_col" does not exist');
  });

  test("stops with execution_error after exhausting max 2 retries", async () => {
    let llmCalls = 0;
    const llm: LLMProvider = {
      generateSQL: async () => {
        llmCalls += 1;
        return "SELECT tanggal FROM fact_penjualan LIMIT 10";
      },
      summarizeResult: async () => "Should not run",
    };

    const outcome = await runTextToSqlFlow({
      llm,
      executeQuery: async () => {
        throw new Error("DB syntax error");
      },
      registry,
      semanticDictionary,
      systemPrompt: "sys",
      history: [],
      message: "penjualan",
    });

    expect(outcome.status).toBe("execution_error");
    expect(outcome.attempts).toBe(3); // initial + 2 retries
    expect(llmCalls).toBe(3);
    if (outcome.status === "execution_error") {
      expect(outcome.error).toBe("DB syntax error");
    }
  });

  test("retries on forbidden SQL validation error up to max 2 retries", async () => {
    let calls = 0;
    const llm: LLMProvider = {
      generateSQL: async () => {
        calls += 1;
        return "DELETE FROM fact_penjualan";
      },
      summarizeResult: async () => "Should not run",
    };

    const outcome = await runTextToSqlFlow({
      llm,
      executeQuery: async () => ({ columns: [], rows: [] }),
      registry,
      semanticDictionary,
      systemPrompt: "sys",
      history: [],
      message: "hapus data",
    });

    expect(outcome.status).toBe("validation_error");
    expect(outcome.attempts).toBe(3);
    expect(calls).toBe(3);
  });
});
