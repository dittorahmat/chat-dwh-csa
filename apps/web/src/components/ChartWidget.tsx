import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { KpiCardWidget } from "./KpiCardWidget";
import {
  formatCompact,
  formatIndonesianValue,
  type ValueFormat,
} from "../utils/formatters";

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
  format?: ValueFormat;
}

interface ChartWidgetProps {
  chart: ChartConfig;
  rows: Record<string, unknown>[];
}

const PALETTE = [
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

function normalizeRows(
  rows: Record<string, unknown>[],
  xKey: string,
  seriesKeys: string[]
): Record<string, unknown>[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = {
      ...row,
      [xKey]: String(row[xKey] ?? ""),
    };
    for (const key of seriesKeys) {
      const n = Number(row[key] ?? 0);
      out[key] = Number.isFinite(n) ? n : 0;
    }
    return out;
  });
}

const TOOLTIP_CONTENT_STYLE = {
  borderRadius: "8px",
  borderColor: "#e2e8f0",
  fontSize: "12px",
};

function makeTooltipFormatter(format?: ValueFormat) {
  return (value: unknown): string => {
    const num = Number(value);
    return Number.isFinite(num)
      ? formatIndonesianValue(num, format)
      : String(value ?? "");
  };
}

function renderCartesianChrome(options: {
  xKey: string;
  format?: ValueFormat;
  horizontal?: boolean;
  showLegend?: boolean;
}) {
  const { xKey, format, horizontal = false, showLegend = false } = options;
  const formatter = makeTooltipFormatter(format);
  return (
    <>
      <CartesianGrid
        strokeDasharray="3 3"
        stroke="#e2e8f0"
        vertical={horizontal ? undefined : false}
        horizontal={horizontal ? false : undefined}
      />
      {horizontal ? (
        <>
          <XAxis
            type="number"
            tickFormatter={formatCompact}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
          />
          <YAxis
            type="category"
            dataKey={xKey}
            tick={{ fontSize: 11, fill: "#475569" }}
            tickLine={false}
            axisLine={false}
            width={110}
          />
        </>
      ) : (
        <>
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickLine={false}
            axisLine={{ stroke: "#cbd5e1" }}
          />
          <YAxis
            tickFormatter={formatCompact}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickLine={false}
            axisLine={false}
            width={56}
          />
        </>
      )}
      <Tooltip formatter={formatter} contentStyle={TOOLTIP_CONTENT_STYLE} />
      {showLegend && <Legend wrapperStyle={{ fontSize: "12px" }} />}
    </>
  );
}

export function ChartWidget({ chart, rows }: ChartWidgetProps) {
  if (chart.type === "kpi") {
    return <KpiCardWidget chart={chart} rows={rows} />;
  }

  if (!rows || rows.length === 0) return null;

  const seriesKeys =
    chart.yKeys && chart.yKeys.length > 0 ? chart.yKeys : [chart.yKey];
  const data = normalizeRows(rows, chart.xKey, seriesKeys);

  const renderChart = () => {
    switch (chart.type) {
      case "bar":
        return (
          <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              showLegend: seriesKeys.length > 1,
            })}
            {seriesKeys.map((key, idx) => (
              <Bar
                key={key}
                dataKey={key}
                fill={PALETTE[idx % PALETTE.length]}
                radius={[4, 4, 0, 0]}
              />
            ))}
          </BarChart>
        );

      case "horizontal_bar":
        return (
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 8, right: 20, left: 12, bottom: 8 }}
          >
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              horizontal: true,
              showLegend: seriesKeys.length > 1,
            })}
            {seriesKeys.map((key, idx) => (
              <Bar
                key={key}
                dataKey={key}
                fill={PALETTE[idx % PALETTE.length]}
                radius={[0, 4, 4, 0]}
              />
            ))}
          </BarChart>
        );

      case "stacked_bar":
        return (
          <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              showLegend: true,
            })}
            {seriesKeys.map((key, idx) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="stack"
                fill={PALETTE[idx % PALETTE.length]}
                radius={idx === seriesKeys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
              />
            ))}
          </BarChart>
        );

      case "line":
        return (
          <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              showLegend: seriesKeys.length > 1,
            })}
            {seriesKeys.map((key, idx) => (
              <Line
                key={key}
                type="monotone"
                dataKey={key}
                stroke={PALETTE[idx % PALETTE.length]}
                strokeWidth={2}
                dot={{ r: 3 }}
                activeDot={{ r: 5 }}
              />
            ))}
          </LineChart>
        );

      case "area":
        return (
          <AreaChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              showLegend: seriesKeys.length > 1,
            })}
            {seriesKeys.map((key, idx) => {
              const color = PALETTE[idx % PALETTE.length];
              return (
                <Area
                  key={key}
                  type="monotone"
                  dataKey={key}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              );
            })}
          </AreaChart>
        );

      case "pie":
        return (
          <PieChart>
            <Tooltip
              formatter={makeTooltipFormatter(chart.format)}
              contentStyle={TOOLTIP_CONTENT_STYLE}
            />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
            <Pie
              data={data}
              dataKey={seriesKeys[0]}
              nameKey={chart.xKey}
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={88}
              paddingAngle={2}
            >
              {data.map((_, idx) => (
                <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
              ))}
            </Pie>
          </PieChart>
        );

      case "combo": {
        const primaryKey = seriesKeys[0];
        const secondaryKeys = seriesKeys.slice(1);
        return (
          <ComposedChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
            {renderCartesianChrome({
              xKey: chart.xKey,
              format: chart.format,
              showLegend: true,
            })}
            <Bar
              dataKey={primaryKey}
              fill={PALETTE[0]}
              radius={[4, 4, 0, 0]}
            />
            {secondaryKeys.map((key, idx) => (
              <Line
                key={key}
                type="monotone"
                dataKey={key}
                stroke={PALETTE[(idx + 1) % PALETTE.length]}
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            ))}
          </ComposedChart>
        );
      }
    }
  };

  return (
    <div
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      role="figure"
      aria-label={chart.title ?? "Chart"}
    >
      {chart.title && (
        <div className="mb-3 text-sm font-semibold text-slate-800">{chart.title}</div>
      )}
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {renderChart()}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
