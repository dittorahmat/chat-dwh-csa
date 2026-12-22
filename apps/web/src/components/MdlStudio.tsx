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
        body: JSON.stringify({ url: connUrlInput.trim(), dialect: 'postgres' }),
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
    let totalMetrics = 0;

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
        totalMetrics += data.metricsAdded;
        await fetchAll();
      }
      setStatusMsg(
        `Auto-Enrich AI selesai: ${totalEnriched}/${targets.length} tabel diperkaya, +${totalMetrics} metrik baru.`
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0 }}>MDL Studio</h2>
          <p style={{ margin: '0.25rem 0 0', opacity: 0.75, fontSize: '0.9rem' }}>
            Kelola koneksi DWH, peta relasi ERD, deskripsi tabel/kolom, dan metrik bisnis.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            Kembali ke Chat
          </button>
        )}
      </div>

      {statusMsg && (
        <div role="status" style={{ padding: '0.6rem 0.9rem', background: '#ecfdf5', color: '#065f46', borderRadius: 6 }}>
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" style={{ padding: '0.6rem 0.9rem', background: '#fef2f2', color: '#991b1b', borderRadius: 6 }}>
          {errorMsg}
        </div>
      )}
      {enrichProgress && (
        <div className="rounded-md border border-violet-200 bg-violet-50 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-violet-900">
            <span>
              Auto-Enrich AI ({enrichProgress.current}/{enrichProgress.total}):{' '}
              <code>{enrichProgress.label}</code>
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

      {/* Connection Settings */}
      <section style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '1rem' }}>
        <h3 style={{ marginTop: 0 }}>Koneksi DWH Aktif</h3>
        <p style={{ fontSize: '0.85rem', opacity: 0.8 }}>
          Status:{' '}
          {connInfo?.configured ? <code>{connInfo.maskedUrl}</code> : 'Belum dikonfigurasi (memakai env DATABASE_URL)'}
        </p>
        <form onSubmit={handleSaveConnection} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            type="password"
            value={connUrlInput}
            onChange={(e) => setConnUrlInput(e.target.value)}
            placeholder="postgres://user:password@host:5432/database"
            className="flex-1 min-w-[280px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
          >
            Simpan Koneksi
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleTestConnection}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
          >
            Test Connection
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSyncSchema}
            className="rounded-md border border-slate-300 bg-slate-900 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            Sync Schema
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleAutoEnrichAi}
            className="rounded-md border border-violet-300 bg-violet-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-violet-700 disabled:opacity-50"
          >
            Auto-Enrich AI
          </button>
        </form>
      </section>

      {/* ERD Canvas & Table Selector */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) minmax(300px, 1.3fr)', gap: '1rem' }}>
        <section style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '1rem' }}>
          <h3 style={{ marginTop: 0 }}>ERD / Daftar Tabel ({models.length})</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '0.6rem' }}>
            {models.map((m) => {
              const orphanedCount = m.columns.filter((c) => c.orphaned).length;
              const isSelected = m.name === selectedModelName;
              return (
                <button
                  key={m.name}
                  type="button"
                  onClick={() => setSelectedModelName(m.name)}
                  style={{
                    textAlign: 'left',
                    padding: '0.65rem',
                    borderRadius: 6,
                    border: isSelected ? '2px solid #2563eb' : '1px solid #d1d5db',
                    background: isSelected ? '#eff6ff' : '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{m.name}</div>
                  <div style={{ fontSize: '0.78rem', opacity: 0.7 }}>
                    {m.columns.length} kolom · {m.metrics?.length ?? 0} metrik
                  </div>
                  {orphanedCount > 0 && (
                    <div style={{ fontSize: '0.72rem', color: '#b45309', marginTop: 2 }}>
                      ⚠ {orphanedCount} orphaned
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <h4 style={{ marginBottom: '0.4rem' }}>Relasi ERD ({relationships.length})</h4>
          {relationships.length > 0 && models.length > 0 && (() => {
            const cols = 3;
            const rows = Math.ceil(models.length / cols);
            const height = Math.max(150, rows * 68 + 20);
            const pos = (i: number) => ({
              x: (i % cols) * 140 + 12,
              y: Math.floor(i / cols) * 68 + 14,
            });
            return (
              <svg
                viewBox={`0 0 424 ${height}`}
                className="mb-3 w-full rounded-md border border-slate-200 bg-slate-50"
                aria-label="Diagram relasi ERD"
              >
                {relationships.map((r) => {
                  const fi = models.findIndex((m) => m.name === r.from.model);
                  const ti = models.findIndex((m) => m.name === r.to.model);
                  if (fi < 0 || ti < 0) return null;
                  const p1 = pos(fi);
                  const p2 = pos(ti);
                  return (
                    <line
                      key={r.name}
                      x1={p1.x + 58}
                      y1={p1.y + 16}
                      x2={p2.x + 58}
                      y2={p2.y + 16}
                      stroke="#94a3b8"
                      strokeWidth={1.2}
                      strokeDasharray="3,2"
                    />
                  );
                })}
                {models.map((m, i) => {
                  const { x, y } = pos(i);
                  const isSel = m.name === selectedModelName;
                  return (
                    <g key={m.name} onClick={() => setSelectedModelName(m.name)} style={{ cursor: 'pointer' }}>
                      <rect
                        x={x}
                        y={y}
                        width={116}
                        height={32}
                        rx={5}
                        fill={isSel ? '#eff6ff' : '#ffffff'}
                        stroke={isSel ? '#2563eb' : '#cbd5e1'}
                        strokeWidth={isSel ? 2 : 1}
                      />
                      <text x={x + 58} y={y + 20} textAnchor="middle" fontSize="9.5" fill="#1e293b">
                        {m.name.slice(0, 18)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            );
          })()}
          <ul style={{ paddingLeft: '1.1rem', margin: '0.25rem 0 0.75rem', fontSize: '0.84rem' }}>
            {relationships.map((r) => (
              <li key={r.name} className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span>
                  <strong>{r.name}</strong>: {r.from.model}.{r.from.column} → {r.to.model}.{r.to.column} ({r.cardinality})
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteRelationship(r.name)}
                  className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                >
                  Hapus
                </button>
              </li>
            ))}
          </ul>

          <form onSubmit={handleAddRelationship} className="flex flex-col gap-2 text-sm">
            <input className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="Nama relasi (mis. sales_to_branch)" value={newRelName} onChange={(e) => setNewRelName(e.target.value)} />
            <div className="flex gap-2">
              <input className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="From model" value={newRelFromModel} onChange={(e) => setNewRelFromModel(e.target.value)} />
              <input className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="From col" value={newRelFromCol} onChange={(e) => setNewRelFromCol(e.target.value)} />
            </div>
            <div className="flex gap-2">
              <input className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="To model" value={newRelToModel} onChange={(e) => setNewRelToModel(e.target.value)} />
              <input className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="To col" value={newRelToCol} onChange={(e) => setNewRelToCol(e.target.value)} />
            </div>
            <select className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" value={newRelCard} onChange={(e) => setNewRelCard(e.target.value as MdlRelationshipItem['cardinality'])}>
              <option value="MANY_TO_ONE">MANY_TO_ONE</option>
              <option value="ONE_TO_MANY">ONE_TO_MANY</option>
              <option value="ONE_TO_ONE">ONE_TO_ONE</option>
              <option value="MANY_TO_MANY">MANY_TO_MANY</option>
            </select>
            <button type="submit" className="self-start rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-blue-700">
              Tambah Relasi
            </button>
          </form>
        </section>

        {/* Table / Column / Metric Editor */}
        <section style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '1rem' }}>
          {!selectedModel ? (
            <p style={{ opacity: 0.7 }}>Pilih tabel untuk mengedit deskripsi, kolom, dan metrik.</p>
          ) : (
            <>
              <h3 style={{ marginTop: 0 }}>{selectedModel.name}</h3>
              <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: '0.25rem' }}>
                Deskripsi Bisnis Tabel
              </label>
              <div className="mb-4 flex gap-2">
                <textarea
                  rows={2}
                  value={modelDescDraft}
                  onChange={(e) => setModelDescDraft(e.target.value)}
                  className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveModelDesc}
                  disabled={busy}
                  className="self-start rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
                >
                  Simpan
                </button>
              </div>

              <h4>Kolom ({selectedModel.columns.length})</h4>
              <table style={{ width: '100%', fontSize: '0.82rem', borderCollapse: 'collapse', marginBottom: '1rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>
                    <th>Kolom</th>
                    <th>Tipe</th>
                    <th>Exposed</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedModel.columns.map((col) => (
                    <tr key={col.name} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '0.3rem 0' }}>
                        {col.name}{' '}
                        {col.orphaned && (
                          <span style={{ color: '#b45309', fontSize: '0.72rem' }}>(orphaned)</span>
                        )}
                      </td>
                      <td>{col.type}</td>
                      <td>
                        <input
                          type="checkbox"
                          checked={col.exposed !== false}
                          onChange={() => void handleToggleExposed(col)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h4>Metrik ({selectedModel.metrics?.length ?? 0})</h4>
              <ul className="mb-3 list-disc space-y-1.5 pl-4 text-sm">
                {(selectedModel.metrics ?? []).map((mt) => (
                  <li key={mt.name}>
                    <strong>{mt.name}</strong>: <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">{mt.expression}</code>{' '}
                    <button
                      type="button"
                      onClick={() => void handleDeleteMetric(mt.name)}
                      className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Hapus
                    </button>
                  </li>
                ))}
              </ul>
              <form onSubmit={handleAddMetric} className="flex flex-col gap-2 text-sm">
                <input className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="Nama metrik (mis. total_omzet)" value={newMetricName} onChange={(e) => setNewMetricName(e.target.value)} />
                <input className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="Ekspresi SQL (mis. SUM(omzet_bersih))" value={newMetricExpr} onChange={(e) => setNewMetricExpr(e.target.value)} />
                <input className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none" placeholder="Deskripsi (opsional)" value={newMetricDesc} onChange={(e) => setNewMetricDesc(e.target.value)} />
                <button type="submit" className="self-start rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-blue-700">
                  Tambah Metrik
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
