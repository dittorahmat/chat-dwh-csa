import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { ChartWidget, type ChartConfig } from "./components/ChartWidget";
import { DashboardCanvas } from "./components/DashboardCanvas";
const MdlStudio = lazy(() =>
  import("./components/MdlStudio").then((mod) => ({ default: mod.MdlStudio }))
);
import { DataTableWidget } from "./components/DataTableWidget";
import { DocumentsModal } from "./components/DocumentsModal";
import { LoginForm } from "./components/LoginForm";
import { MessageExportBar } from "./components/MessageExportBar";
import { ProactiveInsights } from "./components/ProactiveInsights";
import type { DashboardSpec, SavedDashboard, SlicerState } from "./types/dashboard";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  sql?: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
  chart?: ChartConfig | null;
  sources?: Array<{
    documentId?: string;
    title: string;
    filename: string;
    chunkIndex: number;
    snippet: string;
    score: number;
  }>;
}

interface ChatSessionItem {
  id: string;
  title: string;
  updatedAt: string | number;
}

function getSessionIdFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get("session");
}

function syncSessionUrl(sessionId: string | null) {
  const url = new URL(window.location.href);
  if (sessionId) {
    url.searchParams.set("session", sessionId);
  } else {
    url.searchParams.delete("session");
  }
  window.history.pushState({}, "", url.toString());
}

function renderInlineTokens(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {renderInlineTokens(part.slice(2, -2))}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {renderInlineTokens(part.slice(1, -1))}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs text-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function renderMarkdown(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`list-${keyPrefix}`} className="my-1.5 list-disc space-y-1 pl-5">
        {listItems.map((item, i) => (
          <li key={i}>{renderInlineTokens(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }

    flushList(idx);
    if (line.trim() === "") {
      blocks.push(<div key={`br-${idx}`} className="h-2" />);
    } else {
      blocks.push(<div key={`p-${idx}`}>{renderInlineTokens(line)}</div>);
    }
  });

  flushList(lines.length);
  return blocks;
}

function SidebarToggleIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

const PRESET_QUESTIONS = [
  { label: "Bahan Bangunan", query: "Omzet bersih divisi Bahan Bangunan per cabang" },
  { label: "Kimia", query: "Top 5 produk Kimia dengan gross margin tertinggi" },
  { label: "FMCG", query: "Tren omzet bulanan divisi FMCG" },
  { label: "Dead Stock", query: "Daftar barang dead stock lebih dari 90 hari" },
  { label: "Aging AR", query: "Piutang jatuh tempo (Aging AR) per cabang" },
  { label: "Purchasing", query: "Rata-rata lead time supplier bulan ini" },
];

function AssistantMessageContent({ msg }: { msg: ChatMessage }) {
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const hasChart = Boolean(msg.chart && msg.rows && msg.rows.length > 0 && msg.chart.type !== "kpi");

  return (
    <>
      <div className="space-y-1">{renderMarkdown(msg.text)}</div>

      <MessageExportBar
        text={msg.text}
        title={msg.chart?.title}
        hasChart={hasChart}
        columns={msg.columns}
        rows={msg.rows}
        chartContainerRef={chartContainerRef}
      />

      {msg.chart && msg.rows && msg.rows.length > 0 && (
        <div ref={chartContainerRef} className="pt-1">
          <ChartWidget chart={msg.chart} rows={msg.rows} />
        </div>
      )}

      {msg.sql && (
        <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-slate-600 select-none hover:text-slate-900">
            Lihat SQL Query
          </summary>
          <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-700">
            <code>{msg.sql}</code>
          </pre>
        </details>
      )}

      {msg.columns && msg.rows && msg.rows.length > 0 && (
        <DataTableWidget columns={msg.columns} rows={msg.rows} />
      )}
    </>
  );
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<
    "checking" | "authenticated" | "unauthenticated"
  >("checking");
  const [userName, setUserName] = useState<string>("admin");
  const [health, setHealth] = useState<"checking" | "ok" | "err">("checking");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showMdlStudio, setShowMdlStudio] = useState(false);
  const [showDocuments, setShowDocuments] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    getSessionIdFromUrl()
  );
  const [loadingSession, setLoadingSession] = useState(false);
  const [menuSessionId, setMenuSessionId] = useState<string | null>(null);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deletingSession, setDeletingSession] = useState<ChatSessionItem | null>(null);
  const [mutatingSession, setMutatingSession] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"chats" | "dashboards">("chats");
  const [savedDashboards, setSavedDashboards] = useState<SavedDashboard[]>([]);
  const [loadingDashboards, setLoadingDashboards] = useState(false);
  const [dashboardsError, setDashboardsError] = useState<string | null>(null);
  const [activeDashboard, setActiveDashboard] = useState<DashboardSpec | null>(null);
  const [activeSavedDashboardId, setActiveSavedDashboardId] = useState<string | null>(null);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const [savingDashboard, setSavingDashboard] = useState(false);
  const [mobileView, setMobileView] = useState<"chat" | "dashboard">("chat");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  async function checkSession() {
    try {
      const res = await fetch("/api/auth/get-session", {
        credentials: "include",
      });
      if (!res.ok) {
        setAuthStatus("unauthenticated");
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.user) {
        setUserName(data.user.name || data.user.email || "admin");
        setAuthStatus("authenticated");
      } else {
        setAuthStatus("unauthenticated");
      }
    } catch {
      setAuthStatus("unauthenticated");
    }
  }

  useEffect(() => {
    void checkSession();
  }, []);

  async function fetchSessions(query = "") {
    try {
      const trimmed = query.trim();
      const url = trimmed
        ? `/api/sessions?q=${encodeURIComponent(trimmed)}`
        : "/api/sessions";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.sessions)) {
        setSessions(data.sessions);
      }
    } catch {
      // ignore
    }
  }

  async function fetchSavedDashboards() {
    setLoadingDashboards(true);
    setDashboardsError(null);
    try {
      const res = await fetch("/api/dashboards", { credentials: "include" });
      if (res.status === 401) {
        setAuthStatus("unauthenticated");
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setSavedDashboards(Array.isArray(data.dashboards) ? data.dashboards : []);
      } else {
        setDashboardsError("Gagal memuat daftar dashboard. Coba lagi nanti.");
      }
    } catch {
      setDashboardsError("Gagal terhubung ke server untuk memuat dashboard.");
    } finally {
      setLoadingDashboards(false);
    }
  }

  async function handleRefreshDashboard(
    slicerOverride?: SlicerState,
    targetDashboard?: DashboardSpec,
  ) {
    const dash = targetDashboard ?? activeDashboard;
    if (!dash) return;
    const nextSlicer = slicerOverride ?? dash.slicer ?? {};
    setRefreshingDashboard(true);
    try {
      const res = await fetch("/api/dashboard/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          dashboard: dash,
          slicer: nextSlicer,
        }),
      });
      if (res.status === 401) {
        setAuthStatus("unauthenticated");
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setActiveDashboard((prev) =>
          prev
            ? {
                ...prev,
                widgets: Array.isArray(data.widgets) ? data.widgets : prev.widgets,
                slicer: nextSlicer,
              }
            : prev,
        );
      }
    } catch {
      // ignore
    } finally {
      setRefreshingDashboard(false);
    }
  }

  function handleOpenSavedDashboard(saved: SavedDashboard) {
    const spec: DashboardSpec = {
      title: saved.title,
      widgets: saved.widgets,
      slicer: saved.slicers?.[0] ?? {},
    };
    setActiveDashboard(spec);
    setActiveSavedDashboardId(saved.id);
    setMobileView("dashboard");
    setMobileDrawerOpen(false);
    void handleRefreshDashboard(spec.slicer, spec);
  }

  async function handleSaveDashboard() {
    if (!activeDashboard) return;
    setSavingDashboard(true);
    try {
      const url = activeSavedDashboardId
        ? `/api/dashboards/${encodeURIComponent(activeSavedDashboardId)}`
        : "/api/dashboards";
      const method = activeSavedDashboardId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: activeDashboard.title,
          widgets: activeDashboard.widgets.map(
            ({ rows: _rows, columns: _columns, ...w }) => w,
          ),
          slicers: activeDashboard.slicer ? [activeDashboard.slicer] : [],
          sourceSessionId: activeSessionId,
        }),
      });
      if (res.status === 401) {
        setAuthStatus("unauthenticated");
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data.dashboard?.id) {
          setActiveSavedDashboardId(data.dashboard.id);
        }
        void fetchSavedDashboards();
      }
    } catch {
      // ignore
    } finally {
      setSavingDashboard(false);
    }
  }

  async function handleDeleteSavedDashboard(id: string) {
    try {
      const res = await fetch(`/api/dashboards/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setSavedDashboards((prev) => prev.filter((d) => d.id !== id));
        if (activeSavedDashboardId === id) {
          setActiveSavedDashboardId(null);
        }
      }
    } catch {
      // ignore
    }
  }

  async function loadSession(sessionId: string) {
    setLoadingSession(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        credentials: "include",
      });
      if (res.status === 401) {
        setAuthStatus("unauthenticated");
        return;
      }
      if (!res.ok) {
        setActiveSessionId(null);
        syncSessionUrl(null);
        return;
      }
      const data = await res.json();
      const loadedMessages: ChatMessage[] = Array.isArray(data?.messages)
        ? data.messages.map((m: any) => ({
            id: m.id,
            role: m.role,
            text: m.error ? `Error: ${m.error}` : (m.content ?? ""),
            sql: m.sql,
            columns: m.columns,
            rows: m.rows,
            chart: m.chart ?? null,
          }))
        : [];
      setMessages(loadedMessages);
      setActiveSessionId(sessionId);
      syncSessionUrl(sessionId);
      setMobileDrawerOpen(false);
    } finally {
      setLoadingSession(false);
    }
  }

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    fetch("/api/health")
      .then((res) => (res.ok ? setHealth("ok") : setHealth("err")))
      .catch(() => setHealth("err"));
    const urlSessionId = getSessionIdFromUrl();
    if (urlSessionId) {
      void loadSession(urlSessionId);
    }
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    const timer = setTimeout(() => {
      void fetchSessions(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, authStatus]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    const onPopState = () => {
      const urlSessionId = getSessionIdFromUrl();
      if (urlSessionId) {
        void loadSession(urlSessionId);
      } else {
        setActiveSessionId(null);
        setMessages([]);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [authStatus]);

  useEffect(() => {
    if (!menuSessionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuSessionId(null);
      }
    };
    const onMouseDown = () => {
      setMenuSessionId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [menuSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function handleLogout() {
    await fetch("/api/auth/sign-out", {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
    setMessages([]);
    setSessions([]);
    setActiveSessionId(null);
    syncSessionUrl(null);
    setAuthStatus("unauthenticated");
  }

  function handleNewChat() {
    setActiveSessionId(null);
    syncSessionUrl(null);
    setMessages([]);
    setInput("");
    setActiveDashboard(null);
    setActiveSavedDashboardId(null);
    setMobileDrawerOpen(false);
  }

  async function handleRenameSubmit(sessionId: string) {
    const trimmed = renameValue.trim();
    if (!trimmed || mutatingSession) {
      setRenamingSessionId(null);
      return;
    }
    setMutatingSession(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (res.ok) {
        const data = (await res.json()) as { session?: ChatSessionItem };
        if (data.session) {
          setSessions((prev) =>
            prev.map((item) => (item.id === sessionId ? { ...item, title: data.session!.title } : item))
          );
        }
      }
    } finally {
      setMutatingSession(false);
      setRenamingSessionId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingSession || mutatingSession) return;
    setMutatingSession(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(deletingSession.id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((item) => item.id !== deletingSession.id));
        if (deletingSession.id === activeSessionId) {
          handleNewChat();
        }
      }
    } finally {
      setMutatingSession(false);
      setDeletingSession(null);
    }
  }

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
      .filter((m) => !m.id.startsWith("e-"))
      .map((m) => ({
        role: m.role,
        content: m.text,
        ...(m.sql ? { sql: m.sql } : {}),
      }));

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message: trimmed,
          history,
          ...(activeSessionId ? { sessionId: activeSessionId } : {}),
          mode: "dashboard",
          ...(activeDashboard
            ? {
                currentDashboard: {
                  ...activeDashboard,
                  widgets: activeDashboard.widgets.map(
                    ({ rows: _rows, columns: _columns, ...w }) => w,
                  ),
                },
              }
            : {}),
        }),
      });
      if (res.status === 401) {
        setAuthStatus("unauthenticated");
        return;
      }
      const body = await res.json();
      if (body?.sessionId) {
        const isNewSession = activeSessionId !== body.sessionId;
        if (isNewSession) {
          setActiveSessionId(body.sessionId);
          syncSessionUrl(body.sessionId);
          setTimeout(() => {
            void fetchSessions(searchQuery);
          }, 2000);
        }
        void fetchSessions(searchQuery);
      }
      if (!res.ok) {
        throw new Error(body.error ?? "Gagal memproses permintaan");
      }

      if (body.dashboard) {
        setActiveDashboard(body.dashboard);
        setMobileView("dashboard");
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

  if (authStatus === "checking") {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 text-slate-500">
        <p className="text-sm">Memeriksa sesi...</p>
      </main>
    );
  }

  if (authStatus === "unauthenticated") {
    return <LoginForm onSuccess={() => void checkSession()} />;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex flex-1 items-center gap-2.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-2 text-left text-sm font-medium text-white transition hover:bg-slate-800 active:scale-[0.99]"
        >
          <svg
            className="h-4 w-4 shrink-0 text-slate-300"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 5v14M5 12h14" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>New chat</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Tutup sidebar"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          <SidebarToggleIcon />
        </button>
      </div>

      <div className="px-3 pt-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950/60 p-1">
          <button
            type="button"
            onClick={() => setSidebarTab("chats")}
            className={`rounded-md px-2 py-1 text-xs font-medium transition ${
              sidebarTab === "chats"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Chats
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarTab("dashboards");
              void fetchSavedDashboards();
            }}
            className={`rounded-md px-2 py-1 text-xs font-medium transition ${
              sidebarTab === "dashboards"
                ? "bg-slate-800 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Dashboards
          </button>
        </div>
      </div>

      {sidebarTab === "chats" && (
        <div className="px-3 py-2">
          <div className="relative">
            <svg
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari riwayat..."
              aria-label="Cari riwayat percakapan"
              className="w-full rounded-lg border border-slate-800 bg-slate-950/60 py-1.5 pr-3 pl-8 text-xs text-slate-200 placeholder:text-slate-500 focus:border-slate-600 focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-2">
        {sidebarTab === "dashboards" ? (
          <>
            <div className="px-1 pb-1.5 text-[11px] font-medium tracking-wider text-slate-500 uppercase">
              Saved Dashboards
            </div>
            {loadingDashboards ? (
              <p className="px-1 py-3 text-xs text-slate-500">Memuat dashboard...</p>
            ) : dashboardsError ? (
              <p className="px-1 py-3 text-xs text-red-600">{dashboardsError}</p>
            ) : savedDashboards.length === 0 ? (
              <p className="px-1 py-3 text-xs text-slate-500">
                Belum ada dashboard tersimpan. Buat dashboard lalu klik Pin Dashboard.
              </p>
            ) : (
              <ul className="space-y-1">
                {savedDashboards.map((dash) => {
                  const isActive = dash.id === activeSavedDashboardId;
                  return (
                    <li
                      key={dash.id}
                      className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition ${
                        isActive
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenSavedDashboard(dash)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium">{dash.title}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {dash.widgets.length} widget
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedDashboard(dash.id)}
                        aria-label={`Hapus ${dash.title}`}
                        className="rounded p-1 text-slate-500 opacity-0 transition group-hover:opacity-100 hover:bg-slate-700 hover:text-red-400"
                      >
                        <svg
                          className="h-3.5 w-3.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                        </svg>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          <>
            <div className="px-1 pb-1.5 text-[11px] font-medium tracking-wider text-slate-500 uppercase">
              Riwayat
            </div>
        {sessions.length === 0 ? (
          <p className="px-1 py-3 text-xs text-slate-500">
            {searchQuery.trim()
              ? "Tidak ada riwayat yang cocok."
              : "Belum ada riwayat percakapan tersimpan."}
          </p>
        ) : (
          <ul className="space-y-0.5">
            {sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              const isRenaming = renamingSessionId === s.id;
              const isMenuOpen = menuSessionId === s.id;
              return (
                <li key={s.id} className="group relative">
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRenameSubmit(s.id);
                      }}
                      className="px-1 py-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => void handleRenameSubmit(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setRenamingSessionId(null);
                          }
                        }}
                        className="w-full rounded-md border border-slate-600 bg-slate-800 px-2 py-1 text-xs text-white outline-none focus:border-blue-500"
                      />
                    </form>
                  ) : (
                    <div
                      className={`flex items-center gap-1 rounded-lg pr-1 transition ${
                        isActive
                          ? "bg-slate-800 text-white"
                          : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={loadingSession}
                        onClick={() => {
                          setMenuSessionId(null);
                          void loadSession(s.id);
                        }}
                        className={`min-w-0 flex-1 truncate px-2.5 py-2 text-left text-xs ${
                          isActive ? "font-medium" : ""
                        }`}
                        title={s.title}
                      >
                        {s.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Opsi untuk ${s.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuSessionId(isMenuOpen ? null : s.id);
                        }}
                        className={`rounded p-1 text-slate-400 transition hover:bg-slate-700 hover:text-white ${
                          isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                        }`}
                      >
                        •••
                      </button>
                    </div>
                  )}

                  {isMenuOpen && !isRenaming && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute top-8 right-1 z-20 w-32 rounded-lg border border-slate-700 bg-slate-800 py-1 shadow-lg"
                      onMouseLeave={() => setMenuSessionId(null)}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMenuSessionId(null);
                          setRenamingSessionId(s.id);
                          setRenameValue(s.title);
                        }}
                        className="block w-full px-3 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-700"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuSessionId(null);
                          setDeletingSession(s);
                        }}
                        className="block w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-slate-700"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
          </>
        )}
      </div>

      <div className="border-t border-slate-800 p-3">
        <div className="flex flex-col gap-2 rounded-lg px-2 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white uppercase">
                {userName.slice(0, 1)}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-100">
                  {userName}
                </div>
                <div className="text-[11px] text-slate-400">PT CSAP</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="shrink-0 rounded-md px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              Logout
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowDocuments(true)}
              className="flex-1 rounded-md bg-slate-800/70 px-2.5 py-1.5 text-center text-xs font-medium text-emerald-300 transition hover:bg-slate-800 hover:text-emerald-200"
            >
              PDF RAG
            </button>
            <button
              type="button"
              onClick={() => setShowMdlStudio(true)}
              className="flex-1 rounded-md bg-slate-800/70 px-2.5 py-1.5 text-center text-xs font-medium text-sky-300 transition hover:bg-slate-800 hover:text-sky-200"
            >
              MDL Studio
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-white text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        inert={!sidebarOpen}
        className={`hidden shrink-0 transition-all duration-200 md:block ${
          sidebarOpen ? "w-64" : "w-0 overflow-hidden"
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-50 h-full w-72 max-w-[85vw] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Chat Area */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {/* Top Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between border-b border-slate-200/80 px-4">
          <div className="flex items-center gap-2">
            {/* Mobile menu button */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 md:hidden"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
              </svg>
            </button>

            {/* Desktop reopen sidebar button */}
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Buka sidebar"
                className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 md:inline-flex"
              >
                <SidebarToggleIcon />
              </button>
            )}

            <h1 className="text-sm font-semibold tracking-tight text-slate-900">
              CSAP DWH Assistant
            </h1>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              health === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : health === "err"
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "border-slate-200 bg-slate-50 text-slate-500"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health === "ok"
                  ? "bg-emerald-500"
                  : health === "err"
                    ? "bg-red-500"
                    : "bg-slate-400"
              }`}
            />
            {health === "ok"
              ? "Terhubung"
              : health === "err"
                ? "API Offline"
                : "Memeriksa..."}
          </div>
        </header>

        {/* Mobile Chat / Dashboard Tab Bar */}
        {activeDashboard && (
          <div className="flex border-b border-slate-200 bg-slate-50 px-4 py-1.5 lg:hidden">
            <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1">
              <button
                type="button"
                onClick={() => setMobileView("chat")}
                className={`rounded-md py-1 text-xs font-medium transition ${
                  mobileView === "chat"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setMobileView("dashboard")}
                className={`rounded-md py-1 text-xs font-medium transition ${
                  mobileView === "dashboard"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                Dashboard
              </button>
            </div>
          </div>
        )}

        {/* Split-View Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left: Chat Column */}
          <div
            className={`flex min-w-0 flex-col ${
              activeDashboard
                ? `${mobileView === "chat" ? "flex" : "hidden"} w-full lg:flex lg:w-[420px] xl:w-[460px] lg:shrink-0 lg:border-r lg:border-slate-200`
                : "flex-1"
            }`}
          >
            {/* Messages / Empty State */}
            <main className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center px-4 py-6 sm:py-10">
              <div className="mb-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sm font-semibold text-white shadow-sm">
                CS
              </div>
              <h2 className="text-center text-2xl font-semibold tracking-tight text-slate-900">
                Ada yang bisa dibantu dengan data DWH?
              </h2>
              <p className="mt-2 max-w-md text-center text-sm text-slate-500">
                Tanyakan omzet bersih, retur penjualan, dead stock, atau aging AR PT CSAP
                Distribution dalam bahasa Indonesia.
              </p>

              <ProactiveInsights
                disabled={loading}
                onSelectPrompt={(prompt) => void sendQuestion(prompt)}
              />

              <div className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {PRESET_QUESTIONS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendQuestion(item.query)}
                    className="group rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99]"
                  >
                    <div className="text-xs font-semibold text-slate-900">
                      {item.label}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-slate-500 group-hover:text-slate-700">
                      {item.query}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={
                      msg.role === "user"
                        ? "max-w-[82%] rounded-2xl bg-slate-900 px-4 py-2.5 text-sm leading-relaxed text-white"
                        : "w-full space-y-3 text-sm leading-relaxed text-slate-800"
                    }
                  >
                    {msg.role === "assistant" ? (
                      <AssistantMessageContent msg={msg} />
                    ) : (
                      <div className="whitespace-pre-wrap">{msg.text}</div>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-500">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-slate-400" />
                    Menganalisis data DWH...
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Bottom Composer */}
        <footer className="shrink-0 border-t border-slate-200/80 bg-white px-4 py-3">
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex w-full max-w-3xl items-center gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-1.5 shadow-xs focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tanyakan data DWH CSAP..."
              disabled={loading}
              className="flex-1 bg-transparent py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Kirim"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white transition hover:bg-slate-800 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M12 19V5M5 12l7-7 7 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </form>
        </footer>
          </div>

          {/* Right: Dashboard Canvas */}
          {activeDashboard && (
            <div
              className={`${
                mobileView === "dashboard" ? "flex" : "hidden"
              } min-w-0 flex-1 flex-col lg:flex`}
            >
              <DashboardCanvas
                dashboard={activeDashboard}
                savedDashboardId={activeSavedDashboardId}
                isRefreshing={refreshingDashboard}
                isSaving={savingDashboard}
                onApplySlicer={(next) => void handleRefreshDashboard(next)}
                onRefresh={() => void handleRefreshDashboard()}
                onSave={() => void handleSaveDashboard()}
                onClose={() => {
                  setActiveDashboard(null);
                  setActiveSavedDashboardId(null);
                  setMobileView("chat");
                }}
              />
            </div>
          )}
        </div>
      </div>

      {showMdlStudio && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-white text-slate-900">
          <div className="mx-auto max-w-6xl">
            <Suspense
              fallback={
                <div className="flex min-h-[320px] items-center justify-center text-sm text-slate-500">
                  Memuat MDL Studio...
                </div>
              }
            >
              <MdlStudio
                onClose={() => setShowMdlStudio(false)}
              />
            </Suspense>
          </div>
        </div>
      )}

      <DocumentsModal
        open={showDocuments}
        onClose={() => setShowDocuments(false)}
      />

      {deletingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h2 className="text-base font-semibold text-slate-900">Hapus percakapan?</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Percakapan <span className="font-medium text-slate-900">"{deletingSession.title}"</span> beserta seluruh pesannya akan dihapus permanen.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={mutatingSession}
                onClick={() => setDeletingSession(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={mutatingSession}
                onClick={() => void handleConfirmDelete()}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {mutatingSession ? "Menghapus..." : "Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
