import '@xyflow/react/dist/style.css';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import React, { useCallback, useEffect, useMemo } from 'react';
import type { MdlModelItem, MdlRelationshipItem } from './MdlStudio';

const POSITIONS_STORAGE_KEY = 'mdl-erd-positions-v1';
const NODE_WIDTH = 228;
const BASE_NODE_HEIGHT = 76;
const KEY_ROW_HEIGHT = 22;

interface MdlKeyColumn {
  name: string;
  type: string;
  isPk: boolean;
  isFk: boolean;
}

interface MdlTableNodeData extends Record<string, unknown> {
  model: MdlModelItem;
  keyColumns: MdlKeyColumn[];
  isFact: boolean;
  isSelected: boolean;
  isConnected: boolean;
  hasSelection: boolean;
  orphanedCount: number;
  metricCount: number;
}

type MdlTableNodeType = Node<MdlTableNodeData, 'mdlTable'>;

function loadSavedPositions(): Record<string, { x: number; y: number }> {
  try {
    const raw = localStorage.getItem(POSITIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, { x: number; y: number }>;
  } catch {
    return {};
  }
}

function savePositions(positions: Record<string, { x: number; y: number }>) {
  try {
    localStorage.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function formatCardinality(card: MdlRelationshipItem['cardinality']): string {
  switch (card) {
    case 'ONE_TO_ONE':
      return '1:1';
    case 'ONE_TO_MANY':
      return '1:N';
    case 'MANY_TO_ONE':
      return 'N:1';
    case 'MANY_TO_MANY':
      return 'N:M';
  }
}

function estimateNodeHeight(keyColCount: number): number {
  const rows = Math.min(keyColCount, 6);
  return BASE_NODE_HEIGHT + rows * KEY_ROW_HEIGHT;
}

function getEdgeEndpoints(r: MdlRelationshipItem): { source: string; target: string } {
  // Place dimensions above facts when edge is fact -> dim (MANY_TO_ONE)
  if (r.cardinality === 'MANY_TO_ONE') {
    return { source: r.to.model, target: r.from.model };
  }
  return { source: r.from.model, target: r.to.model };
}

function getLayoutedPositions(
  models: MdlModelItem[],
  relationships: MdlRelationshipItem[],
  keyColumnsMap: Map<string, MdlKeyColumn[]>
): Map<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 48, ranksep: 88, marginx: 24, marginy: 24 });

  for (const m of models) {
    const keyCount = keyColumnsMap.get(m.name)?.length ?? 0;
    g.setNode(m.name, { width: NODE_WIDTH, height: estimateNodeHeight(keyCount) });
  }

  for (const r of relationships) {
    if (g.hasNode(r.from.model) && g.hasNode(r.to.model)) {
      const { source, target } = getEdgeEndpoints(r);
      g.setEdge(source, target);
    }
  }

  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number }>();
  for (const m of models) {
    const n = g.node(m.name);
    if (n) {
      positions.set(m.name, {
        x: n.x - NODE_WIDTH / 2,
        y: n.y - n.height / 2,
      });
    }
  }
  return positions;
}

function MdlTableNode({ data }: NodeProps<MdlTableNodeType>) {
  const { model, keyColumns, isFact, isSelected, isConnected, hasSelection, orphanedCount, metricCount } =
    data;
  const dimmed = hasSelection && !isSelected && !isConnected;
  const visibleKeys = keyColumns.slice(0, 6);
  const extraKeys = keyColumns.length - visibleKeys.length;

  return (
    <div
      className={`w-[228px] overflow-hidden rounded-lg border bg-white text-left transition-all duration-150 ${
        isSelected
          ? 'border-sky-500 ring-2 ring-sky-200 shadow-md'
          : isFact
            ? 'border-sky-200 shadow-xs hover:border-sky-400'
            : 'border-emerald-200 shadow-xs hover:border-emerald-400'
      } ${dimmed ? 'opacity-40' : 'opacity-100'}`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-white !bg-slate-400"
      />

      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-2.5 py-1.5 ${
          isFact
            ? 'border-sky-100 bg-sky-50 text-sky-900'
            : 'border-emerald-100 bg-emerald-50 text-emerald-900'
        }`}
      >
        <span className="truncate text-[11.5px] font-semibold tracking-tight">{model.name}</span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
            isFact ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700'
          }`}
        >
          {isFact ? 'FACT' : 'DIM'}
        </span>
      </div>

      {/* Key Columns (PK / FK) */}
      {visibleKeys.length > 0 && (
        <ul className="divide-y divide-slate-100 px-2.5 py-1">
          {visibleKeys.map((col) => (
            <li key={col.name} className="flex items-center justify-between gap-2 py-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                {col.isPk && (
                  <span className="shrink-0 rounded bg-amber-100 px-1 py-px text-[8.5px] font-bold text-amber-800">
                    PK
                  </span>
                )}
                {!col.isPk && col.isFk && (
                  <span className="shrink-0 rounded bg-slate-100 px-1 py-px text-[8.5px] font-bold text-slate-600">
                    FK
                  </span>
                )}
                <span className="truncate font-mono text-[10.5px] text-slate-700">{col.name}</span>
              </div>
              <span className="shrink-0 font-mono text-[9.5px] text-slate-400">{col.type}</span>
            </li>
          ))}
          {extraKeys > 0 && (
            <li className="py-0.5 text-[10px] text-slate-400">+{extraKeys} kolom kunci lainnya</li>
          )}
        </ul>
      )}

      {/* Footer summary */}
      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[10px] text-slate-500">
        <span>
          {model.columns.length} kolom · {metricCount} metrik
        </span>
        {orphanedCount > 0 && (
          <span className="font-semibold text-amber-700" title={`${orphanedCount} kolom orphaned`}>
            ⚠ {orphanedCount}
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-white !bg-slate-400"
      />
    </div>
  );
}

const nodeTypes = { mdlTable: MdlTableNode };

interface MdlErdCanvasProps {
  models: MdlModelItem[];
  relationships: MdlRelationshipItem[];
  selectedModelName: string | null;
  onSelectModel: (name: string) => void;
}

export function MdlErdCanvas({
  models,
  relationships,
  selectedModelName,
  onSelectModel,
}: MdlErdCanvasProps) {
  const keyColumnsMap = useMemo(() => {
    const fkCols = new Map<string, Set<string>>();
    for (const r of relationships) {
      if (!fkCols.has(r.from.model)) fkCols.set(r.from.model, new Set());
      if (!fkCols.has(r.to.model)) fkCols.set(r.to.model, new Set());
      fkCols.get(r.from.model)!.add(r.from.column);
      fkCols.get(r.to.model)!.add(r.to.column);
    }

    const result = new Map<string, MdlKeyColumn[]>();
    for (const m of models) {
      const relSet = fkCols.get(m.name);
      const keys: MdlKeyColumn[] = [];
      for (const c of m.columns) {
        const isPk = Boolean(c.primaryKey);
        const isFk = Boolean(relSet?.has(c.name));
        if (isPk || isFk) {
          keys.push({ name: c.name, type: c.type, isPk, isFk });
        }
      }
      result.set(m.name, keys);
    }
    return result;
  }, [models, relationships]);

  const connectedModels = useMemo(() => {
    const set = new Set<string>();
    if (!selectedModelName) return set;
    for (const r of relationships) {
      if (r.from.model === selectedModelName) set.add(r.to.model);
      if (r.to.model === selectedModelName) set.add(r.from.model);
    }
    return set;
  }, [relationships, selectedModelName]);

  const buildNodes = useCallback((): MdlTableNodeType[] => {
    const saved = loadSavedPositions();
    const layouted = getLayoutedPositions(models, relationships, keyColumnsMap);

    return models.map((m) => ({
      id: m.name,
      type: 'mdlTable' as const,
      position: saved[m.name] ?? layouted.get(m.name) ?? { x: 0, y: 0 },
      data: {
        model: m,
        keyColumns: keyColumnsMap.get(m.name) ?? [],
        isFact: !m.name.startsWith('dim_'),
        isSelected: m.name === selectedModelName,
        isConnected: connectedModels.has(m.name),
        hasSelection: Boolean(selectedModelName),
        orphanedCount: m.columns.filter((c) => c.orphaned).length,
        metricCount: m.metrics?.length ?? 0,
      },
    }));
  }, [models, relationships, keyColumnsMap, selectedModelName, connectedModels]);

  const buildEdges = useCallback((): Edge[] => {
    return relationships
      .filter(
        (r) =>
          models.some((m) => m.name === r.from.model) &&
          models.some((m) => m.name === r.to.model)
      )
      .map((r) => {
        const isHighlighted =
          r.from.model === selectedModelName || r.to.model === selectedModelName;
        const dimmed = Boolean(selectedModelName) && !isHighlighted;
        const color = isHighlighted ? '#0284c7' : '#94a3b8';

        // Connect top-to-bottom cleanly following dagre rank order
        const { source, target } = getEdgeEndpoints(r);

        return {
          id: r.name,
          source,
          target,
          type: 'smoothstep',
          animated: isHighlighted,
          label: formatCardinality(r.cardinality),
          labelStyle: {
            fontSize: 10,
            fontWeight: 600,
            fill: isHighlighted ? '#0369a1' : '#64748b',
          },
          labelBgStyle: {
            fill: '#ffffff',
            fillOpacity: dimmed ? 0.4 : 0.9,
          },
          labelBgPadding: [4, 2] as [number, number],
          labelBgBorderRadius: 4,
          style: {
            stroke: color,
            strokeWidth: isHighlighted ? 2.2 : 1.3,
            opacity: dimmed ? 0.25 : 0.9,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color,
          },
        };
      });
  }, [models, relationships, selectedModelName]);

  const [nodes, setNodes, onNodesChange] = useNodesState<MdlTableNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  useEffect(() => {
    setNodes(buildNodes());
  }, [buildNodes, setNodes]);

  useEffect(() => {
    setEdges(buildEdges());
  }, [buildEdges, setEdges]);

  const handleNodeDragStop = useCallback(
    (_event: MouseEvent | TouchEvent, node: MdlTableNodeType) => {
      const next = loadSavedPositions();
      next[node.id] = node.position;
      savePositions(next);
    },
    []
  );

  if (models.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Belum ada tabel. Klik <strong>Sync Schema</strong> untuk membaca struktur DWH.
      </div>
    );
  }

  return (
    <div className="h-[440px] w-full sm:h-[500px]" aria-label="Diagram relasi ERD interaktif">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_e, node) => onSelectModel(node.id)}
        onNodeDragStop={handleNodeDragStop}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.25}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#cbd5e1" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => (n.id.startsWith('dim_') ? '#6ee7b7' : '#7dd3fc')}
          maskColor="rgba(241, 245, 249, 0.7)"
        />
      </ReactFlow>
    </div>
  );
}
