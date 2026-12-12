import { FormEvent, useEffect, useState } from "react";

interface DwhRow {
  nama_divisi: string;
  total_omzet_bersih: string;
  total_retur: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  data?: DwhRow[];
}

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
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
          text: body.reply,
          data: body.data,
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
              {m.data && m.data.length > 0 && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Divisi</th>
                      <th>Omzet Bersih</th>
                      <th>Retur</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.data.map((row) => (
                      <tr key={row.nama_divisi}>
                        <td>{row.nama_divisi}</td>
                        <td>Rp {Number(row.total_omzet_bersih).toLocaleString("id-ID")}</td>
                        <td>Rp {Number(row.total_retur).toLocaleString("id-ID")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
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
