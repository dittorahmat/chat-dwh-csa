import { useEffect, useState } from "react";

export interface RagDocumentSummary {
  id: string;
  title: string;
  filename: string;
  chunkCount: number;
  createdAt: string;
}

interface DocumentsModalProps {
  open: boolean;
  onClose: () => void;
  apiBase?: string;
}

/**
 * Lightweight browser-side text extractor for PDFs and text files.
 * Extracts readable text runs without adding heavy client bundle dependencies.
 */
async function extractTextInBrowser(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return file.text();
  }
  const buffer = await file.arrayBuffer();
  const raw = new TextDecoder("latin1").decode(buffer);

  // Extract parenthesized literal strings inside PDF text streams (BT ... ET)
  const matches: string[] = [];
  const parenRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(raw)) !== null) {
    const cleaned = match[1]!
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\")
      .trim();
    if (cleaned.length >= 2 && /[A-Za-z0-9]/.test(cleaned)) {
      matches.push(cleaned);
    }
  }
  return matches.join(" ").replace(/\s+/g, " ").trim();
}

export function DocumentsModal({ open, onClose, apiBase = "" }: DocumentsModalProps) {
  const [documents, setDocuments] = useState<RagDocumentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fetchDocuments = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/documents`, {
        credentials: "include",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Gagal memuat dokumen (${res.status})`);
      }
      const data = (await res.json()) as { documents?: RagDocumentSummary[] };
      setDocuments(data.documents ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat dokumen");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void fetchDocuments();
    }
  }, [open]);

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const extractedText = await extractTextInBrowser(file);
      if (!extractedText) {
        throw new Error(
          "Teks tidak dapat diekstrak dari PDF ini (kemungkinan PDF hasil scan/gambar). Gunakan PDF berbasis teks.",
        );
      }

      const res = await fetch(`${apiBase}/api/documents`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: file.name.replace(/\.(pdf|txt|md)$/i, ""),
          filename: file.name,
          text: extractedText,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Gagal upload dokumen (${res.status})`);
      }
      setStatusMessage(`"${file.name}" berhasil diunggah & diindeks.`);
      await fetchDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengunggah dokumen");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`${apiBase}/api/documents/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Gagal menghapus dokumen (${res.status})`);
      }
      setStatusMessage(`"${title}" dihapus.`);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus dokumen");
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Dokumen RAG PDF"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Dokumen PDF (RAG)</h2>
            <p className="text-xs text-slate-500">
              AI otomatis memilih menjawab dari PDF Anda, DWH, atau gabungan keduanya.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            Tutup
          </button>
        </div>

        <div className="mt-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition hover:border-slate-400 hover:bg-slate-100">
            <span className="text-sm font-medium text-slate-800">
              {uploading ? "Mengekstrak & mengunggah..." : "Pilih file PDF / TXT untuk diunggah"}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              Ekstraksi teks dilakukan langsung di browser (aman & privat per user)
            </span>
            <input
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain"
              disabled={uploading}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                void handleUpload(file);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {statusMessage}
          </div>
        )}

        <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
          {loading ? (
            <p className="py-4 text-center text-xs text-slate-500">Memuat dokumen...</p>
          ) : documents.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              Belum ada dokumen diunggah.
            </p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{doc.title}</p>
                  <p className="truncate text-xs text-slate-500">
                    {doc.filename} · {doc.chunkCount} chunk
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(doc.id, doc.title)}
                  className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Hapus
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
