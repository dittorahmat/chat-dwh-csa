export type WidgetType = "kpi" | "chart" | "table";

export type ChartVariant =
  | "bar"
  | "horizontal_bar"
  | "stacked_bar"
  | "line"
  | "area"
  | "pie"
  | "combo";

export interface SlicerState {
  dateFrom?: string;
  dateTo?: string;
  cabang?: string;
  divisi?: string;
}

export interface WidgetSpec {
  id: string;
  type: WidgetType;
  title: string;
  sql: string;
  span?: number;
  chartType?: ChartVariant;
  xKey?: string;
  yKeys?: string[];
  valueKey?: string;
  format?: "currency" | "number" | "percent";
  rows?: Record<string, unknown>[];
  columns?: string[];
  error?: string;
}

export interface DashboardSpec {
  title: string;
  summary?: string;
  widgets: WidgetSpec[];
  slicer?: SlicerState;
}

export interface SavedDashboard {
  id: string;
  userId: string;
  title: string;
  widgets: WidgetSpec[];
  slicers: SlicerState[];
  sourceSessionId: string | null;
  createdAt: string | number;
  updatedAt: string | number;
}
