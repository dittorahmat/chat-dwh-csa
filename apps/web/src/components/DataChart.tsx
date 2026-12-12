import { useState } from "react";

export interface ChartConfig {
  type: "bar" | "line";
  xKey: string;
  yKey: string;
  title?: string;
}

interface DataChartProps {
  chart: ChartConfig;
  rows: Record<string, unknown>[];
}

function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatFull(value: number): string {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(value);
}

export function DataChart({ chart, rows }: DataChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const points = rows
    .slice(0, 15)
    .map((row) => ({
      label: String(row[chart.xKey] ?? "-"),
      value: Number(row[chart.yKey] ?? 0),
    }))
    .filter((p) => Number.isFinite(p.value));

  if (points.length < 2) {
    return null;
  }

  const width = 560;
  const height = 220;
  const padLeft = 52;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(...points.map((p) => p.value), 0);
  const minVal = Math.min(...points.map((p) => p.value), 0);
  const range = maxVal - minVal || 1;

  const yFor = (val: number) => padTop + plotH - ((val - minVal) / range) * plotH;
  const zeroY = yFor(0);

  const yTicks = [minVal, minVal + range / 2, maxVal];

  return (
    <div className="chart-card" role="figure" aria-label={chart.title ?? "Data Chart"}>
      {chart.title && <div className="chart-title">{chart.title}</div>}
      <div className="chart-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg">
          {yTicks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="chart-grid"
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                  {formatCompact(tick)}
                </text>
              </g>
            );
          })}

          {chart.type === "bar" ? (
            points.map((p, idx) => {
              const slotW = plotW / points.length;
              const barW = Math.min(36, slotW * 0.62);
              const x = padLeft + idx * slotW + (slotW - barW) / 2;
              const y = p.value >= 0 ? yFor(p.value) : zeroY;
              const barH = Math.max(2, Math.abs(yFor(p.value) - zeroY));
              const isHovered = hoveredIdx === idx;

              return (
                <g
                  key={idx}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="chart-item"
                >
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={4}
                    className={`chart-bar ${isHovered ? "active" : ""}`}
                  />
                  <text
                    x={x + barW / 2}
                    y={height - 14}
                    textAnchor="middle"
                    className="chart-axis-text"
                  >
                    {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
                  </text>
                </g>
              );
            })
          ) : (
            <>
              <polyline
                fill="none"
                className="chart-line"
                points={points
                  .map((p, idx) => {
                    const x = padLeft + (idx / (points.length - 1)) * plotW;
                    const y = yFor(p.value);
                    return `${x},${y}`;
                  })
                  .join(" ")}
              />
              {points.map((p, idx) => {
                const x = padLeft + (idx / (points.length - 1)) * plotW;
                const y = yFor(p.value);
                const isHovered = hoveredIdx === idx;
                return (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="chart-item"
                  >
                    <circle cx={x} cy={y} r={isHovered ? 6 : 4} className="chart-dot" />
                    <text
                      x={x}
                      y={height - 14}
                      textAnchor="middle"
                      className="chart-axis-text"
                    >
                      {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
                    </text>
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>
      {hoveredIdx !== null && points[hoveredIdx] && (
        <div className="chart-tooltip">
          <span>{points[hoveredIdx].label}:</span>{" "}
          <strong>{formatFull(points[hoveredIdx].value)}</strong>
        </div>
      )}
    </div>
  );
}
