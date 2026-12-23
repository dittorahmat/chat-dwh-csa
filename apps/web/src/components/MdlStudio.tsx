import React, { useCallback, useEffect, useMemo, useState } from 'react';

export interface MdlColumnItem {
  name: string;
  type: string;
  description?: string;
  exposed?: boolean;
  primaryKey?: boolean;
  orphaned?: boolean;
}

export interface MdlMetricItem {
  name: string;
  expression: string;
  description?: string;
}

export interface MdlModelItem {
  name: string;
  table: string;
  description?: string;
  columns: MdlColumnItem[];
  metrics?: MdlMetricItem[];
}

export interface MdlRelationshipItem {
  name: string;
  from: { model: string; column: string };
  to: { model: string; column: string };
  cardinality: 'ONE_TO_ONE' | 'ONE_TO_MANY' | 'MANY_TO_ONE' | 'MANY_TO_MANY';
  description?: string;
}

interface ConnectionInfo {
  configured: boolean;
  dialect?: string;
  maskedUrl: string | null;
}

interface MdlStudioProps {
  apiBaseUrl?: string;
  onClose?: () => void;
}

export function MdlStudio({ apiBaseUrl = '', onClose }: MdlStudioProps) {
  const [connInfo, setConnInfo] = useState<ConnectionInfo | null>(null);
  const [connUrlInput, setConnUrlInput] = useState('');
  const [dialectInput, setDialectInput] = useState<'auto' | 'postgres' | 'mysql' | 'sqlite'>('auto');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);

  const [models, setModels] = useState<MdlModelItem[]>([]);
  const [relationships, setRelationships] = useState<MdlRelationshipItem[]>([]);
  const [selectedModelName, setSelectedModelName] = useState<string | null>(null);

  const [modelDescDraft, setModelDescDraft] = useState('');
  const [newMetricName, setNewMetricName] = useState('');
  const [newMetricExpr, setNewMetricExpr] = useState('');
  const [newMetricDesc, setNewMetricDesc] = useState('');

  const [newRelName, setNewRelName] = useState('');
  const [newRelFromModel, setNewRelFromModel] = useState('');
  const [newRelFromCol, setNewRelFromCol] = useState('');
  const [newRelToModel, setNewRelToModel] = useState('');
  const [newRelToCol, setNewRelToCol] = useState('');
  const [newRelCard, setNewRelCard] = useState<MdlRelationshipItem['cardinality']>('MANY_TO_ONE');

  const fetchAll = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [cRes, mRes] = await Promise.all([
        fetch(`${apiBaseUrl}/api/settings/dwh-connection`, { credentials: 'include' }),
        fetch(`${apiBaseUrl}/api/mdl`, { credentials: 'include' }),
      ]);
      if (cRes.status === 403 || mRes.status === 403) {
        setErrorMsg('Akses ditolak: hanya Admin yang dapat membuka MDL Studio.');
        return;
      }
      if (cRes.ok) {
        setConnInfo((await cRes.json()) as ConnectionInfo);
      }
      if (mRes.ok) {
        const data = (await mRes.json()) as {
          models: MdlModelItem[];
          relationships: MdlRelationshipItem[];
        };
        setModels(data.models ?? []);
        setRelationships(data.relationships ?? []);
        if (!selectedModelName && data.models?.length > 0) {
          setSelectedModelName(data.models[0].name);
          setModelDescDraft(data.models[0].description ?? '');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat MDL Studio');
    }
  }, [apiBaseUrl, selectedModelName]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const selectedModel = useMemo(
    () => models.find((m) => m.name === selectedModelName) ?? null,
    [models, selectedModelName]
  );

  useEffect(() => {
    setModelDescDraft(selectedModel?.description ?? '');
  }, [selectedModel?.name, selectedModel?.description]);

  const totalMetrics = useMemo(
    () => models.reduce((acc, m) => acc + (m.metrics?.length ?? 0), 0),
    [models]
  );

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connUrlInput.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/api/settings/dwh-connection`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: connUrlInput.trim(), dialect: dialectInput }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Gagal menyimpan koneksi');
      const data = (await res.json()) as ConnectionInfo;
      setConnInfo(data);
      setConnUrlInput('');
      setStatusMsg('Koneksi DWH tersimpan (terenkripsi).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan koneksi');
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/api/settings/dwh-connection/test`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      if (data.ok) setStatusMsg(`Test Connection berhasil: ${data.message}`);
      else setErrorMsg(`Test Connection gagal: ${data.message}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Test Connection gagal');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncSchema = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/api/settings/dwh-connection/sync`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Gagal melakukan sinkronisasi skema');
      const data = (await res.json()) as {
        summary: {
          modelsAdded: number;
          columnsAdded: number;
          columnsOrphaned: number;
          columnsRestored: number;
          relationshipsAdded?: number;
        };
        models: MdlModelItem[];
      };
      setModels(data.models);
      setStatusMsg(
        `Sync selesai: +${data.summary.modelsAdded} tabel, +${data.summary.columnsAdded} kolom, +${data.summary.relationshipsAdded ?? 0} relasi, ${data.summary.columnsOrphaned} orphaned, ${data.summary.columnsRestored} dipulihkan.`
      );
      await fetchAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sync gagal');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoEnrichAi = async () => {
    const targets = models.filter((m) => {
      const missingDesc = !m.description || m.description.trim().length === 0;
      const isFact = m.name.startsWith('fact_');
      const missingMetrics = isFact && (!m.metrics || m.metrics.length === 0);
      return missingDesc || missingMetrics;
    });
    if (targets.length === 0) {
      setStatusMsg('Semua tabel sudah memiliki deskripsi dan metrik.');
      return;
    }

    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    let totalEnriched = 0;
    let totalMetricsAdded = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        setEnrichProgress({
          current: i + 1,
          total: targets.length,
          label: target.name,
        });
        const res = await fetch(`${apiBaseUrl}/api/mdl/auto-enrich`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelName: target.name }),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          setErrorMsg(errData.error ?? `Gagal memperkaya tabel ${target.name}`);
          continue;
        }
        const data = (await res.json()) as {
          enrichedModels: number;
          metricsAdded: number;
        };
        totalEnriched += data.enrichedModels;
        totalMetricsAdded += data.metricsAdded;
        await fetchAll();
      }
      setStatusMsg(
        `Auto-Enrich AI selesai: ${totalEnriched}/${targets.length} tabel diperkaya, +${totalMetricsAdded} metrik baru.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-Enrich AI gagal');
    } finally {
      setEnrichProgress(null);
      setBusy(false);
    }
  };

  const handleSaveModelDesc = async () => {
    if (!selectedModel) return;
    setBusy(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/api/mdl/models/${encodeURIComponent(selectedModel.name)}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description: modelDescDraft }),
        }
      );
      if (!res.ok) throw new Error('Gagal menyimpan deskripsi tabel');
      setStatusMsg(`Deskripsi tabel ${selectedModel.name} diperbarui.`);
      await fetchAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan deskripsi');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleExposed = async (col: MdlColumnItem) => {
    if (!selectedModel) return;
    const nextExposed = col.exposed === false;
    const res = await fetch(
      `${apiBaseUrl}/api/mdl/models/${encodeURIComponent(selectedModel.name)}/columns/${encodeURIComponent(col.name)}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exposed: nextExposed }),
      }
    );
    if (!res.ok) {
      setErrorMsg('Gagal memperbarui status exposed kolom.');
      return;
    }
    await fetchAll();
  };

  const handleAddMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedModel || !newMetricName.trim() || !newMetricExpr.trim()) return;
    const res = await fetch(
      `${apiBaseUrl}/api/mdl/models/${encodeURIComponent(selectedModel.name)}/metrics`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newMetricName.trim(),
          expression: newMetricExpr.trim(),
          description: newMetricDesc.trim() || undefined,
        }),
      }
    );
    if (!res.ok) {
      setErrorMsg((await res.json()).error ?? 'Gagal menambah metrik');
      return;
    }
    setNewMetricName('');
    setNewMetricExpr('');
    setNewMetricDesc('');
    setStatusMsg('Metrik baru ditambahkan dan langsung aktif.');
    await fetchAll();
  };

  const handleDeleteMetric = async (metricName: string) => {
    if (!selectedModel) return;
    const res = await fetch(
      `${apiBaseUrl}/api/mdl/models/${encodeURIComponent(selectedModel.name)}/metrics/${encodeURIComponent(metricName)}`,
      { method: 'DELETE', credentials: 'include' }
    );
    if (!res.ok) {
      setErrorMsg('Gagal menghapus metrik.');
      return;
    }
    await fetchAll();
  };

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRelName.trim() || !newRelFromModel || !newRelFromCol || !newRelToModel || !newRelToCol) {
      return;
    }
    const res = await fetch(`${apiBaseUrl}/api/mdl/relationships`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newRelName.trim(),
        from: { model: newRelFromModel, column: newRelFromCol },
        to: { model: newRelToModel, column: newRelToCol },
        cardinality: newRelCard,
      }),
    });
    if (!res.ok) {
      setErrorMsg((await res.json()).error ?? 'Gagal menambah relasi');
      return;
    }
    setNewRelName('');
    setStatusMsg('Relasi ERD berhasil ditambahkan.');
    await fetchAll();
  };

  const handleDeleteRelationship = async (relName: string) => {
    const res = await fetch(`${apiBaseUrl}/api/mdl/relationships/${encodeURIComponent(relName)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) {
      setErrorMsg('Gagal menghapus relasi.');
      return;
    }
    await fetchAll();
  };

  // Layout ERD nodes: dimensions on top row, facts on bottom row for instant readability
  const erdLayout = useMemo(() => {
    const dims = models.filter((m) => m.name.startsWith('dim_'));
    const facts = models.filter((m) => !m.name.startsWith('dim_'));
    const nodeW = 168;
    const nodeH = 58;
    const gapX = 28;
    const maxPerRow = Math.max(dims.length, facts.length, 4);
    const canvasW = Math.max(820, maxPerRow * (nodeW + gapX) + 40);
    const canvasH = facts.length > 0 && dims.length > 0 ? 290 : 170;

    const coords = new Map<string, { x: number; y: number }>();
    dims.forEach((m, i) => {
      const totalW = dims.length * (nodeW + gapX) - gapX;
      const startX = (canvasW - totalW) / 2;
      coords.set(m.name, { x: startX + i * (nodeW + gapX), y: 28 });
    });
    facts.forEach((m, i) => {
      const totalW = facts.length * (nodeW + gapX) - gapX;
      const startX = (canvasW - totalW) / 2;
      coords.set(m.name, { x: startX + i * (nodeW + gapX), y: dims.length > 0 ? 196 : 56 });
    });

    return { nodeW, nodeH, canvasW, canvasH, coords };
  }, [models]);

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold tracking-wider text-white">
              MDL
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                MDL Studio
              </h1>
              <p className="text-xs text-slate-500">
                {models.length} tabel · {relationships.length} relasi · {totalMetrics} metrik
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                connInfo?.configured
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connInfo?.configured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {connInfo?.configured ? 'DWH Terhubung' : 'Memakai env default'}
            </span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
              >
                Kembali ke Chat
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Notifications */}
        {statusMsg && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
          >
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        )}
        {enrichProgress && (
          <div className="rounded-lg border border-violet-200 bg-violet-50 p-3.5">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-violet-900">
              <span>
                Auto-Enrich AI ({enrichProgress.current}/{enrichProgress.total}):{' '}
                <code className="rounded bg-violet-100 px-1 py-0.5">{enrichProgress.label}</code>
              </span>
              <span>{Math.round((enrichProgress.current / enrichProgress.total) * 100)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-violet-200">
              <div
                className="h-full rounded-full bg-violet-600 transition-all duration-300"
                style={{
                  width: `${Math.round((enrichProgress.current / enrichProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Compact Connection Toolbar */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Koneksi DWH Aktif
            </h2>
            {connInfo?.configured && (
              <div className="flex items-center gap-2">
                {connInfo.dialect && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 ring-1 ring-slate-200">
                    {connInfo.dialect}
                  </span>
                )}
                <code className="max-w-full truncate rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                  {connInfo.maskedUrl}
                </code>
              </div>
            )}
          </div>
          <form onSubmit={handleSaveConnection} className="flex flex-wrap items-center gap-2">
            <select
              value={dialectInput}
              onChange={(e) => setDialectInput(e.target.value as 'auto' | 'postgres' | 'mysql' | 'sqlite')}
              aria-label="Dialek database"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-slate-400 focus:bg-white focus:outline-none"
            >
              <option value="auto">Auto-detect</option>
              <option value="postgres">PostgreSQL</option>
              <option value="mysql">MySQL / MariaDB</option>
              <option value="sqlite">SQLite</option>
            </select>
            <input
              type="password"
              value={connUrlInput}
              onChange={(e) => setConnUrlInput(e.target.value)}
              placeholder="postgres://user:password@host:5432/database"
              className="min-w-[260px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
            >
              Simpan Koneksi
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleTestConnection}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
            >
              Test Connection
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncSchema}
              className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-50"
            >
              Sync Schema
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleAutoEnrichAi}
              className="rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-violet-700 disabled:opacity-50"
            >
              Auto-Enrich AI
            </button>
          </form>
        </section>

        {/* Hero Interactive ERD Canvas */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Peta Relasi ERD
              </h2>
              <p className="text-xs text-slate-500">
                Klik tabel untuk melihat & mengedit deskripsi, eksposur kolom, dan metrik.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-emerald-300 bg-emerald-50" />
                Dimension (dim_*)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-sky-300 bg-sky-50" />
                Fact (fact_*)
              </span>
            </div>
          </div>

          <div
            className="overflow-x-auto bg-slate-50/80 p-3"
            style={{
              backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          >
            {models.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Belum ada tabel. Klik <strong>Sync Schema</strong> untuk membaca struktur DWH.
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${erdLayout.canvasW} ${erdLayout.canvasH}`}
                className="mx-auto block h-auto min-w-[760px] w-full"
                aria-label="Diagram relasi ERD interaktif"
              >
                {/* Curved Relationship Lines (behind nodes) */}
                {relationships.map((r) => {
                  const p1 = erdLayout.coords.get(r.from.model);
                  const p2 = erdLayout.coords.get(r.to.model);
                  if (!p1 || !p2) return null;
                  const x1 = p1.x + erdLayout.nodeW / 2;
                  const y1 = p1.y + (p1.y > p2.y ? 0 : erdLayout.nodeH);
                  const x2 = p2.x + erdLayout.nodeW / 2;
                  const y2 = p2.y + (p2.y > p1.y ? 0 : erdLayout.nodeH);
                  const midY = (y1 + y2) / 2;
                  const isHighlighted =
                    r.from.model === selectedModelName || r.to.model === selectedModelName;
                  return (
                    <path
                      key={r.name}
                      d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                      fill="none"
                      stroke={isHighlighted ? '#0284c7' : '#94a3b8'}
                      strokeWidth={isHighlighted ? 2.2 : 1.2}
                      strokeOpacity={isHighlighted ? 0.95 : 0.45}
                    />
                  );
                })}

                {/* Table Nodes */}
                {models.map((m) => {
                  const pos = erdLayout.coords.get(m.name);
                  if (!pos) return null;
                  const isFact = !m.name.startsWith('dim_');
                  const isSelected = m.name === selectedModelName;
                  const orphanedCount = m.columns.filter((c) => c.orphaned).length;
                  const metricCount = m.metrics?.length ?? 0;

                  const stroke = isSelected
                    ? '#0284c7'
                    : isFact
                      ? '#7dd3fc'
                      : '#6ee7b7';
                  const headerBg = isFact ? '#e0f2fe' : '#d1fae5';
                  const headerText = isFact ? '#0c4a6e' : '#064e3b';

                  return (
                    <g
                      key={m.name}
                      role="button"
                      tabIndex={0}
                      aria-label={`Pilih tabel ${m.name}`}
                      onClick={() => setSelectedModelName(m.name)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedModelName(m.name);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <rect
                        x={pos.x}
                        y={pos.y}
                        width={erdLayout.nodeW}
                        height={erdLayout.nodeH}
                        rx={8}
                        fill="#ffffff"
                        stroke={stroke}
                        strokeWidth={isSelected ? 2.5 : 1.2}
                      />
                      <rect
                        x={pos.x + 1}
                        y={pos.y + 1}
                        width={erdLayout.nodeW - 2}
                        height={24}
                        rx={7}
                        fill={headerBg}
                      />
                      <text
                        x={pos.x + 10}
                        y={pos.y + 16.5}
                        fontSize="11"
                        fontWeight="600"
                        fill={headerText}
                      >
                        {m.name}
                      </text>
                      <text
                        x={pos.x + 10}
                        y={pos.y + 42}
                        fontSize="10"
                        fill="#475569"
                      >
                        {m.columns.length} kolom · {metricCount} metrik
                      </text>
                      {orphanedCount > 0 && (
                        <text
                          x={pos.x + erdLayout.nodeW - 10}
                          y={pos.y + 42}
                          textAnchor="end"
                          fontSize="9.5"
                          fontWeight="600"
                          fill="#b45309"
                        >
                          ⚠ {orphanedCount}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </section>

        {/* Bottom Workspace: Table Inspector & Relationship Manager */}
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          {/* Table / Column / Metric Inspector */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            {!selectedModel ? (
              <p className="text-sm text-slate-500">
                Pilih salah satu tabel di peta ERD untuk mengedit deskripsi, kolom, dan metrik.
              </p>
            ) : (
              <>
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {selectedModel.name}
                    </h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        selectedModel.name.startsWith('dim_')
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                      }`}
                    >
                      {selectedModel.name.startsWith('dim_') ? 'Dimension' : 'Fact'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400">
                    {selectedModel.columns.length} kolom
                  </span>
                </div>

                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Deskripsi Bisnis Tabel
                </label>
                <div className="mb-5 flex gap-2">
                  <textarea
                    rows={2}
                    value={modelDescDraft}
                    onChange={(e) => setModelDescDraft(e.target.value)}
                    placeholder="Tambahkan deskripsi bisnis tabel ini atau klik Auto-Enrich AI..."
                    className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveModelDesc}
                    disabled={busy}
                    className="self-start rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    Simpan
                  </button>
                </div>

                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Kolom & Eksposur
                </h4>
                <div className="mb-6 overflow-hidden rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Kolom</th>
                        <th className="px-3 py-2 font-medium">Tipe</th>
                        <th className="px-3 py-2 text-center font-medium">Exposed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedModel.columns.map((col) => (
                        <tr key={col.name} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-medium text-slate-800">
                            {col.name}{' '}
                            {col.orphaned && (
                              <span className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">
                                orphaned
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                            {col.type}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={col.exposed !== false}
                              onChange={() => void handleToggleExposed(col)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Metrik Bisnis ({selectedModel.metrics?.length ?? 0})
                </h4>
                {(selectedModel.metrics ?? []).length > 0 && (
                  <ul className="mb-3 space-y-2">
                    {(selectedModel.metrics ?? []).map((mt) => (
                      <li
                        key={mt.name}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{mt.name}</div>
                          <code className="block truncate font-mono text-[11px] text-slate-600">
                            {mt.expression}
                          </code>
                          {mt.description && (
                            <p className="mt-0.5 text-[11px] text-slate-500">{mt.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMetric(mt.name)}
                          className="shrink-0 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                        >
                          Hapus
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={handleAddMetric} className="grid gap-2 text-sm">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-400 focus:bg-white focus:outline-none"
                      placeholder="Nama metrik (mis. total_omzet)"
                      value={newMetricName}
                      onChange={(e) => setNewMetricName(e.target.value)}
                    />
                    <input
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-400 focus:bg-white focus:outline-none"
                      placeholder="Ekspresi SQL (mis. SUM(omzet_bersih))"
                      value={newMetricExpr}
                      onChange={(e) => setNewMetricExpr(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-400 focus:bg-white focus:outline-none"
                      placeholder="Deskripsi (opsional)"
                      value={newMetricDesc}
                      onChange={(e) => setNewMetricDesc(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-sky-700"
                    >
                      Tambah Metrik
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>

          {/* Relationship Manager */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">
              Relasi ERD ({relationships.length})
            </h3>
            <ul className="mb-4 max-h-72 space-y-2 overflow-y-auto pr-1">
              {relationships.map((r) => (
                <li
                  key={r.name}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-800">{r.name}</div>
                    <div className="truncate text-[11px] text-slate-500">
                      {r.from.model}.{r.from.column} → {r.to.model}.{r.to.column}
                    </div>
                    <span className="mt-0.5 inline-block rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {r.cardinality}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRelationship(r.name)}
                    className="shrink-0 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Hapus
                  </button>
                </li>
              ))}
            </ul>

            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tambah Relasi Manual
            </h4>
            <form onSubmit={handleAddRelationship} className="grid gap-2 text-xs">
              <input
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                placeholder="Nama relasi (mis. sales_to_branch)"
                value={newRelName}
                onChange={(e) => setNewRelName(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                  placeholder="From model"
                  value={newRelFromModel}
                  onChange={(e) => setNewRelFromModel(e.target.value)}
                />
                <input
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                  placeholder="From col"
                  value={newRelFromCol}
                  onChange={(e) => setNewRelFromCol(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                  placeholder="To model"
                  value={newRelToModel}
                  onChange={(e) => setNewRelToModel(e.target.value)}
                />
                <input
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                  placeholder="To col"
                  value={newRelToCol}
                  onChange={(e) => setNewRelToCol(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <select
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 focus:border-slate-400 focus:bg-white focus:outline-none"
                  value={newRelCard}
                  onChange={(e) => setNewRelCard(e.target.value as MdlRelationshipItem['cardinality'])}
                >
                  <option value="MANY_TO_ONE">MANY_TO_ONE</option>
                  <option value="ONE_TO_MANY">ONE_TO_MANY</option>
                  <option value="ONE_TO_ONE">ONE_TO_ONE</option>
                  <option value="MANY_TO_MANY">MANY_TO_MANY</option>
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-medium text-white shadow-xs transition hover:bg-slate-800"
                >
                  Tambah Relasi
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
