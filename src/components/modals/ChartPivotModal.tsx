import React, { useEffect, useMemo, useState } from "react";
import {
  X,
  BarChart3,
  LineChart,
  PieChart,
  ScatterChart,
  AreaChart,
  Layers,
  Sparkles,
  Download,
  FileSpreadsheet,
  Table2,
  Loader2,
  Check,
} from "lucide-react";
import type { QueryColumn } from "../../types";
import type { ExportCellValue } from "../../utils/exportData";
import {
  CHART_PALETTES,
  buildChartSvgString,
  buildMultiSheetChartsExcelBuffer,
  buildPivotChartData,
  buildPivotExcelBuffer,
  formatCompactNumber,
  generateAutoChartSuggestions,
  suggestDefaultPivotConfig,
  type ChartPaletteName,
  type ChartType,
  type PivotAggregation,
  type PivotChartConfig,
  type PivotSortBy,
} from "../../utils/pivotChart";

interface ChartPivotModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultName: string;
  columns: QueryColumn[];
  rows: ExportCellValue[][];
}

const CHART_TYPES: Array<{
  type: ChartType;
  label: string;
  icon: React.ReactNode;
}> = [
  { type: "bar", label: "Bar", icon: <BarChart3 className="w-3.5 h-3.5" /> },
  {
    type: "stacked_bar",
    label: "Stacked",
    icon: <Layers className="w-3.5 h-3.5" />,
  },
  {
    type: "horizontal_bar",
    label: "H-Bar",
    icon: <BarChart3 className="w-3.5 h-3.5 rotate-90" />,
  },
  { type: "line", label: "Line", icon: <LineChart className="w-3.5 h-3.5" /> },
  { type: "area", label: "Area", icon: <AreaChart className="w-3.5 h-3.5" /> },
  { type: "pie", label: "Pie", icon: <PieChart className="w-3.5 h-3.5" /> },
  {
    type: "donut",
    label: "Donut",
    icon: <PieChart className="w-3.5 h-3.5" />,
  },
  {
    type: "scatter",
    label: "Scatter",
    icon: <ScatterChart className="w-3.5 h-3.5" />,
  },
];

const AGGREGATIONS: Array<{ value: PivotAggregation; label: string }> = [
  { value: "avg", label: "AVG (Average)" },
  { value: "sum", label: "SUM (Total)" },
  { value: "count", label: "COUNT (Rows)" },
  { value: "min", label: "MIN (Minimum)" },
  { value: "max", label: "MAX (Maximum)" },
];

const SORT_OPTIONS: Array<{ value: PivotSortBy; label: string }> = [
  { value: "none", label: "Original Order" },
  { value: "value_desc", label: "Value: High → Low" },
  { value: "value_asc", label: "Value: Low → High" },
  { value: "label_asc", label: "Label: A → Z" },
  { value: "label_desc", label: "Label: Z → A" },
];

/**
 * Renders an SVG string to a PNG Uint8Array using an offscreen HTML5 Canvas
 * so ExcelJS can embed the visual chart directly onto its own worksheet.
 * Returns undefined in headless environments (e.g. jsdom) without full Canvas image decoding.
 */
async function renderSvgToPngBytes(
  svgString: string,
  width = 860,
  height = 460
): Promise<Uint8Array | undefined> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return undefined;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const svgBlob = new Blob([svgString], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    const loaded = await new Promise<boolean>((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
      setTimeout(() => resolve(false), 1500);
    });

    if (!loaded) {
      URL.revokeObjectURL(url);
      return undefined;
    }

    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!pngBlob) return undefined;
    const buf = await pngBlob.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return undefined;
  }
}

async function saveBinaryFile(
  bytes: Uint8Array,
  defaultFileName: string,
  filterName: string,
  extensions: string[]
): Promise<boolean> {
  const isTauri =
    typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  if (isTauri) {
    try {
      const [{ save }, { writeFile }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/plugin-fs"),
      ]);
      const filePath = await save({
        defaultPath: defaultFileName,
        filters: [{ name: filterName, extensions }],
      });
      if (!filePath) return false;
      await writeFile(filePath, bytes);
      return true;
    } catch {
      // Fallback to browser download below
    }
  }

  const blob = new Blob([bytes as unknown as BlobPart], {
    type:
      extensions[0] === "svg"
        ? "image/svg+xml;charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export const ChartPivotModal: React.FC<ChartPivotModalProps> = ({
  isOpen,
  onClose,
  defaultName,
  columns,
  rows,
}) => {
  const autoSuggestions = useMemo(
    () => generateAutoChartSuggestions(columns, rows, defaultName || "Chart"),
    [columns, rows, defaultName]
  );

  const [config, setConfig] = useState<PivotChartConfig>(() =>
    autoSuggestions[0]?.config ||
    suggestDefaultPivotConfig(columns, rows, defaultName || "Chart")
  );
  const [activeSuggestionId, setActiveSuggestionId] = useState<string | null>(
    autoSuggestions[0]?.id ?? null
  );
  const [viewTab, setViewTab] = useState<"chart" | "pivot">("chart");
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const first = autoSuggestions[0];
    if (first) {
      setConfig(first.config);
      setActiveSuggestionId(first.id);
    } else {
      setConfig(suggestDefaultPivotConfig(columns, rows, defaultName || "Chart"));
      setActiveSuggestionId(null);
    }
    setStatusMessage(null);
  }, [isOpen, columns, rows, defaultName, autoSuggestions]);

  const pivotResult = useMemo(
    () => buildPivotChartData(columns, rows, config),
    [columns, rows, config]
  );

  const chartSvg = useMemo(
    () => buildChartSvgString(pivotResult, config, 860, 440),
    [pivotResult, config]
  );

  if (!isOpen) return null;

  const toggleYColumn = (colName: string) => {
    setActiveSuggestionId(null);
    setConfig((prev) => {
      const exists = prev.yColumns.includes(colName);
      if (exists) {
        if (prev.yColumns.length <= 1) return prev;
        return {
          ...prev,
          yColumns: prev.yColumns.filter((c) => c !== colName),
        };
      }
      return { ...prev, yColumns: [...prev.yColumns, colName] };
    });
  };

  const handleExportSvg = async () => {
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const bytes = new TextEncoder().encode(chartSvg);
      const safeName = (config.title || defaultName || "chart")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 48);
      const saved = await saveBinaryFile(bytes, `${safeName}.svg`, "SVG Image", [
        "svg",
      ]);
      if (saved) setStatusMessage("Exported SVG chart.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSingleExcel = async () => {
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const pngBytes = await renderSvgToPngBytes(chartSvg, 860, 440);
      const xlsxBytes = await buildPivotExcelBuffer(
        pivotResult,
        config,
        pngBytes
      );
      const safeName = (config.title || defaultName || "pivot_chart")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 48);
      const saved = await saveBinaryFile(
        xlsxBytes,
        `${safeName}_chart.xlsx`,
        "Excel Workbook",
        ["xlsx"]
      );
      if (saved) {
        setStatusMessage(
          "Exported Excel workbook with dedicated Chart & Pivot sheets."
        );
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAllAutoExcel = async () => {
    if (autoSuggestions.length === 0) return;
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const items = [];
      for (const s of autoSuggestions) {
        const res = buildPivotChartData(columns, rows, s.config);
        const svg = buildChartSvgString(res, s.config, 860, 440);
        const png = await renderSvgToPngBytes(svg, 860, 440);
        items.push({ config: s.config, result: res, imagePng: png });
      }
      const xlsxBytes = await buildMultiSheetChartsExcelBuffer(items);
      const safeName = (defaultName || "auto_charts")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 48);
      const saved = await saveBinaryFile(
        xlsxBytes,
        `${safeName}_auto_charts.xlsx`,
        "Excel Workbook",
        ["xlsx"]
      );
      if (saved) {
        setStatusMessage(
          `Exported ${items.length} Auto Charts to separate Excel sheets.`
        );
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pivot Chart Studio"
    >
      <div className="w-full max-w-[1220px] h-[86vh] bg-[#2b2d30] border border-[#393b40] rounded-lg shadow-2xl flex flex-col overflow-hidden text-[#dfe1e5]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#1e1f22] border-b border-[#393b40]">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#3574f0]" />
            <span className="font-semibold text-[13px]">
              Pivot &amp; Chart Studio
            </span>
            <span className="text-[11px] text-[#8c919b] bg-[#2b2d30] px-2 py-0.5 rounded border border-[#393b40]">
              {rows.length.toLocaleString()} rows · {columns.length} cols
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chart modal"
            className="p-1 rounded hover:bg-[#393b40] text-[#9da0a8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auto-Chart Suggestions Bar */}
        {autoSuggestions.length > 0 && (
          <div className="px-4 py-2 bg-[#232529] border-b border-[#393b40] flex items-center gap-2 overflow-x-auto">
            <div className="flex items-center gap-1 text-[11px] font-medium text-amber-300 shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto Suggest:</span>
            </div>
            {autoSuggestions.map((s) => {
              const active = activeSuggestionId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setConfig(s.config);
                    setActiveSuggestionId(s.id);
                  }}
                  title={s.description}
                  className={`px-2.5 py-1 rounded text-[11px] shrink-0 border transition-colors cursor-pointer ${
                    active
                      ? "bg-[#3574f0] border-[#3574f0] text-white font-medium"
                      : "bg-[#1e1f22] border-[#393b40] text-[#c4c8d1] hover:border-[#3574f0] hover:text-white"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Main Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Config Panel */}
          <div className="w-[310px] shrink-0 border-r border-[#393b40] bg-[#25272b] overflow-y-auto p-3.5 space-y-4 text-[12px]">
            {/* Chart Type */}
            <div>
              <label className="block text-[11px] font-medium text-[#9da0a8] mb-1.5">
                Chart Type
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {CHART_TYPES.map((ct) => (
                  <button
                    key={ct.type}
                    type="button"
                    onClick={() => {
                      setActiveSuggestionId(null);
                      setConfig((prev) => ({ ...prev, chartType: ct.type }));
                    }}
                    className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded border text-[10px] cursor-pointer transition-colors ${
                      config.chartType === ct.type
                        ? "bg-[#3574f0] border-[#3574f0] text-white font-medium"
                        : "bg-[#1e1f22] border-[#393b40] text-[#b4b8c2] hover:border-[#5a5d66]"
                    }`}
                  >
                    {ct.icon}
                    <span>{ct.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* X-Axis / Group By */}
            <div>
              <label
                htmlFor="chart-x-column"
                className="block text-[11px] font-medium text-[#9da0a8] mb-1"
              >
                X-Axis / Group By Column
              </label>
              <select
                id="chart-x-column"
                value={config.xColumn}
                onChange={(e) => {
                  setActiveSuggestionId(null);
                  setConfig((prev) => ({ ...prev, xColumn: e.target.value }));
                }}
                className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[12px]"
              >
                {columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Pivot / Split Series */}
            <div>
              <label
                htmlFor="chart-pivot-column"
                className="block text-[11px] font-medium text-[#9da0a8] mb-1"
              >
                Pivot / Split Series Column (Optional)
              </label>
              <select
                id="chart-pivot-column"
                value={config.pivotColumn}
                onChange={(e) => {
                  setActiveSuggestionId(null);
                  setConfig((prev) => ({
                    ...prev,
                    pivotColumn: e.target.value,
                  }));
                }}
                className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[12px]"
              >
                <option value="">(None — no pivot split)</option>
                {columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Value Columns (Y-Axis) */}
            <div>
              <span className="block text-[11px] font-medium text-[#9da0a8] mb-1">
                Value Columns (Y-Axis)
              </span>
              <div className="max-h-32 overflow-y-auto bg-[#1e1f22] border border-[#393b40] rounded p-1.5 space-y-1">
                {columns.map((c) => {
                  const checked = config.yColumns.includes(c.name);
                  return (
                    <label
                      key={c.name}
                      className="flex items-center gap-2 px-1.5 py-0.5 rounded hover:bg-[#2b2d30] cursor-pointer text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleYColumn(c.name)}
                        className="accent-[#3574f0]"
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Aggregation & Sort */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="chart-agg"
                  className="block text-[11px] font-medium text-[#9da0a8] mb-1"
                >
                  Aggregation
                </label>
                <select
                  id="chart-agg"
                  value={config.aggregation}
                  onChange={(e) => {
                    setActiveSuggestionId(null);
                    setConfig((prev) => ({
                      ...prev,
                      aggregation: e.target.value as PivotAggregation,
                    }));
                  }}
                  className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[11px]"
                >
                  {AGGREGATIONS.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="chart-sort"
                  className="block text-[11px] font-medium text-[#9da0a8] mb-1"
                >
                  Sort By
                </label>
                <select
                  id="chart-sort"
                  value={config.sortBy}
                  onChange={(e) => {
                    setActiveSuggestionId(null);
                    setConfig((prev) => ({
                      ...prev,
                      sortBy: e.target.value as PivotSortBy,
                    }));
                  }}
                  className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[11px]"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Title & Palette */}
            <div>
              <label
                htmlFor="chart-title"
                className="block text-[11px] font-medium text-[#9da0a8] mb-1"
              >
                Chart Title
              </label>
              <input
                id="chart-title"
                type="text"
                value={config.title}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, title: e.target.value }))
                }
                className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[12px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="chart-palette"
                  className="block text-[11px] font-medium text-[#9da0a8] mb-1"
                >
                  Color Palette
                </label>
                <select
                  id="chart-palette"
                  value={config.palette}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      palette: e.target.value as ChartPaletteName,
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[11px]"
                >
                  {Object.keys(CHART_PALETTES).map((p) => (
                    <option key={p} value={p}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="chart-limit"
                  className="block text-[11px] font-medium text-[#9da0a8] mb-1"
                >
                  Top-N Limit
                </label>
                <select
                  id="chart-limit"
                  value={config.limit}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      limit: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] text-[11px]"
                >
                  <option value={10}>Top 10</option>
                  <option value={20}>Top 20</option>
                  <option value={50}>Top 50</option>
                  <option value={0}>All</option>
                </select>
              </div>
            </div>

            {/* Display Toggles */}
            <div className="flex flex-wrap gap-3 pt-1">
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showLegend}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      showLegend: e.target.checked,
                    }))
                  }
                  className="accent-[#3574f0]"
                />
                Legend
              </label>
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showGrid}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      showGrid: e.target.checked,
                    }))
                  }
                  className="accent-[#3574f0]"
                />
                Grid
              </label>
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showValues}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      showValues: e.target.checked,
                    }))
                  }
                  className="accent-[#3574f0]"
                />
                Labels
              </label>
            </div>
          </div>

          {/* Right Preview Panel */}
          <div className="flex-1 flex flex-col min-w-0 bg-[#1e1f22]">
            {/* View Tabs */}
            <div className="flex items-center justify-between px-4 py-2 border-b border-[#393b40] bg-[#25272b]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewTab("chart")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                    viewTab === "chart"
                      ? "bg-[#3574f0] text-white font-medium"
                      : "text-[#9da0a8] hover:text-white"
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Chart Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab("pivot")}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                    viewTab === "pivot"
                      ? "bg-[#3574f0] text-white font-medium"
                      : "text-[#9da0a8] hover:text-white"
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>
                    Pivot Table ({pivotResult.categories.length} ×{" "}
                    {pivotResult.series.length})
                  </span>
                </button>
              </div>
              <div className="text-[11px] text-[#8c919b]">
                Grand Total:{" "}
                <span className="text-[#dfe1e5] font-semibold">
                  {formatCompactNumber(pivotResult.grandTotal)}
                </span>
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
              {viewTab === "chart" ? (
                <div
                  className="w-full h-full flex items-center justify-center"
                  data-testid="pivot-chart-svg-container"
                  dangerouslySetInnerHTML={{ __html: chartSvg }}
                />
              ) : (
                <div className="w-full h-full overflow-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead className="sticky top-0 bg-[#2b2d30] text-[#dfe1e5]">
                      <tr>
                        <th className="px-3 py-2 border border-[#393b40] font-semibold">
                          {config.xColumn}
                        </th>
                        {pivotResult.series.map((s) => (
                          <th
                            key={s.key}
                            className="px-3 py-2 border border-[#393b40] font-semibold text-right"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-sm inline-block"
                                style={{ backgroundColor: s.color }}
                              />
                              {s.label}
                            </span>
                          </th>
                        ))}
                        <th className="px-3 py-2 border border-[#393b40] font-semibold text-right">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pivotResult.categories.map((cat, idx) => (
                        <tr
                          key={cat}
                          className={
                            idx % 2 === 1 ? "bg-[#25272b]/60" : "bg-[#1e1f22]"
                          }
                        >
                          <td className="px-3 py-1.5 border border-[#393b40] font-medium">
                            {cat}
                          </td>
                          {pivotResult.series.map((s) => (
                            <td
                              key={s.key}
                              className="px-3 py-1.5 border border-[#393b40] text-right font-mono"
                            >
                              {s.values[idx] !== null
                                ? formatCompactNumber(s.values[idx]!)
                                : "—"}
                            </td>
                          ))}
                          <td className="px-3 py-1.5 border border-[#393b40] text-right font-mono font-semibold text-emerald-300">
                            {formatCompactNumber(pivotResult.rowTotals[idx] ?? 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 bg-[#1e1f22] border-t border-[#393b40] flex items-center justify-between gap-3">
          <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
            {statusMessage && (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{statusMessage}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportSvg}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2b2d30] border border-[#393b40] hover:border-[#5a5d66] text-[12px] cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export SVG</span>
            </button>
            {autoSuggestions.length > 1 && (
              <button
                type="button"
                onClick={handleExportAllAutoExcel}
                disabled={isExporting}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2b2d30] border border-amber-500/60 text-amber-300 hover:bg-amber-500/15 text-[12px] cursor-pointer disabled:opacity-50"
                title="Export all auto-suggested charts onto separate sheets in one Excel workbook"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  Export All Auto Charts ({autoSuggestions.length} Sheets)
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportSingleExcel}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-[12px] cursor-pointer disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              <span>Export Excel (New Chart Sheet)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
