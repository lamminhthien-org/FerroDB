/**
 * @module utils/pivotChart
 *
 * Interactive Pivot & Multi-Chart data transformation, SVG rendering,
 * and formatted Excel (.xlsx) pivot export engine.
 */
import ExcelJS from "exceljs";
import type { QueryColumn } from "../types";
import { sanitizeSheetName, type ExportCellValue } from "./exportData";

export type ChartType =
  | "bar"
  | "stacked_bar"
  | "horizontal_bar"
  | "line"
  | "area"
  | "pie"
  | "donut"
  | "scatter";

export type PivotAggregation = "sum" | "avg" | "count" | "min" | "max";

export type PivotSortBy =
  | "none"
  | "label_asc"
  | "label_desc"
  | "value_desc"
  | "value_asc";

export type ChartPaletteName =
  | "vibrant"
  | "ocean"
  | "sunset"
  | "emerald"
  | "pastel";

export const CHART_PALETTES: Record<ChartPaletteName, string[]> = {
  vibrant: [
    "#3574F0",
    "#10B981",
    "#F59E0B",
    "#EF4444",
    "#8B5CF6",
    "#EC4899",
    "#06B6D4",
    "#F97316",
    "#84CC16",
    "#6366F1",
  ],
  ocean: [
    "#0284C7",
    "#0EA5E9",
    "#06B6D4",
    "#14B8A6",
    "#2563EB",
    "#3B82F6",
    "#38BDF8",
    "#2DD4BF",
    "#6366F1",
    "#0369A1",
  ],
  sunset: [
    "#F97316",
    "#EF4444",
    "#F59E0B",
    "#EC4899",
    "#D946EF",
    "#FB7185",
    "#FBBF24",
    "#FB923C",
    "#A855F7",
    "#E11D48",
  ],
  emerald: [
    "#10B981",
    "#059669",
    "#34D399",
    "#14B8A6",
    "#84CC16",
    "#22C55E",
    "#0D9488",
    "#65A30D",
    "#2DD4BF",
    "#4ADE80",
  ],
  pastel: [
    "#60A5FA",
    "#34D399",
    "#FBBF24",
    "#F87171",
    "#A78BFA",
    "#F472B6",
    "#22D3EE",
    "#FB923C",
    "#A3E635",
    "#818CF8",
  ],
};

export interface PivotChartConfig {
  title: string;
  chartType: ChartType;
  xColumn: string;
  pivotColumn: string; // "" means no pivot split
  yColumns: string[];
  aggregation: PivotAggregation;
  sortBy: PivotSortBy;
  limit: number; // 0 = no limit
  palette: ChartPaletteName;
  showLegend: boolean;
  showGrid: boolean;
  showValues: boolean;
}

export interface PivotSeries {
  key: string;
  label: string;
  color: string;
  values: (number | null)[];
  total: number;
}

export interface ScatterPoint {
  x: number;
  y: number;
  seriesKey: string;
  seriesLabel: string;
  color: string;
  label: string;
}

export interface PivotChartResult {
  categories: string[];
  series: PivotSeries[];
  scatterPoints: ScatterPoint[];
  rowTotals: number[];
  grandTotal: number;
  sourceRowCount: number;
}

export function parseNumericValue(val: ExportCellValue): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "boolean") return val ? 1 : 0;
  const cleaned = String(val).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function isNumericColumn(
  columns: QueryColumn[],
  rows: ExportCellValue[][],
  colIdx: number
): boolean {
  const col = columns[colIdx];
  if (!col) return false;
  const dt = (col.dataType || "").toLowerCase();
  if (
    dt.includes("int") ||
    dt.includes("num") ||
    dt.includes("dec") ||
    dt.includes("float") ||
    dt.includes("double") ||
    dt.includes("real") ||
    dt.includes("money")
  ) {
    return true;
  }
  const sample = rows.slice(0, 50);
  let nonNull = 0;
  let numeric = 0;
  for (const row of sample) {
    const v = row[colIdx];
    if (v === null || v === undefined || v === "") continue;
    nonNull++;
    if (parseNumericValue(v) !== null) numeric++;
  }
  return nonNull > 0 && numeric / nonNull >= 0.8;
}

export interface AutoChartSuggestion {
  id: string;
  label: string;
  description: string;
  config: PivotChartConfig;
}

function isDateLikeColumn(col: QueryColumn, rows: ExportCellValue[][], colIdx: number): boolean {
  const name = col.name.toLowerCase();
  const dt = (col.dataType || "").toLowerCase();
  if (
    dt.includes("date") ||
    dt.includes("time") ||
    name.includes("month") ||
    name.includes("date") ||
    name.includes("year") ||
    name.includes("quarter") ||
    name.includes("period") ||
    name.includes("thang") ||
    name.includes("ngay")
  ) {
    return true;
  }
  const sample = rows.slice(0, 20);
  let matched = 0;
  let nonNull = 0;
  for (const row of sample) {
    const v = row[colIdx];
    if (v === null || v === undefined || v === "") continue;
    nonNull++;
    if (/^\d{4}[-/]\d{2}([-/]\d{2})?$/.test(String(v).trim())) matched++;
  }
  return nonNull > 0 && matched / nonNull >= 0.7;
}

/**
 * Automatically analyzes the dataset columns and rows to suggest 2-5
 * high-value charts (time-series trend, pivot stacked breakdown,
 * top-category comparison, share donut, and numeric scatter).
 */
export function generateAutoChartSuggestions(
  columns: QueryColumn[],
  rows: ExportCellValue[][],
  defaultTitle = "Data Analysis"
): AutoChartSuggestion[] {
  const numericCols: Array<{ name: string; idx: number }> = [];
  const dateCols: Array<{ name: string; idx: number }> = [];
  const catCols: Array<{ name: string; idx: number; cardinality: number }> = [];

  columns.forEach((col, idx) => {
    if (isDateLikeColumn(col, rows, idx)) {
      dateCols.push({ name: col.name, idx });
    } else if (isNumericColumn(columns, rows, idx)) {
      if (!/^id$|_id$/i.test(col.name)) {
        numericCols.push({ name: col.name, idx });
      }
    } else {
      const uniq = new Set<string>();
      for (const r of rows.slice(0, 500)) {
        const v = r[idx];
        if (v !== null && v !== undefined && v !== "") uniq.add(String(v));
      }
      catCols.push({ name: col.name, idx, cardinality: uniq.size });
    }
  });

  // Fallback if all numeric columns were id-like
  if (numericCols.length === 0) {
    columns.forEach((col, idx) => {
      if (isNumericColumn(columns, rows, idx)) {
        numericCols.push({ name: col.name, idx });
      }
    });
  }

  const primaryY = numericCols[0]?.name;
  const secondaryY = numericCols[1]?.name;
  const primaryDate = dateCols[0]?.name;

  // Sort categorical columns: low-cardinality (2..8) are great for Pivot / Split Series
  const pivotCandidates = catCols
    .filter((c) => c.cardinality >= 2 && c.cardinality <= 10)
    .sort((a, b) => a.cardinality - b.cardinality);
  const primaryCat = catCols[0]?.name;
  const pivotCol =
    pivotCandidates.find((c) => c.name !== primaryDate)?.name ||
    catCols[1]?.name ||
    "";

  const suggestions: AutoChartSuggestion[] = [];

  if (!primaryY) {
    // Count-only fallback
    if (primaryCat) {
      suggestions.push({
        id: "auto-count-bar",
        label: `Count by ${primaryCat}`,
        description: `Record distribution across ${primaryCat}`,
        config: {
          title: `${defaultTitle} - Count by ${primaryCat}`,
          chartType: "bar",
          xColumn: primaryCat,
          pivotColumn: "",
          yColumns: [primaryCat],
          aggregation: "count",
          sortBy: "value_desc",
          limit: 15,
          palette: "vibrant",
          showLegend: true,
          showGrid: true,
          showValues: true,
        },
      });
    }
    return suggestions;
  }

  // 1. Time-series trend (Line / Area) with optional pivot
  if (primaryDate) {
    suggestions.push({
      id: "auto-trend-line",
      label: pivotCol
        ? `Trend: ${primaryY} over ${primaryDate} by ${pivotCol}`
        : `Trend: ${primaryY} over ${primaryDate}`,
      description: "Time-series line chart tracking changes over time",
      config: {
        title: `${defaultTitle} - ${primaryY} Trend`,
        chartType: "line",
        xColumn: primaryDate,
        pivotColumn: pivotCol,
        yColumns: [primaryY],
        aggregation: "avg",
        sortBy: "label_asc",
        limit: 24,
        palette: "vibrant",
        showLegend: true,
        showGrid: true,
        showValues: false,
      },
    });
  }

  // 2. Pivot Stacked Bar (Category x Pivot)
  const barX = primaryCat || primaryDate;
  const barPivot =
    pivotCandidates.find((c) => c.name !== barX)?.name || "";
  if (barX && barPivot) {
    suggestions.push({
      id: "auto-pivot-stacked",
      label: `Pivot: ${primaryY} by ${barX} × ${barPivot}`,
      description: `Stacked comparison pivoting ${barPivot} across ${barX}`,
      config: {
        title: `${defaultTitle} - ${barX} × ${barPivot}`,
        chartType: "stacked_bar",
        xColumn: barX,
        pivotColumn: barPivot,
        yColumns: [primaryY],
        aggregation: "avg",
        sortBy: "value_desc",
        limit: 15,
        palette: "ocean",
        showLegend: true,
        showGrid: true,
        showValues: false,
      },
    });
  }

  // 3. Category Comparison Bar
  if (barX) {
    suggestions.push({
      id: "auto-category-bar",
      label: `Compare: ${primaryY} by ${barX}`,
      description: `Ranked bar chart comparing ${primaryY} across ${barX}`,
      config: {
        title: `${defaultTitle} - ${primaryY} by ${barX}`,
        chartType: "bar",
        xColumn: barX,
        pivotColumn: "",
        yColumns: secondaryY ? [primaryY, secondaryY] : [primaryY],
        aggregation: "avg",
        sortBy: "value_desc",
        limit: 15,
        palette: "emerald",
        showLegend: true,
        showGrid: true,
        showValues: true,
      },
    });
  }

  // 4. Share / Proportion Donut
  const shareCol = pivotCandidates[0]?.name || primaryCat;
  if (shareCol) {
    suggestions.push({
      id: "auto-share-donut",
      label: `Share: ${primaryY} by ${shareCol}`,
      description: `Donut breakdown showing share of total ${primaryY}`,
      config: {
        title: `${defaultTitle} - ${shareCol} Share`,
        chartType: "donut",
        xColumn: shareCol,
        pivotColumn: "",
        yColumns: [primaryY],
        aggregation: "sum",
        sortBy: "value_desc",
        limit: 10,
        palette: "sunset",
        showLegend: true,
        showGrid: false,
        showValues: true,
      },
    });
  }

  // 5. Numeric Correlation Scatter
  if (primaryY && secondaryY) {
    suggestions.push({
      id: "auto-scatter",
      label: `Correlation: ${primaryY} vs ${secondaryY}`,
      description: `Scatter plot comparing ${primaryY} against ${secondaryY}`,
      config: {
        title: `${defaultTitle} - ${primaryY} vs ${secondaryY}`,
        chartType: "scatter",
        xColumn: primaryY,
        pivotColumn: pivotCol,
        yColumns: [secondaryY],
        aggregation: "avg",
        sortBy: "none",
        limit: 50,
        palette: "pastel",
        showLegend: true,
        showGrid: true,
        showValues: false,
      },
    });
  }

  return suggestions;
}

export function suggestDefaultPivotConfig(
  columns: QueryColumn[],
  rows: ExportCellValue[][],
  defaultTitle = "Data Chart"
): PivotChartConfig {
  const numericCols: string[] = [];
  const categoricalCols: string[] = [];

  columns.forEach((col, idx) => {
    if (isNumericColumn(columns, rows, idx)) {
      numericCols.push(col.name);
    } else {
      categoricalCols.push(col.name);
    }
  });

  // Avoid picking pure `id` columns as default Y if other numeric columns exist
  const preferredNumeric =
    numericCols.filter((name) => !/^id$|_id$/i.test(name)) || numericCols;
  const yCol =
    preferredNumeric[0] || numericCols[0] || columns[0]?.name || "";
  const xCol =
    categoricalCols[0] ||
    columns.find((c) => c.name !== yCol)?.name ||
    columns[0]?.name ||
    "";

  return {
    title: defaultTitle,
    chartType: "bar",
    xColumn: xCol,
    pivotColumn: "",
    yColumns: yCol ? [yCol] : [],
    aggregation: "avg",
    sortBy: "none",
    limit: 20,
    palette: "vibrant",
    showLegend: true,
    showGrid: true,
    showValues: false,
  };
}

function aggregateValues(nums: number[], agg: PivotAggregation): number {
  if (nums.length === 0) return 0;
  switch (agg) {
    case "count":
      return nums.length;
    case "sum":
      return nums.reduce((acc, v) => acc + v, 0);
    case "avg":
      return nums.reduce((acc, v) => acc + v, 0) / nums.length;
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
  }
}

export function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return "0";
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(2);
}

/**
 * Computes pivoted series and/or scatter points from tabular query results.
 */
export function buildPivotChartData(
  columns: QueryColumn[],
  rows: ExportCellValue[][],
  config: PivotChartConfig
): PivotChartResult {
  const colIndex = new Map<string, number>();
  columns.forEach((c, idx) => colIndex.set(c.name, idx));

  const xIdx = colIndex.get(config.xColumn) ?? -1;
  const pivotIdx =
    config.pivotColumn && colIndex.has(config.pivotColumn)
      ? colIndex.get(config.pivotColumn)!
      : -1;
  const yColNames = config.yColumns.filter((c) => colIndex.has(c));
  const palette = CHART_PALETTES[config.palette] || CHART_PALETTES.vibrant;

  if (xIdx < 0 || yColNames.length === 0 || rows.length === 0) {
    return {
      categories: [],
      series: [],
      scatterPoints: [],
      rowTotals: [],
      grandTotal: 0,
      sourceRowCount: rows.length,
    };
  }

  // Scatter plot mode: plot raw (x, y) pairs grouped by pivotColumn or yColumn
  if (config.chartType === "scatter") {
    const scatterPoints: ScatterPoint[] = [];
    const seriesMap = new Map<string, { label: string; color: string }>();
    let colorCursor = 0;

    const getSeriesInfo = (key: string, label: string) => {
      let info = seriesMap.get(key);
      if (!info) {
        info = {
          label,
          color: palette[colorCursor % palette.length],
        };
        colorCursor++;
        seriesMap.set(key, info);
      }
      return info;
    };

    const yCol = yColNames[0];
    const yIdx = colIndex.get(yCol)!;

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const xVal = parseNumericValue(row[xIdx]);
      const yVal = parseNumericValue(row[yIdx]);
      if (xVal === null || yVal === null) continue;

      const sKey =
        pivotIdx >= 0
          ? String(row[pivotIdx] ?? "(NULL)")
          : yCol;
      const info = getSeriesInfo(sKey, sKey);
      scatterPoints.push({
        x: xVal,
        y: yVal,
        seriesKey: sKey,
        seriesLabel: info.label,
        color: info.color,
        label: `${sKey}: (${formatCompactNumber(xVal)}, ${formatCompactNumber(yVal)})`,
      });
    }

    const limitedPoints =
      config.limit > 0 ? scatterPoints.slice(0, config.limit * 10) : scatterPoints;

    const series: PivotSeries[] = Array.from(seriesMap.entries()).map(
      ([key, info]) => {
        const pts = limitedPoints.filter((p) => p.seriesKey === key);
        const total = pts.reduce((acc, p) => acc + p.y, 0);
        return {
          key,
          label: info.label,
          color: info.color,
          values: pts.map((p) => p.y),
          total,
        };
      }
    );

    return {
      categories: [],
      series,
      scatterPoints: limitedPoints,
      rowTotals: [],
      grandTotal: series.reduce((acc, s) => acc + s.total, 0),
      sourceRowCount: rows.length,
    };
  }

  // Standard Pivot / Group-By mode
  const categoryOrder: string[] = [];
  const categorySet = new Set<string>();
  const seriesOrder: string[] = [];
  const seriesSet = new Set<string>();

  // buckets[category][seriesKey] = number[]
  const buckets = new Map<string, Map<string, number[]>>();

  for (const row of rows) {
    const rawX = row[xIdx];
    const cat =
      rawX === null || rawX === undefined || rawX === ""
        ? "(NULL)"
        : String(rawX);

    if (!categorySet.has(cat)) {
      categorySet.add(cat);
      categoryOrder.push(cat);
    }

    let catMap = buckets.get(cat);
    if (!catMap) {
      catMap = new Map<string, number[]>();
      buckets.set(cat, catMap);
    }

    const pivotVal =
      pivotIdx >= 0
        ? row[pivotIdx] === null ||
          row[pivotIdx] === undefined ||
          row[pivotIdx] === ""
          ? "(NULL)"
          : String(row[pivotIdx])
        : null;

    for (const yCol of yColNames) {
      const yIdx = colIndex.get(yCol)!;
      const rawY = row[yIdx];

      const seriesKey =
        pivotVal !== null
          ? yColNames.length > 1
            ? `${pivotVal} (${yCol})`
            : pivotVal
          : yCol;

      if (!seriesSet.has(seriesKey)) {
        seriesSet.add(seriesKey);
        seriesOrder.push(seriesKey);
      }

      let arr = catMap.get(seriesKey);
      if (!arr) {
        arr = [];
        catMap.set(seriesKey, arr);
      }

      if (config.aggregation === "count") {
        if (rawY !== null && rawY !== undefined && rawY !== "") {
          arr.push(1);
        }
      } else {
        const num = parseNumericValue(rawY);
        if (num !== null) {
          arr.push(num);
        }
      }
    }
  }

  // Build rows with category + aggregated values
  const computedRows = categoryOrder.map((cat) => {
    const catMap = buckets.get(cat)!;
    const valuesBySeries: Record<string, number | null> = {};
    let rowTotal = 0;

    for (const sKey of seriesOrder) {
      const nums = catMap.get(sKey);
      if (nums && nums.length > 0) {
        const val = aggregateValues(nums, config.aggregation);
        valuesBySeries[sKey] = Number(val.toFixed(4));
        rowTotal += val;
      } else {
        valuesBySeries[sKey] = null;
      }
    }

    return { cat, valuesBySeries, rowTotal };
  });

  // Sort categories
  if (config.sortBy === "label_asc") {
    computedRows.sort((a, b) => a.cat.localeCompare(b.cat));
  } else if (config.sortBy === "label_desc") {
    computedRows.sort((a, b) => b.cat.localeCompare(a.cat));
  } else if (config.sortBy === "value_desc") {
    computedRows.sort((a, b) => b.rowTotal - a.rowTotal);
  } else if (config.sortBy === "value_asc") {
    computedRows.sort((a, b) => a.rowTotal - b.rowTotal);
  }

  // Limit categories
  const slicedRows =
    config.limit > 0 ? computedRows.slice(0, config.limit) : computedRows;

  const categories = slicedRows.map((r) => r.cat);
  const rowTotals = slicedRows.map((r) => Number(r.rowTotal.toFixed(4)));

  const series: PivotSeries[] = seriesOrder.map((sKey, idx) => {
    const values = slicedRows.map((r) => r.valuesBySeries[sKey] ?? null);
    const total = values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
    return {
      key: sKey,
      label: sKey,
      color: palette[idx % palette.length],
      values,
      total: Number(total.toFixed(4)),
    };
  });

  const grandTotal = Number(
    rowTotals.reduce((acc, v) => acc + v, 0).toFixed(4)
  );

  return {
    categories,
    series,
    scatterPoints: [],
    rowTotals,
    grandTotal,
    sourceRowCount: rows.length,
  };
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates a standalone dark-themed SVG string for the configured chart.
 */
export function buildChartSvgString(
  result: PivotChartResult,
  config: PivotChartConfig,
  width = 860,
  height = 460
): string {
  const bg = "#1e1f22";
  const textPrimary = "#dfe1e5";
  const textMuted = "#8c919b";
  const gridColor = "#393b40";

  const padTop = config.title ? 48 : 24;
  const padRight = 28;
  const padBottom = config.showLegend ? 84 : 56;
  const padLeft = config.chartType === "horizontal_bar" ? 130 : 72;

  const plotW = Math.max(100, width - padLeft - padRight);
  const plotH = Math.max(100, height - padTop - padBottom);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background:${bg};font-family:system-ui,-apple-system,sans-serif;">`
  );
  parts.push(`<rect width="${width}" height="${height}" fill="${bg}" rx="8" />`);

  if (config.title) {
    parts.push(
      `<text x="${width / 2}" y="28" text-anchor="middle" fill="${textPrimary}" font-size="15" font-weight="600">${escapeXml(
        config.title
      )}</text>`
    );
  }

  if (
    result.series.length === 0 ||
    (config.chartType !== "scatter" && result.categories.length === 0) ||
    (config.chartType === "scatter" && result.scatterPoints.length === 0)
  ) {
    parts.push(
      `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="${textMuted}" font-size="13">No chartable data for the selected columns.</text>`
    );
    parts.push(`</svg>`);
    return parts.join("\n");
  }

  if (config.chartType === "pie" || config.chartType === "donut") {
    const cx = width / 2;
    const cy = padTop + plotH / 2;
    const outerR = Math.min(plotW, plotH) * 0.42;
    const innerR = config.chartType === "donut" ? outerR * 0.56 : 0;
    const palette = CHART_PALETTES[config.palette] || CHART_PALETTES.vibrant;

    const slices = result.categories.map((cat, idx) => ({
      label: cat,
      value: Math.max(0, result.rowTotals[idx] ?? 0),
      color: palette[idx % palette.length],
    }));
    const total = slices.reduce((a, b) => a + b.value, 0) || 1;
    let angle = -Math.PI / 2;

    slices.forEach((slice) => {
      if (slice.value <= 0) return;
      const frac = slice.value / total;
      const sweep = frac * Math.PI * 2;
      const endAngle = angle + sweep;
      const largeArc = sweep > Math.PI ? 1 : 0;

      const x1 = cx + outerR * Math.cos(angle);
      const y1 = cy + outerR * Math.sin(angle);
      const x2 = cx + outerR * Math.cos(endAngle);
      const y2 = cy + outerR * Math.sin(endAngle);

      let d: string;
      if (innerR > 0) {
        const ix1 = cx + innerR * Math.cos(endAngle);
        const iy1 = cy + innerR * Math.sin(endAngle);
        const ix2 = cx + innerR * Math.cos(angle);
        const iy2 = cy + innerR * Math.sin(angle);
        d = `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
      } else {
        d = `M ${cx} ${cy} L ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      }

      parts.push(
        `<path d="${d}" fill="${slice.color}" stroke="${bg}" stroke-width="1.5"><title>${escapeXml(
          `${slice.label}: ${formatCompactNumber(slice.value)} (${(frac * 100).toFixed(1)}%)`
        )}</title></path>`
      );

      if (config.showValues && frac >= 0.04) {
        const mid = angle + sweep / 2;
        const labelR = innerR > 0 ? (outerR + innerR) / 2 : outerR * 0.65;
        const lx = cx + labelR * Math.cos(mid);
        const ly = cy + labelR * Math.sin(mid);
        parts.push(
          `<text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-size="10" font-weight="600">${(
            frac * 100
          ).toFixed(1)}%</text>`
        );
      }

      angle = endAngle;
    });

    if (config.chartType === "donut") {
      parts.push(
        `<text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="${textMuted}" font-size="11">Total</text>`
      );
      parts.push(
        `<text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="${textPrimary}" font-size="14" font-weight="700">${escapeXml(
          formatCompactNumber(total)
        )}</text>`
      );
    }

    if (config.showLegend) {
      let lx = 24;
      const ly = height - 24;
      slices.slice(0, 8).forEach((s) => {
        parts.push(
          `<rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${s.color}" />`
        );
        const labelText =
          s.label.length > 14 ? s.label.slice(0, 13) + "…" : s.label;
        parts.push(
          `<text x="${lx + 14}" y="${ly}" fill="${textPrimary}" font-size="10">${escapeXml(
            labelText
          )}</text>`
        );
        lx += Math.max(70, labelText.length * 6.5 + 24);
      });
    }

    parts.push(`</svg>`);
    return parts.join("\n");
  }

  if (config.chartType === "scatter") {
    const xs = result.scatterPoints.map((p) => p.x);
    const ys = result.scatterPoints.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const rangeX = maxX - minX || 1;
    const rangeY = maxY - minY || 1;

    if (config.showGrid) {
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH * i) / 4;
        const val = maxY - (rangeY * i) / 4;
        parts.push(
          `<line x1="${padLeft}" y1="${y}" x2="${padLeft + plotW}" y2="${y}" stroke="${gridColor}" stroke-dasharray="3 3" />`
        );
        parts.push(
          `<text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="${textMuted}" font-size="10">${escapeXml(
            formatCompactNumber(val)
          )}</text>`
        );
      }
    }

    result.scatterPoints.forEach((pt) => {
      const cx = padLeft + ((pt.x - minX) / rangeX) * plotW;
      const cy = padTop + plotH - ((pt.y - minY) / rangeY) * plotH;
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="5" fill="${pt.color}" fill-opacity="0.85" stroke="${bg}" stroke-width="1"><title>${escapeXml(
          pt.label
        )}</title></circle>`
      );
    });

    parts.push(`</svg>`);
    return parts.join("\n");
  }

  // Cartesian charts: bar, stacked_bar, horizontal_bar, line, area
  const catCount = result.categories.length;
  const seriesCount = result.series.length;

  let maxVal = 0;
  if (config.chartType === "stacked_bar") {
    maxVal = Math.max(0, ...result.rowTotals);
  } else {
    for (const s of result.series) {
      for (const v of s.values) {
        if (v !== null && v > maxVal) maxVal = v;
      }
    }
  }
  if (maxVal <= 0) maxVal = 1;

  if (config.chartType === "horizontal_bar") {
    if (config.showGrid) {
      for (let i = 0; i <= 4; i++) {
        const x = padLeft + (plotW * i) / 4;
        const val = (maxVal * i) / 4;
        parts.push(
          `<line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + plotH}" stroke="${gridColor}" stroke-dasharray="3 3" />`
        );
        parts.push(
          `<text x="${x}" y="${padTop + plotH + 16}" text-anchor="middle" fill="${textMuted}" font-size="10">${escapeXml(
            formatCompactNumber(val)
          )}</text>`
        );
      }
    }

    const rowSlot = plotH / catCount;
    const barH = Math.max(4, (rowSlot * 0.72) / seriesCount);

    result.categories.forEach((cat, cIdx) => {
      const yBase = padTop + cIdx * rowSlot + rowSlot * 0.14;
      const shortCat = cat.length > 18 ? cat.slice(0, 17) + "…" : cat;
      parts.push(
        `<text x="${padLeft - 8}" y="${padTop + cIdx * rowSlot + rowSlot / 2 + 4}" text-anchor="end" fill="${textPrimary}" font-size="10">${escapeXml(
          shortCat
        )}</text>`
      );

      result.series.forEach((s, sIdx) => {
        const val = Math.max(0, s.values[cIdx] ?? 0);
        const w = (val / maxVal) * plotW;
        const y = yBase + sIdx * barH;
        parts.push(
          `<rect x="${padLeft}" y="${y}" width="${w}" height="${Math.max(
            2,
            barH - 1
          )}" rx="2" fill="${s.color}"><title>${escapeXml(
            `${cat} · ${s.label}: ${formatCompactNumber(val)}`
          )}</title></rect>`
        );
      });
    });
  } else {
    // Vertical grid
    if (config.showGrid) {
      for (let i = 0; i <= 4; i++) {
        const y = padTop + (plotH * i) / 4;
        const val = maxVal * (1 - i / 4);
        parts.push(
          `<line x1="${padLeft}" y1="${y}" x2="${padLeft + plotW}" y2="${y}" stroke="${gridColor}" stroke-dasharray="3 3" />`
        );
        parts.push(
          `<text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="${textMuted}" font-size="10">${escapeXml(
            formatCompactNumber(val)
          )}</text>`
        );
      }
    }

    const colSlot = plotW / catCount;

    // X-axis labels
    result.categories.forEach((cat, cIdx) => {
      const xCenter = padLeft + cIdx * colSlot + colSlot / 2;
      const shortCat = cat.length > 12 ? cat.slice(0, 11) + "…" : cat;
      parts.push(
        `<text x="${xCenter}" y="${padTop + plotH + 16}" text-anchor="middle" fill="${textMuted}" font-size="10">${escapeXml(
          shortCat
        )}</text>`
      );
    });

    if (config.chartType === "bar") {
      const groupW = colSlot * 0.74;
      const barW = Math.max(4, groupW / seriesCount);

      result.categories.forEach((cat, cIdx) => {
        const xStart = padLeft + cIdx * colSlot + (colSlot - groupW) / 2;
        result.series.forEach((s, sIdx) => {
          const val = Math.max(0, s.values[cIdx] ?? 0);
          const h = (val / maxVal) * plotH;
          const x = xStart + sIdx * barW;
          const y = padTop + plotH - h;
          parts.push(
            `<rect x="${x}" y="${y}" width="${Math.max(
              2,
              barW - 1.5
            )}" height="${h}" rx="2" fill="${s.color}"><title>${escapeXml(
              `${cat} · ${s.label}: ${formatCompactNumber(val)}`
            )}</title></rect>`
          );
          if (config.showValues && val > 0) {
            parts.push(
              `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" fill="${textPrimary}" font-size="9">${escapeXml(
                formatCompactNumber(val)
              )}</text>`
            );
          }
        });
      });
    } else if (config.chartType === "stacked_bar") {
      const barW = Math.max(8, colSlot * 0.56);
      result.categories.forEach((cat, cIdx) => {
        const x = padLeft + cIdx * colSlot + (colSlot - barW) / 2;
        let currentY = padTop + plotH;
        result.series.forEach((s) => {
          const val = Math.max(0, s.values[cIdx] ?? 0);
          const h = (val / maxVal) * plotH;
          currentY -= h;
          parts.push(
            `<rect x="${x}" y="${currentY}" width="${barW}" height="${h}" fill="${s.color}"><title>${escapeXml(
              `${cat} · ${s.label}: ${formatCompactNumber(val)}`
            )}</title></rect>`
          );
        });
      });
    } else if (config.chartType === "line" || config.chartType === "area") {
      result.series.forEach((s) => {
        const pts: Array<{ x: number; y: number; val: number; cat: string }> =
          [];
        result.categories.forEach((cat, cIdx) => {
          const val = s.values[cIdx];
          if (val === null) return;
          const x = padLeft + cIdx * colSlot + colSlot / 2;
          const y = padTop + plotH - (Math.max(0, val) / maxVal) * plotH;
          pts.push({ x, y, val, cat });
        });
        if (pts.length === 0) return;

        const lineD = pts
          .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x} ${p.y}`)
          .join(" ");

        if (config.chartType === "area") {
          const areaD = `${lineD} L ${pts[pts.length - 1].x} ${
            padTop + plotH
          } L ${pts[0].x} ${padTop + plotH} Z`;
          parts.push(
            `<path d="${areaD}" fill="${s.color}" fill-opacity="0.22" />`
          );
        }

        parts.push(
          `<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />`
        );

        pts.forEach((p) => {
          parts.push(
            `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${s.color}" stroke="${bg}" stroke-width="1.5"><title>${escapeXml(
              `${p.cat} · ${s.label}: ${formatCompactNumber(p.val)}`
            )}</title></circle>`
          );
          if (config.showValues) {
            parts.push(
              `<text x="${p.x}" y="${p.y - 8}" text-anchor="middle" fill="${textPrimary}" font-size="9">${escapeXml(
                formatCompactNumber(p.val)
              )}</text>`
            );
          }
        });
      });
    }
  }

  // Legend
  if (config.showLegend) {
    let lx = padLeft;
    const ly = height - 18;
    result.series.slice(0, 8).forEach((s) => {
      parts.push(
        `<rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${s.color}" />`
      );
      const labelText =
        s.label.length > 16 ? s.label.slice(0, 15) + "…" : s.label;
      parts.push(
        `<text x="${lx + 14}" y="${ly}" fill="${textPrimary}" font-size="10">${escapeXml(
          labelText
        )}</text>`
      );
      lx += Math.max(76, labelText.length * 6.5 + 24);
    });
  }

  parts.push(`</svg>`);
  return parts.join("\n");
}

export interface ExcelChartSheetItem {
  config: PivotChartConfig;
  result: PivotChartResult;
  /** Optional rendered PNG bytes of the chart to embed on its dedicated Chart worksheet */
  imagePng?: Uint8Array;
}

function makeUniqueSheetName(workbook: ExcelJS.Workbook, baseName: string): string {
  const clean = sanitizeSheetName(baseName);
  if (!workbook.getWorksheet(clean)) return clean;
  for (let i = 2; i < 100; i++) {
    const suffix = `_${i}`;
    const candidate = `${clean.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    if (!workbook.getWorksheet(candidate)) return candidate;
  }
  return `${clean.slice(0, 26)}_${Date.now().toString().slice(-4)}`;
}

function appendChartAndPivotSheets(
  workbook: ExcelJS.Workbook,
  item: ExcelChartSheetItem,
  indexLabel?: string
) {
  const { result, config, imagePng } = item;
  const baseLabel = config.title || indexLabel || "Chart";

  // 1. Dedicated Chart Sheet (draws/embeds the visual chart + KPI summary)
  const chartSheet = workbook.addWorksheet(
    makeUniqueSheetName(workbook, `Chart_${baseLabel}`)
  );
  const titleRow = chartSheet.addRow([config.title || "Chart"]);
  titleRow.font = { bold: true, size: 15, color: { argb: "FF0F172A" } };
  chartSheet.addRow([
    `Type: ${config.chartType.toUpperCase()}`,
    `X-Axis: ${config.xColumn}`,
    `Pivot: ${config.pivotColumn || "None"}`,
    `Aggregation: ${config.aggregation.toUpperCase()}`,
    `Grand Total: ${formatCompactNumber(result.grandTotal)}`,
  ]);
  chartSheet.getRow(2).font = { italic: true, size: 10, color: { argb: "FF475569" } };
  chartSheet.columns = [
    { width: 24 },
    { width: 22 },
    { width: 22 },
    { width: 20 },
    { width: 22 },
  ];

  if (imagePng && imagePng.byteLength > 0) {
    const imageId = workbook.addImage({
      buffer: imagePng as unknown as ExcelJS.Buffer,
      extension: "png",
    });
    chartSheet.addImage(imageId, {
      tl: { col: 0, row: 3 },
      ext: { width: 860, height: 460 },
    });
  }

  // 2. Dedicated Pivot Data Sheet (formatted table with headers, zebra striping, grand total)
  const sheet = workbook.addWorksheet(
    makeUniqueSheetName(workbook, `Pivot_${baseLabel}`)
  );

  const headers = [
    config.xColumn || "Category",
    ...result.series.map((s) => s.label),
    "Total",
  ];
  const headerRow = sheet.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E293B" },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });
  headerRow.height = 24;

  result.categories.forEach((cat, idx) => {
    const rowVals: (string | number | null)[] = [
      cat,
      ...result.series.map((s) => s.values[idx] ?? 0),
      result.rowTotals[idx] ?? 0,
    ];
    const excelRow = sheet.addRow(rowVals);
    if (idx % 2 === 1) {
      excelRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      });
    }
    excelRow.eachCell((cell, colNum) => {
      if (colNum > 1) {
        cell.numFmt = "#,##0.00";
        cell.alignment = { horizontal: "right" };
      }
    });
  });

  const totalRow = sheet.addRow([
    "Grand Total",
    ...result.series.map((s) => s.total),
    result.grandTotal,
  ]);
  totalRow.eachCell((cell, colNum) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE2E8F0" },
    };
    cell.font = { bold: true, color: { argb: "FF0F172A" } };
    if (colNum > 1) {
      cell.numFmt = "#,##0.00";
      cell.alignment = { horizontal: "right" };
    }
  });

  sheet.columns.forEach((col, i) => {
    const headerLen = String(headers[i] || "").length;
    col.width = Math.max(14, Math.min(36, headerLen + 6));
  });

  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

/**
 * Exports a single Pivot Table + Chart onto dedicated worksheets in a formatted `.xlsx` workbook.
 */
export async function buildPivotExcelBuffer(
  result: PivotChartResult,
  config: PivotChartConfig,
  imagePng?: Uint8Array
): Promise<Uint8Array> {
  return buildMultiSheetChartsExcelBuffer([{ result, config, imagePng }]);
}

/**
 * Exports one or more charts, each onto its own dedicated `Chart_*` and `Pivot_*` worksheets,
 * plus a `Chart_Config` overview sheet.
 */
export async function buildMultiSheetChartsExcelBuffer(
  items: ExcelChartSheetItem[]
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "FerroLensDB";
  workbook.created = new Date();

  items.forEach((item, idx) => {
    appendChartAndPivotSheets(workbook, item, `Chart_${idx + 1}`);
  });

  // Overview / Config sheet
  const metaSheet = workbook.addWorksheet(
    makeUniqueSheetName(workbook, "Chart_Config")
  );
  const metaHeader = metaSheet.addRow([
    "#",
    "Title",
    "Chart Type",
    "X-Axis",
    "Pivot Column",
    "Value Columns",
    "Aggregation",
    "Source Rows",
  ]);
  metaHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  metaHeader.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E293B" },
    };
  });

  items.forEach((item, idx) => {
    metaSheet.addRow([
      idx + 1,
      item.config.title,
      item.config.chartType,
      item.config.xColumn,
      item.config.pivotColumn || "(None)",
      item.config.yColumns.join(", "),
      item.config.aggregation.toUpperCase(),
      item.result.sourceRowCount,
    ]);
  });

  metaSheet.columns = [
    { width: 6 },
    { width: 32 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 24 },
    { width: 14 },
    { width: 14 },
  ];

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(arrayBuffer);
}
