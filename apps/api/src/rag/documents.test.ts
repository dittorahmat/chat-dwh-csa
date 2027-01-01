import { describe, expect, test } from "bun:test";
import { chunkText, rankChunksBm25 } from "./documents";

describe("RAG document chunking & BM25 retrieval", () => {
  test("splits long text into overlapping chunks", () => {
    const text = "A".repeat(1500);
    const chunks = chunkText(text, 800, 120);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]!.length).toBe(800);
  });

  test("returns empty array for blank text", () => {
    expect(chunkText("   \n\t  ")).toEqual([]);
  });

  test("ranks matching document chunks highest with BM25", () => {
    const results = rankChunksBm25(
      "kebijakan cuti tahunan karyawan",
      [
        {
          documentId: "d1",
          title: "SOP Gudang",
          filename: "sop-gudang.pdf",
          chunkIndex: 0,
          content: "Prosedur penerimaan barang dan stok opname gudang bulanan.",
        },
        {
          documentId: "d2",
          title: "Peraturan HR",
          filename: "hr.pdf",
          chunkIndex: 0,
          content: "Kebijakan cuti tahunan karyawan tetap adalah 12 hari kerja per tahun.",
        },
      ],
      3,
    );

    expect(results.length).toBe(1);
    expect(results[0]!.documentId).toBe("d2");
    expect(results[0]!.score).toBeGreaterThan(0);
    expect(results[0]!.snippet).toContain("cuti tahunan");
  });
});
