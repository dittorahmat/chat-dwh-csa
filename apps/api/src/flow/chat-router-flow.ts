import { Flow, Node } from "./pocketflow";
import type { LLMProvider } from "../llm/provider";
import type { RagSourceCitation } from "../rag/documents";
import { runTextToSqlFlow, type TextToSqlDeps, type TextToSqlOutcome } from "./text-to-sql-flow";

export type ChatRouteDecision = "dwh" | "pdf" | "hybrid";

export interface ChatRouterDeps {
  llm: LLMProvider;
  message: string;
  documentTitles: string[];
  retrieveChunks: (query: string) => Promise<RagSourceCitation[]>;
  dwhDeps: TextToSqlDeps;
}

export type ChatRouterOutcome =
  | { route: "dwh"; dwhOutcome: TextToSqlOutcome; sources: RagSourceCitation[] }
  | { route: "pdf"; answer: string; sources: RagSourceCitation[] }
  | {
      route: "hybrid";
      dwhOutcome: TextToSqlOutcome;
      answer: string;
      sources: RagSourceCitation[];
    };

interface RouterShared extends Record<string, unknown> {
  deps: ChatRouterDeps;
  decision: ChatRouteDecision;
  sources: RagSourceCitation[];
  dwhOutcome?: TextToSqlOutcome;
  answer?: string;
  outcome?: ChatRouterOutcome;
}

export function parseRouteDecision(raw: string): ChatRouteDecision {
  const normalized = raw.trim().toLowerCase();
  if (normalized.includes("hybrid")) return "hybrid";
  if (normalized.includes("pdf") && !normalized.includes("dwh")) return "pdf";
  if (normalized.startsWith("pdf")) return "pdf";
  return "dwh";
}

function formatPdfContext(sources: RagSourceCitation[]): string {
  if (sources.length === 0) return "(Tidak ada potongan dokumen PDF yang relevan.)";
  return sources
    .map(
      (s, i) =>
        `[${i + 1}] ${s.title} (${s.filename}, chunk #${s.chunkIndex}):\n${s.snippet}`,
    )
    .join("\n\n");
}

class RouterNode extends Node<RouterShared> {
  override async prep(shared: RouterShared) {
    return {
      llm: shared.deps.llm,
      message: shared.deps.message,
      documentTitles: shared.deps.documentTitles,
    };
  }

  override async exec(input: {
    llm: LLMProvider;
    message: string;
    documentTitles: string[];
  }): Promise<ChatRouteDecision> {
    if (input.documentTitles.length === 0) {
      return "dwh";
    }
    const routerPrompt = [
      "Tentukan sumber terbaik untuk menjawab pertanyaan user:",
      "- Balas 'dwh' jika pertanyaan tentang angka transaksi, penjualan, stok, pembelian, keuangan, atau data tabel DWH.",
      "- Balas 'pdf' jika pertanyaan tentang SOP, kebijakan, aturan, panduan, kontrak, atau isi dokumen PDF.",
      "- Balas 'hybrid' jika pertanyaan membutuhkan gabungan data angka DWH DAN konteks/aturan dari dokumen PDF.",
      `Daftar dokumen PDF user: ${input.documentTitles.join(", ")}`,
      "Balas HANYA satu kata: dwh, pdf, atau hybrid.",
    ].join("\n");

    try {
      const raw = await input.llm.summarizeResult(
        `${routerPrompt}\n\nPertanyaan: ${input.message}`,
        "",
        [],
      );
      return parseRouteDecision(raw);
    } catch {
      return "dwh";
    }
  }

  override async post(shared: RouterShared, _prep: unknown, decision: ChatRouteDecision) {
    shared.decision = decision;
    return decision;
  }
}

class DwhOnlyNode extends Node<RouterShared> {
  override async prep(shared: RouterShared) {
    return shared.deps.dwhDeps;
  }

  override async exec(dwhDeps: TextToSqlDeps) {
    return runTextToSqlFlow(dwhDeps);
  }

  override async post(shared: RouterShared, _prep: unknown, dwhOutcome: TextToSqlOutcome) {
    shared.dwhOutcome = dwhOutcome;
    shared.outcome = { route: "dwh", dwhOutcome, sources: [] };
    return "default";
  }
}

class PdfOnlyNode extends Node<RouterShared> {
  override async prep(shared: RouterShared) {
    return shared.deps;
  }

  override async exec(deps: ChatRouterDeps) {
    const sources = await deps.retrieveChunks(deps.message);
    const context = formatPdfContext(sources);
    const answer = await deps.llm.summarizeResult(
      `Jawab pertanyaan user berdasarkan kutipan dokumen PDF berikut secara akurat dan ringkas dalam Bahasa Indonesia. Sertakan rujukan nomor dokumen [1], [2], dst.\n\n${context}\n\nPertanyaan: ${deps.message}`,
      "",
      [],
    );
    return { answer, sources };
  }

  override async post(
    shared: RouterShared,
    _prep: unknown,
    execRes: { answer: string; sources: RagSourceCitation[] },
  ) {
    shared.sources = execRes.sources;
    shared.answer = execRes.answer;
    shared.outcome = {
      route: "pdf",
      answer: execRes.answer,
      sources: execRes.sources,
    };
    return "default";
  }
}

class HybridNode extends Node<RouterShared> {
  override async prep(shared: RouterShared) {
    return shared.deps;
  }

  override async exec(deps: ChatRouterDeps) {
    const [dwhOutcome, sources] = await Promise.all([
      runTextToSqlFlow(deps.dwhDeps),
      deps.retrieveChunks(deps.message),
    ]);
    const pdfContext = formatPdfContext(sources);
    const dwhSummary =
      dwhOutcome.status === "ok"
        ? `Jawaban DWH:\n${dwhOutcome.answer}\nSQL:\n${dwhOutcome.sql}`
        : `Status DWH: ${dwhOutcome.status}`;

    const answer = await deps.llm.summarizeResult(
      `Gabungkan hasil data DWH dan kutipan dokumen PDF berikut untuk menjawab pertanyaan user secara menyeluruh dalam Bahasa Indonesia.\n\n${dwhSummary}\n\nDokumen PDF:\n${pdfContext}\n\nPertanyaan: ${deps.message}`,
      dwhOutcome.status === "ok" ? dwhOutcome.sql : "",
      dwhOutcome.status === "ok" ? dwhOutcome.rows : [],
    );

    return { dwhOutcome, answer, sources };
  }

  override async post(
    shared: RouterShared,
    _prep: unknown,
    execRes: {
      dwhOutcome: TextToSqlOutcome;
      answer: string;
      sources: RagSourceCitation[];
    },
  ) {
    shared.dwhOutcome = execRes.dwhOutcome;
    shared.sources = execRes.sources;
    shared.answer = execRes.answer;
    shared.outcome = {
      route: "hybrid",
      dwhOutcome: execRes.dwhOutcome,
      answer: execRes.answer,
      sources: execRes.sources,
    };
    return "default";
  }
}

export async function runChatRouterFlow(
  deps: ChatRouterDeps,
): Promise<ChatRouterOutcome> {
  if (deps.documentTitles.length === 0) {
    const dwhOutcome = await runTextToSqlFlow(deps.dwhDeps);
    return { route: "dwh", dwhOutcome, sources: [] };
  }

  const routerNode = new RouterNode();
  const dwhNode = new DwhOnlyNode();
  const pdfNode = new PdfOnlyNode();
  const hybridNode = new HybridNode();

  routerNode.next(dwhNode, "dwh");
  routerNode.next(pdfNode, "pdf");
  routerNode.next(hybridNode, "hybrid");

  const shared: RouterShared = {
    deps,
    decision: "dwh",
    sources: [],
  };

  await new Flow<RouterShared>(routerNode).run(shared);
  return (
    shared.outcome ?? {
      route: "dwh",
      dwhOutcome: await runTextToSqlFlow(deps.dwhDeps),
      sources: [],
    }
  );
}
