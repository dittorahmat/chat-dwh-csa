import { useState } from "react";

export interface ChartConfig {
  type:
    | "bar"
    | "horizontal_bar"
    | "stacked_bar"
    | "line"
    | "area"
    | "pie"
    | "kpi"
    | "combo";
  xKey: string;
  yKey: string;
  yKeys?: string[];
  title?: string;
}

const PIE_COLORS = [
  "#2563eb",
  "#0891b2",
  "#16a34a",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#db2777",
  "#4f46e5",
  "#0d9488",
  "#ea580c",
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const outerStart = polarToCartesian(cx, cy, outerR, endAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, startAngle);
  const innerStart = polarToCartesian(cx, cy, innerR, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 0 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 1 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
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

  if (chart.type === "kpi") {
    const firstRow = rows[0];
    if (!firstRow) return null;
    const rawVal = Number(firstRow[chart.yKey] ?? 0);
    if (!Number.isFinite(rawVal)) return null;
    const subLabel =
      chart.xKey && chart.xKey !== chart.yKey
        ? `${String(firstRow[chart.xKey] ?? "")} · ${chart.yKey}`
        : chart.yKey;

    return (
      <div className="chart-card chart-kpi-card" role="figure" aria-label={chart.title ?? "KPI"}>
        {chart.title && <div className="chart-title">{chart.title}</div>}
        <div className="chart-kpi-value">{formatFull(rawVal)}</div>
        <div className="chart-kpi-label">{subLabel}</div>
      </div>
    );
  }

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

  if (chart.type === "pie") {
    const positivePoints = points.map((p) => ({
      ...p,
      value: Math.max(0, p.value),
    }));
    const total = positivePoints.reduce((sum, p) => sum + p.value, 0);
    if (total <= 0) {
      return null;
    }

    const size = 220;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = 88;
    const innerR = 46;

    let currentAngle = 0;
    const slices = positivePoints.map((p, idx) => {
      const pct = (p.value / total) * 100;
      const sweep = (p.value / total) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + Math.min(sweep, 359.999);
      currentAngle += sweep;
      return {
        ...p,
        pct,
        color: PIE_COLORS[idx % PIE_COLORS.length],
        path: describeDonutArc(cx, cy, outerR, innerR, startAngle, endAngle),
      };
    });

    const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

    return (
      <div className="chart-card" role="figure" aria-label={chart.title ?? "Data Chart"}>
        {chart.title && <div className="chart-title">{chart.title}</div>}
        <div className="chart-pie-layout">
          <svg viewBox={`0 0 ${size} ${size}`} className="chart-pie-svg">
            {slices.map((slice, idx) => {
              const isHovered = hoveredIdx === idx;
              return (
                <path
                  key={idx}
                  d={slice.path}
                  fill={slice.color}
                  className={`chart-pie-slice ${isHovered ? "active" : ""}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              );
            })}
            <text x={cx} y={cy - 2} textAnchor="middle" className="chart-pie-center-value">
              {activeSlice ? `${activeSlice.pct.toFixed(1)}%` : `${slices.length} items`}
            </text>
            <text x={cx} y={cy + 14} textAnchor="middle" className="chart-pie-center-label">
              {activeSlice
                ? activeSlice.label.length > 12
                  ? `${activeSlice.label.slice(0, 11)}…`
                  : activeSlice.label
                : formatCompact(total)}
            </text>
          </svg>

          <ul className="chart-pie-legend">
            {slices.map((slice, idx) => {
              const isHovered = hoveredIdx === idx;
              return (
                <li
                  key={idx}
                  className={`chart-pie-legend-item ${isHovered ? "active" : ""}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <span
                    className="chart-pie-swatch"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="chart-pie-legend-label">{slice.label}</span>
                  <span className="chart-pie-legend-pct">{slice.pct.toFixed(1)}%</span>
                </li>
              );
            })}
          </ul>
        </div>
        {activeSlice && (
          <div className="chart-tooltip">
            <span>{activeSlice.label}:</span>{" "}
            <strong>
              {formatFull(activeSlice.value)} ({activeSlice.pct.toFixed(1)}%)
            </strong>
          </div>
        )}
      </div>
    );
  }

  const renderSeriesLegend = (keys: string[]) => (
    <div className="chart-series-legend">
      {keys.map((key, idx) => (
        <span key={key} className="chart-series-legend-item">
          <span
            className="chart-pie-swatch"
            style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
          />
          <span>{key}</span>
        </span>
      ))}
    </div>
  );

  if (chart.type === "horizontal_bar") {
    const hWidth = 560;
    const hPadLeft = 148;
    const hPadRight = 56;
    const hPadTop = 12;
    const hPadBottom = 16;
    const rowH = 28;
    const hHeight = hPadTop + hPadBottom + points.length * rowH;
    const hPlotW = hWidth - hPadLeft - hPadRight;
    const hMax = Math.max(...points.map((p) => Math.max(0, p.value)), 1);

    return (
      <div className="chart-card" role="figure" aria-label={chart.title ?? "Data Chart"}>
        {chart.title && <div className="chart-title">{chart.title}</div>}
        <div className="chart-wrap">
          <svg viewBox={`0 0 ${hWidth} ${hHeight}`} className="chart-svg">
            {points.map((p, idx) => {
              const barW = Math.max(2, (Math.max(0, p.value) / hMax) * hPlotW);
              const y = hPadTop + idx * rowH + 4;
              const barH = rowH - 8;
              const isHovered = hoveredIdx === idx;
              const displayLabel = p.label.length > 22 ? `${p.label.slice(0, 21)}…` : p.label;

              return (
                <g
                  key={idx}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="chart-item"
                >
                  <text
                    x={hPadLeft - 8}
                    y={y + barH / 2 + 4}
                    textAnchor="end"
                    className="chart-axis-text"
                  >
                    {displayLabel}
                  </text>
                  <rect
                    x={hPadLeft}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={4}
                    className={`chart-bar ${isHovered ? "active" : ""}`}
                  />
                  <text
                    x={hPadLeft + barW + 6}
                    y={y + barH / 2 + 4}
                    textAnchor="start"
                    className="chart-axis-text"
                  >
                    {formatCompact(p.value)}
                  </text>
                </g>
              );
            })}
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

  if (chart.type === "stacked_bar" && chart.yKeys && chart.yKeys.length >= 2) {
    const keys = chart.yKeys;
    const slicedRows = rows.slice(0, 15);
    const totals = slicedRows.map((row) =>
      keys.reduce((sum, k) => sum + Math.max(0, Number(row[k] ?? 0)), 0)
    );
    const sMax = Math.max(...totals, 1);
    const sWidth = 560;
    const sHeight = 220;
    const sPadLeft = 52;
    const sPadRight = 18;
    const sPadTop = 18;
    const sPadBottom = 42;
    const sPlotW = sWidth - sPadLeft - sPadRight;
    const sPlotH = sHeight - sPadTop - sPadBottom;
    const sYFor = (v: number) => sPadTop + sPlotH - (v / sMax) * sPlotH;
    const sTicks = [0, sMax / 2, sMax];

    return (
      <div className="chart-card" role="figure" aria-label={chart.title ?? "Data Chart"}>
        {chart.title && <div className="chart-title">{chart.title}</div>}
        {renderSeriesLegend(keys)}
        <div className="chart-wrap">
          <svg viewBox={`0 0 ${sWidth} ${sHeight}`} className="chart-svg">
            {sTicks.map((tick, i) => {
              const y = sYFor(tick);
              return (
                <g key={i}>
                  <line x1={sPadLeft} y1={y} x2={sWidth - sPadRight} y2={y} className="chart-grid" />
                  <text x={sPadLeft - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                    {formatCompact(tick)}
                  </text>
                </g>
              );
            })}
            {slicedRows.map((row, idx) => {
              const slotW = sPlotW / slicedRows.length;
              const barW = Math.min(36, slotW * 0.62);
              const x = sPadLeft + idx * slotW + (slotW - barW) / 2;
              const label = String(row[chart.xKey] ?? "-");
              let acc = 0;

              return (
                <g
                  key={idx}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="chart-item"
                >
                  {keys.map((k, kIdx) => {
                    const val = Math.max(0, Number(row[k] ?? 0));
                    const yTop = sYFor(acc + val);
                    const yBottom = sYFor(acc);
                    acc += val;
                    return (
                      <rect
                        key={k}
                        x={x}
                        y={yTop}
                        width={barW}
                        height={Math.max(1, yBottom - yTop)}
                        fill={PIE_COLORS[kIdx % PIE_COLORS.length]}
                        opacity={hoveredIdx === idx ? 0.85 : 1}
                      />
                    );
                  })}
                  <text x={x + barW / 2} y={sHeight - 14} textAnchor="middle" className="chart-axis-text">
                    {label.length > 10 ? `${label.slice(0, 9)}…` : label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        {hoveredIdx !== null && slicedRows[hoveredIdx] && (
          <div className="chart-tooltip">
            <span>{String(slicedRows[hoveredIdx][chart.xKey] ?? "-")}:</span>{" "}
            {keys.map((k, i) => (
              <span key={k}>
                {i > 0 ? " · " : ""}
                <strong>
                  {k}: {formatFull(Number(slicedRows[hoveredIdx][k] ?? 0))}
                </strong>
              </span>
            ))}
          </div>
        )}
      </div>
    );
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

  const renderXAxisLabel = (x: number, label: string) => (
    <text x={x} y={height - 14} textAnchor="middle" className="chart-axis-text">
      {label.length > 10 ? `${label.slice(0, 9)}…` : label}
    </text>
  );

  const yTicks = [minVal, minVal + range / 2, maxVal];

  return (
    <div className="chart-card" role="figure" aria-label={chart.title ?? "Data Chart"}>
      {chart.title && <div className="chart-title">{chart.title}</div>}
      {chart.type === "combo" && chart.yKeys && chart.yKeys.length >= 2 && (
        <div className="chart-series-legend">
          <span className="chart-series-legend-item">
            <span className="chart-pie-swatch" style={{ backgroundColor: "var(--accent)" }} />
            <span>{chart.yKeys[0]}</span>
          </span>
          <span className="chart-series-legend-item">
            <span className="chart-pie-swatch" style={{ backgroundColor: PIE_COLORS[3] }} />
            <span>{chart.yKeys[1]}</span>
          </span>
        </div>
      )}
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
                  {renderXAxisLabel(x + barW / 2, p.label)}
                </g>
              );
            })
          ) : chart.type === "combo" && chart.yKeys && chart.yKeys.length >= 2 ? (
            (() => {
              const lineKey = chart.yKeys[1];
              const lineValues = rows.slice(0, 15).map((r) => Number(r[lineKey] ?? 0));
              const lineMax = Math.max(...lineValues, 0);
              const lineMin = Math.min(...lineValues, 0);
              const lineRange = lineMax - lineMin || 1;
              const lineYFor = (v: number) => padTop + plotH - ((v - lineMin) / lineRange) * plotH;

              return (
                <>
                  {points.map((p, idx) => {
                    const slotW = plotW / points.length;
                    const barW = Math.min(32, slotW * 0.56);
                    const x = padLeft + idx * slotW + (slotW - barW) / 2;
                    const y = p.value >= 0 ? yFor(p.value) : zeroY;
                    const barH = Math.max(2, Math.abs(yFor(p.value) - zeroY));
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
                          className={`chart-bar ${hoveredIdx === idx ? "active" : ""}`}
                        />
                        {renderXAxisLabel(x + barW / 2, p.label)}
                      </g>
                    );
                  })}
                  <polyline
                    fill="none"
                    stroke={PIE_COLORS[3]}
                    strokeWidth={2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={points
                      .map((_, idx) => {
                        const slotW = plotW / points.length;
                        const x = padLeft + idx * slotW + slotW / 2;
                        const y = lineYFor(lineValues[idx] ?? 0);
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />
                  {points.map((_, idx) => {
                    const slotW = plotW / points.length;
                    const x = padLeft + idx * slotW + slotW / 2;
                    const y = lineYFor(lineValues[idx] ?? 0);
                    return (
                      <circle
                        key={`dot-${idx}`}
                        cx={x}
                        cy={y}
                        r={hoveredIdx === idx ? 5.5 : 3.5}
                        fill={PIE_COLORS[3]}
                        stroke="var(--surface)"
                        strokeWidth={1.5}
                      />
                    );
                  })}
                </>
              );
            })()
          ) : (
            <>
              {chart.type === "area" && (
                <polygon
                  className="chart-area-fill"
                  points={[
                    `${padLeft},${zeroY}`,
                    ...points.map((p, idx) => {
                      const x = padLeft + (idx / (points.length - 1)) * plotW;
                      const y = yFor(p.value);
                      return `${x},${y}`;
                    }),
                    `${padLeft + plotW},${zeroY}`,
                  ].join(" ")}
                />
              )}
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
                    {renderXAxisLabel(x, p.label)}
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
