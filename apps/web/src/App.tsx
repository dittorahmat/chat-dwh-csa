import { FormEvent, useEffect, useState } from "react";
import { DataChart, type ChartConfig } from "./components/DataChart";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sql?: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
  chart?: ChartConfig | null;
}

const PRESET_QUESTIONS = [
  { label: "Bahan Bangunan", query: "Omzet bersih divisi Bahan Bangunan per cabang" },
  { label: "Kimia", query: "Top 5 produk Kimia dengan gross margin tertinggi" },
  { label: "FMCG", query: "Tren omzet bulanan divisi FMCG" },
  { label: "Dead Stock", query: "Daftar barang dead stock lebih dari 90 hari" },
  { label: "Aging AR", query: "Piutang jatuh tempo (Aging AR) per cabang" },
  { label: "Purchasing", query: "Rata-rata lead time supplier bulan ini" },
];

export default function App() {
  const [health, setHealth] = useState<"checking" | "ok" | "err">("checking");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Halo. Saya asisten DWH PT CSAP Distribution. Tanyakan ringkasan omzet bersih atau retur penjualan per divisi.",
    },
  ]);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => (res.ok ? setHealth("ok") : setHealth("err")))
      .catch(() => setHealth("err"));
  }, []);

  async function sendQuestion(questionText: string) {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    const history = messages
      .filter((m) => m.id !== "welcome" && !m.id.startsWith("e-"))
      .map((m) => ({
        role: m.role,
        content: m.text,
        ...(m.sql ? { sql: m.sql } : {}),
      }));

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, history }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error ?? "Gagal memproses permintaan");
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: body.answer ?? "",
          sql: body.sql,
          columns: body.columns,
          rows: body.rows,
          chart: body.chart ?? null,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Terjadi kesalahan jaringan";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: `Error: ${msg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1 className="brand-title">CSAP DWH Assistant</h1>
          <p className="brand-sub">PT CSAP Distribution — Sales &amp; Inventory Analytics</p>
        </div>
        <div className={`status-pill ${health === "ok" ? "ok" : health === "err" ? "err" : ""}`}>
          <span className="status-dot" />
          <span>
            {health === "checking"
              ? "Checking DWH..."
              : health === "ok"
                ? "DWH Connected"
                : "DWH Disconnected"}
          </span>
        </div>
      </header>

      <section className="chat-panel" aria-label="DWH Chat">
        <div className="messages">
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              <div>{m.text}</div>
              {m.chart && m.rows && m.rows.length > 0 && (
                <DataChart chart={m.chart} rows={m.rows} />
              )}
              {m.rows && m.rows.length > 0 && m.columns && m.columns.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        {m.columns.map((col) => (
                          <th key={col}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {m.rows.map((row, idx) => (
                        <tr key={idx}>
                          {m.columns!.map((col) => (
                            <td key={col}>{String(row[col] ?? "-")}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {m.sql && (
                <details className="sql-accordion">
                  <summary>Lihat SQL</summary>
                  <pre className="sql-code">
                    <code>{m.sql}</code>
                  </pre>
                </details>
              )}
            </div>
          ))}
        </div>

        <div className="preset-bar" aria-label="Contoh pertanyaan demo">
          {PRESET_QUESTIONS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="preset-chip"
              disabled={loading}
              onClick={() => void sendQuestion(preset.query)}
              title={preset.query}
            >
              <span className="preset-tag">{preset.label}</span>
              <span>{preset.query}</span>
            </button>
          ))}
        </div>

        <form className="composer" onSubmit={handleSubmit}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Contoh: Tampilkan ringkasan omzet bersih per divisi"
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()}>
            {loading ? "Mengirim..." : "Kirim"}
          </button>
        </form>
      </section>
    </main>
  );
}
