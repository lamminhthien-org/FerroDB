/**
 * @module utils/exportData
 *
 * Data export engine for **Excel (`.xlsx`)** and standalone **Styled HTML** reports,
 * powered by a composable **Block Config** conditional highlight rule evaluator.
 *
 * Supported highlight block types:
 * - `condition`: numeric/date/string comparisons (`>`, `>=`, `<`, `<=`, `=`, `!=`, `between`, `contains`, `not_contains`, `starts_with`, `ends_with`)
 * - `null_check`: `IS NULL` / `IS NOT NULL` checks on a specific column or wildcard (`*`)
 * - `enum_map`: discrete value-to-color mappings (e.g., status badges, ratings)
 *
 * @example
 * ```ts
 * const config = createDefaultExportConfig("equity_portfolio");
 * const html = buildStyledHtmlDocument(columns, rows, config);
 * const workbookBuffer = await buildExcelWorkbookBuffer(columns, rows, config);
 * ```
 */
import ExcelJS from "exceljs";
import type { QueryColumn } from "../types";

export type ExportCellValue = string | number | boolean | null | undefined;

export type HighlightTargetScope = "cell" | "row";

export type ConditionOperator =
  | ">"
  | ">="
  | "<"
  | "<="
  | "="
  | "!="
  | "between"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with";

export type NullCheckMode = "is_not_null" | "is_null";

export interface HighlightStyle {
  bgColor: string; // #RRGGBB
  textColor: string; // #RRGGBB
  bold?: boolean;
  italic?: boolean;
}

export interface ConditionBlock {
  id: string;
  type: "condition";
  label?: string;
  enabled: boolean;
  column: string;
  operator: ConditionOperator;
  value: string;
  value2?: string; // used for "between"
  caseSensitive?: boolean;
  scope: HighlightTargetScope;
  style: HighlightStyle;
}

export interface NullCheckBlock {
  id: string;
  type: "null_check";
  label?: string;
  enabled: boolean;
  column: string; // column name or "*" for any column
  mode: NullCheckMode;
  scope: HighlightTargetScope;
  style: HighlightStyle;
}

export interface EnumColorMapping {
  id: string;
  value: string;
  bgColor: string;
  textColor: string;
  bold?: boolean;
  italic?: boolean;
}

export interface EnumMapBlock {
  id: string;
  type: "enum_map";
  label?: string;
  enabled: boolean;
  column: string;
  caseSensitive?: boolean;
  scope: HighlightTargetScope;
  mappings: EnumColorMapping[];
}

export type HighlightBlock = ConditionBlock | NullCheckBlock | EnumMapBlock;

export interface ExcelExportOptions {
  fileName: string;
  sheetName: string;
  includeHeaderStyle: boolean;
  freezeHeader: boolean;
  autoFilter: boolean;
  autoFitColumns: boolean;
  zebraStriping: boolean;
  blocks: HighlightBlock[];
  columnHeaders?: Record<number, string>;
}

/**
 * Resolves the display header name for a column at `colIdx`, falling back to
 * the original `col.name` when no non-empty custom header is provided.
 */
export function resolveColumnHeader(
  col: QueryColumn,
  colIdx: number,
  columnHeaders?: Record<number, string>
): string {
  const custom = columnHeaders?.[colIdx];
  if (typeof custom === "string") {
    const trimmed = custom.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return col.name;
}

export const COLOR_PRESETS: Array<{ name: string; bg: string; text: string }> = [
  { name: "Soft Yellow", bg: "#FEF08A", text: "#713F12" },
  { name: "Soft Green", bg: "#BBF7D0", text: "#14532D" },
  { name: "Soft Red", bg: "#FECACA", text: "#7F1D1D" },
  { name: "Soft Blue", bg: "#BFDBFE", text: "#1E3A8A" },
  { name: "Soft Purple", bg: "#E9D5FF", text: "#581C87" },
  { name: "Soft Orange", bg: "#FED7AA", text: "#7C2D12" },
  { name: "Soft Teal", bg: "#99F6E4", text: "#134E4A" },
  { name: "Soft Pink", bg: "#FBCFE8", text: "#831843" },
  { name: "Slate Gray", bg: "#E2E8F0", text: "#1E293B" },
];

const VALID_OPERATORS = new Set<ConditionOperator>([
  ">",
  ">=",
  "<",
  "<=",
  "=",
  "!=",
  "between",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
]);

const STATIC_CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFE2E8F0" } },
  bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
  left: { style: "thin", color: { argb: "FFE2E8F0" } },
  right: { style: "thin", color: { argb: "FFE2E8F0" } },
};

const STATIC_CELL_ALIGNMENT: Partial<ExcelJS.Alignment> = {
  vertical: "middle",
};

const STATIC_ZEBRA_FILL: ExcelJS.FillPattern = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF8FAFC" },
};

export function createBlockId(): string {
  return `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Sanitizes an Excel worksheet name per Excel / ExcelJS rules:
 * - No \ / * ? : [ ]
 * - Max 31 characters
 * - Cannot start or end with a single quote (')
 * - Cannot be the reserved name "History" (case-insensitive)
 */
export function sanitizeSheetName(name: string): string {
  let cleaned = (name || "Sheet1")
    .replace(/[\\/*?:[\]]/g, "_")
    .trim()
    .replace(/^'+|'+$/g, "")
    .slice(0, 31)
    .replace(/^'+|'+$/g, "")
    .trim();

  if (!cleaned) {
    return "Sheet1";
  }
  if (cleaned.toLowerCase() === "history") {
    return "History_1";
  }
  return cleaned;
}

/**
 * Normalizes a hex color string to `#RRGGBB` (expanding 3-digit `#RGB`),
 * or returns `fallback` if invalid. Safe for inline CSS output.
 */
export function sanitizeCssColor(hex: unknown, fallback = "#FFFFFF"): string {
  if (typeof hex !== "string") return fallback;
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((ch) => ch + ch)
      .join("")
      .toUpperCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    // Strip alpha channel for standard CSS #RRGGBB
    return `#${cleaned.slice(2).toUpperCase()}`;
  }
  return fallback;
}

export function toExcelArgb(hex: unknown, fallback = "FFFFFFFF"): string {
  if (typeof hex !== "string") return fallback;
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((ch) => ch + ch)
      .join("")
      .toUpperCase();
    return `FF${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `FF${cleaned.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  return fallback;
}

function isNullishValue(val: ExportCellValue): boolean {
  return val === null || val === undefined;
}

function toFiniteNumber(val: ExportCellValue): number | null {
  if (val === null || val === undefined || typeof val === "boolean") {
    return null;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  const trimmed = String(val).trim();
  if (trimmed === "") {
    return null;
  }
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function buildColumnIndexMap(
  columns: QueryColumn[]
): Map<string, number[]> {
  const map = new Map<string, number[]>();
  columns.forEach((col, idx) => {
    const existing = map.get(col.name);
    if (existing) {
      existing.push(idx);
    } else {
      map.set(col.name, [idx]);
    }
  });
  return map;
}

export function evaluateCondition(
  cellValue: ExportCellValue,
  operator: ConditionOperator,
  rawTarget: string,
  rawTarget2?: string,
  caseSensitive = false
): boolean {
  if (isNullishValue(cellValue)) {
    return false;
  }
  if (typeof cellValue === "number" && Number.isNaN(cellValue)) {
    return false;
  }

  // Incomplete condition targets should not accidentally match all rows
  if (
    operator !== "=" &&
    operator !== "!=" &&
    rawTarget === ""
  ) {
    return false;
  }
  if (operator === "between" && (rawTarget === "" || (rawTarget2 ?? "") === "")) {
    return false;
  }

  const numCell = toFiniteNumber(cellValue);
  const numTarget = toFiniteNumber(rawTarget);

  if (
    operator === ">" ||
    operator === ">=" ||
    operator === "<" ||
    operator === "<="
  ) {
    if (numCell !== null && numTarget !== null) {
      if (operator === ">") return numCell > numTarget;
      if (operator === ">=") return numCell >= numTarget;
      if (operator === "<") return numCell < numTarget;
      if (operator === "<=") return numCell <= numTarget;
    }
    // Fallback to lexicographical comparison (works for ISO dates / strings)
    const a = caseSensitive ? String(cellValue) : String(cellValue).toLowerCase();
    const b = caseSensitive ? rawTarget : rawTarget.toLowerCase();
    if (operator === ">") return a > b;
    if (operator === ">=") return a >= b;
    if (operator === "<") return a < b;
    return a <= b;
  }

  if (operator === "between") {
    const numTarget2 = toFiniteNumber(rawTarget2 ?? "");
    if (numCell !== null && numTarget !== null && numTarget2 !== null) {
      const low = Math.min(numTarget, numTarget2);
      const high = Math.max(numTarget, numTarget2);
      return numCell >= low && numCell <= high;
    }
    const a = caseSensitive ? String(cellValue) : String(cellValue).toLowerCase();
    const b1 = caseSensitive ? rawTarget : rawTarget.toLowerCase();
    const b2 = caseSensitive ? (rawTarget2 ?? "") : (rawTarget2 ?? "").toLowerCase();
    const [low, high] = b1 <= b2 ? [b1, b2] : [b2, b1];
    return a >= low && a <= high;
  }

  if (operator === "=" || operator === "!=") {
    let eq: boolean;
    if (numCell !== null && numTarget !== null) {
      eq = numCell === numTarget;
    } else {
      const a = caseSensitive ? String(cellValue) : String(cellValue).toLowerCase();
      const b = caseSensitive ? rawTarget : rawTarget.toLowerCase();
      eq = a === b;
    }
    return operator === "=" ? eq : !eq;
  }

  const hay = caseSensitive ? String(cellValue) : String(cellValue).toLowerCase();
  const needle = caseSensitive ? rawTarget : rawTarget.toLowerCase();

  if (operator === "contains") return hay.includes(needle);
  if (operator === "not_contains") return !hay.includes(needle);
  if (operator === "starts_with") return hay.startsWith(needle);
  if (operator === "ends_with") return hay.endsWith(needle);

  return false;
}

/**
 * Resolves the effective highlight style for a given cell (rowIndex, colIndex)
 * by evaluating enabled blocks in order (later matching blocks override earlier ones).
 */
export function resolveCellHighlight(
  row: ExportCellValue[],
  colIndex: number,
  columns: QueryColumn[],
  blocks: HighlightBlock[],
  colIndicesByName?: Map<string, number[]>
): HighlightStyle | null {
  if (blocks.length === 0) return null;

  const indexMap = colIndicesByName ?? buildColumnIndexMap(columns);
  let resolved: HighlightStyle | null = null;

  for (const block of blocks) {
    if (!block.enabled) continue;

    if (block.type === "condition") {
      const matchingCols = indexMap.get(block.column);
      if (!matchingCols || matchingCols.length === 0) continue;

      if (block.scope === "cell") {
        if (!matchingCols.includes(colIndex)) continue;
        const matches = evaluateCondition(
          row[colIndex],
          block.operator,
          block.value,
          block.value2,
          block.caseSensitive
        );
        if (matches) {
          resolved = { ...block.style };
        }
      } else {
        const matches = matchingCols.some((targetIdx) =>
          evaluateCondition(
            row[targetIdx],
            block.operator,
            block.value,
            block.value2,
            block.caseSensitive
          )
        );
        if (matches) {
          resolved = { ...block.style };
        }
      }
    } else if (block.type === "null_check") {
      if (block.column === "*") {
        if (block.scope === "cell") {
          const isNull = isNullishValue(row[colIndex]);
          const matches = block.mode === "is_null" ? isNull : !isNull;
          if (matches) resolved = { ...block.style };
        } else {
          let hasNull = false;
          for (let c = 0; c < columns.length; c++) {
            if (isNullishValue(row[c])) {
              hasNull = true;
              break;
            }
          }
          const matches = block.mode === "is_null" ? hasNull : !hasNull;
          if (matches) resolved = { ...block.style };
        }
      } else {
        const matchingCols = indexMap.get(block.column);
        if (!matchingCols || matchingCols.length === 0) continue;

        if (block.scope === "cell") {
          if (!matchingCols.includes(colIndex)) continue;
          const isNull = isNullishValue(row[colIndex]);
          const matches = block.mode === "is_null" ? isNull : !isNull;
          if (matches) resolved = { ...block.style };
        } else {
          const matches = matchingCols.some((targetIdx) => {
            const isNull = isNullishValue(row[targetIdx]);
            return block.mode === "is_null" ? isNull : !isNull;
          });
          if (matches) resolved = { ...block.style };
        }
      }
    } else if (block.type === "enum_map") {
      const matchingCols = indexMap.get(block.column);
      if (!matchingCols || matchingCols.length === 0) continue;
      if (!Array.isArray(block.mappings) || block.mappings.length === 0) continue;

      const indicesToCheck =
        block.scope === "cell"
          ? matchingCols.includes(colIndex)
            ? [colIndex]
            : []
          : matchingCols;

      for (const targetIdx of indicesToCheck) {
        const rawVal = row[targetIdx];
        if (isNullishValue(rawVal)) continue;

        const cellStr = block.caseSensitive
          ? String(rawVal)
          : String(rawVal).toLowerCase();

        let matchedMapping: EnumColorMapping | null = null;
        for (const mapping of block.mappings) {
          if (typeof mapping.value !== "string" || mapping.value === "") continue;
          const mapStr = block.caseSensitive
            ? mapping.value
            : mapping.value.toLowerCase();
          if (cellStr === mapStr) {
            matchedMapping = mapping;
            break;
          }
        }
        if (matchedMapping) {
          resolved = {
            bgColor: matchedMapping.bgColor,
            textColor: matchedMapping.textColor,
            bold: matchedMapping.bold,
            italic: matchedMapping.italic,
          };
          break;
        }
      }
    }
  }

  return resolved;
}

/**
 * Validates and normalizes JSON input for HighlightBlock[] config.
 * Throws a clear Error message if the structure is invalid.
 */
export function parseHighlightBlocksJson(
  rawJson: string,
  fallbackColumn = ""
): HighlightBlock[] {
  const parsed: unknown = JSON.parse(rawJson);
  if (!Array.isArray(parsed)) {
    throw new Error("Block config JSON must be an array of highlight blocks.");
  }

  return parsed.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Block #${idx + 1} must be a JSON object.`);
    }
    const obj = item as Record<string, unknown>;
    const type = obj.type;
    const id =
      typeof obj.id === "string" && obj.id.trim() ? obj.id : createBlockId();
    const enabled = obj.enabled !== false;
    const scope: HighlightTargetScope =
      obj.scope === "row" || obj.scope === "cell" ? obj.scope : "cell";
    const column =
      typeof obj.column === "string" && obj.column.length > 0
        ? obj.column
        : fallbackColumn;

    const parseStyle = (rawStyle: unknown, presetIdx: number): HighlightStyle => {
      const preset = COLOR_PRESETS[presetIdx % COLOR_PRESETS.length];
      if (!rawStyle || typeof rawStyle !== "object" || Array.isArray(rawStyle)) {
        return {
          bgColor: preset.bg,
          textColor: preset.text,
          bold: false,
          italic: false,
        };
      }
      const s = rawStyle as Record<string, unknown>;
      return {
        bgColor: sanitizeCssColor(s.bgColor, preset.bg),
        textColor: sanitizeCssColor(s.textColor, preset.text),
        bold: Boolean(s.bold),
        italic: Boolean(s.italic),
      };
    };

    if (type === "condition") {
      const operator: ConditionOperator =
        typeof obj.operator === "string" &&
        VALID_OPERATORS.has(obj.operator as ConditionOperator)
          ? (obj.operator as ConditionOperator)
          : ">";
      return {
        id,
        type: "condition",
        enabled,
        column,
        operator,
        value: obj.value !== undefined && obj.value !== null ? String(obj.value) : "",
        value2:
          obj.value2 !== undefined && obj.value2 !== null
            ? String(obj.value2)
            : undefined,
        caseSensitive: Boolean(obj.caseSensitive),
        scope,
        style: parseStyle(obj.style, idx),
      };
    }

    if (type === "null_check") {
      const mode: NullCheckMode =
        obj.mode === "is_null" || obj.mode === "is_not_null"
          ? obj.mode
          : "is_not_null";
      return {
        id,
        type: "null_check",
        enabled,
        column: column || "*",
        mode,
        scope,
        style: parseStyle(obj.style, idx),
      };
    }

    if (type === "enum_map") {
      const rawMappings = Array.isArray(obj.mappings) ? obj.mappings : [];
      const mappings: EnumColorMapping[] = rawMappings.map((m, mIdx) => {
        const preset = COLOR_PRESETS[mIdx % COLOR_PRESETS.length];
        if (!m || typeof m !== "object" || Array.isArray(m)) {
          return {
            id: createBlockId(),
            value: "",
            bgColor: preset.bg,
            textColor: preset.text,
            bold: true,
          };
        }
        const mo = m as Record<string, unknown>;
        return {
          id:
            typeof mo.id === "string" && mo.id.trim() ? mo.id : createBlockId(),
          value:
            mo.value !== undefined && mo.value !== null ? String(mo.value) : "",
          bgColor: sanitizeCssColor(mo.bgColor, preset.bg),
          textColor: sanitizeCssColor(mo.textColor, preset.text),
          bold: Boolean(mo.bold),
          italic: Boolean(mo.italic),
        };
      });
      return {
        id,
        type: "enum_map",
        enabled,
        column,
        caseSensitive: Boolean(obj.caseSensitive),
        scope,
        mappings,
      };
    }

    throw new Error(
      `Block #${idx + 1} has unsupported type "${String(type)}". Expected "condition", "null_check", or "enum_map".`
    );
  });
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates a clean, standalone styled HTML document representing the table data.
 * Optionally applies highlight blocks if provided.
 */
export function buildHtmlExport(params: {
  title: string;
  columns: QueryColumn[];
  rows: ExportCellValue[][];
  blocks?: HighlightBlock[];
  columnHeaders?: Record<number, string>;
  includeColumnTypes?: boolean;
}): string {
  const {
    title,
    columns,
    rows,
    blocks = [],
    columnHeaders,
    includeColumnTypes = false,
  } = params;
  const safeTitle = escapeHtml(title || "Export");
  const colIndexMap = blocks.length > 0 ? buildColumnIndexMap(columns) : undefined;

  const headerCells = columns
    .map((col, colIdx) => {
      const displayName = resolveColumnHeader(col, colIdx, columnHeaders);
      return `<th><div>${escapeHtml(displayName)}</div>${
        includeColumnTypes && col.dataType
          ? `<span class="col-type">${escapeHtml(col.dataType)}</span>`
          : ""
      }</th>`;
    })
    .join("");

  const bodyRows = rows
    .map((row) => {
      const cells = columns
        .map((_, colIdx) => {
          const val = row[colIdx];
          const style =
            blocks.length > 0
              ? resolveCellHighlight(row, colIdx, columns, blocks, colIndexMap)
              : null;

          const inlineStyles: string[] = [];
          if (style) {
            inlineStyles.push(
              `background-color:${sanitizeCssColor(style.bgColor, "#FFFFFF")}`
            );
            inlineStyles.push(
              `color:${sanitizeCssColor(style.textColor, "#0F172A")}`
            );
            if (style.bold) inlineStyles.push("font-weight:700");
            if (style.italic) {
              inlineStyles.push("font-style:italic");
            } else if (val === null || val === undefined) {
              inlineStyles.push("font-style:normal");
            }
          }
          const styleAttr =
            inlineStyles.length > 0 ? ` style="${inlineStyles.join(";")}"` : "";

          if (val === null || val === undefined) {
            return `<td class="null-cell"${styleAttr}>NULL</td>`;
          }
          return `<td${styleAttr}>${escapeHtml(String(val))}</td>`;
        })
        .join("");
      return `      <tr>${cells}</tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      font-size: 13px;
    }
    .header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .header h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
    }
    .meta {
      color: #64748b;
      font-size: 12px;
    }
    .table-wrap {
      overflow: auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }
    thead th {
      position: sticky;
      top: 0;
      background: #1e293b;
      color: #f8fafc;
      font-weight: 600;
      padding: 9px 12px;
      border-bottom: 1px solid #334155;
      white-space: nowrap;
    }
    thead th .col-type {
      display: block;
      font-size: 10px;
      font-weight: 400;
      color: #94a3b8;
      margin-top: 2px;
    }
    tbody td {
      padding: 7px 12px;
      border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #f1f5f9;
      white-space: pre-wrap;
      word-break: break-word;
    }
    tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    tbody tr:hover td {
      filter: brightness(0.97);
    }
    td.null-cell {
      color: #94a3b8;
      font-style: italic;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>${safeTitle}</h1>
    <div class="meta">${rows.length} row${rows.length === 1 ? "" : "s"} &middot; ${columns.length} column${columns.length === 1 ? "" : "s"}</div>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>${headerCells}</tr>
      </thead>
      <tbody>
${bodyRows}
      </tbody>
    </table>
  </div>
</body>
</html>`;
}

function toSafeExcelCellValue(val: unknown): string | number | boolean | Date | null {
  if (val === null || val === undefined) return null;
  if (
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean" ||
    val instanceof Date
  ) {
    return val;
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

/**
 * Generates an Excel (.xlsx) workbook buffer using ExcelJS with custom highlight blocks.
 */
export async function buildExcelWorkbookBuffer(params: {
  columns: QueryColumn[];
  rows: ExportCellValue[][];
  options: ExcelExportOptions;
}): Promise<Uint8Array<ArrayBuffer>> {
  const { columns, rows, options } = params;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "FerroLensDB";
  workbook.created = new Date();

  const sheetName = sanitizeSheetName(options.sheetName);
  const worksheet = workbook.addWorksheet(sheetName, {
    views: options.freezeHeader ? [{ state: "frozen", ySplit: 1 }] : undefined,
  });

  // Define columns
  worksheet.columns = columns.map((col, colIdx) => {
    const headerName = resolveColumnHeader(col, colIdx, options.columnHeaders);
    let width = Math.max(headerName.length + 4, 12);
    if (options.autoFitColumns) {
      const sampleCount = Math.min(rows.length, 200);
      for (let r = 0; r < sampleCount; r++) {
        const val = rows[r]?.[colIdx];
        const len = val === null || val === undefined ? 4 : String(val).length + 2;
        if (len > width) width = len;
      }
      width = Math.min(width, 48);
    }
    return {
      header: headerName,
      key: `col_${colIdx}`,
      width,
    };
  });

  // Style header row
  const headerRow = worksheet.getRow(1);
  if (options.includeHeaderStyle) {
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = {
        bold: true,
        color: { argb: "FFFFFFFF" },
        size: 11,
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1E293B" },
      };
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = {
        top: { style: "thin", color: { argb: "FF334155" } },
        bottom: { style: "medium", color: { argb: "FF334155" } },
        left: { style: "thin", color: { argb: "FF334155" } },
        right: { style: "thin", color: { argb: "FF334155" } },
      };
    });
  }

  const colIndexMap =
    options.blocks.length > 0 ? buildColumnIndexMap(columns) : undefined;

  // Add data rows and apply highlight blocks
  rows.forEach((rowData, rowIdx) => {
    const excelValues = columns.map((_, colIdx) =>
      toSafeExcelCellValue(rowData[colIdx])
    );
    const excelRow = worksheet.addRow(excelValues);
    const isEvenRow = rowIdx % 2 === 1;

    columns.forEach((_, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const highlight =
        options.blocks.length > 0
          ? resolveCellHighlight(
              rowData,
              colIdx,
              columns,
              options.blocks,
              colIndexMap
            )
          : null;

      cell.border = STATIC_CELL_BORDER;
      cell.alignment = STATIC_CELL_ALIGNMENT;

      if (highlight) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: toExcelArgb(highlight.bgColor, "FFFFFFFF") },
        };
        cell.font = {
          color: { argb: toExcelArgb(highlight.textColor, "FF0F172A") },
          bold: Boolean(highlight.bold),
          italic: Boolean(highlight.italic),
        };
      } else if (options.zebraStriping && isEvenRow) {
        cell.fill = STATIC_ZEBRA_FILL;
      }
    });
  });

  if (options.autoFilter && columns.length > 0) {
    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, rows.length + 1), column: columns.length },
    };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(
    buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer).slice().buffer
  );
}

export function triggerFileDownload(
  data: BlobPart,
  fileName: string,
  mimeType: string
): void {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revocation so Safari / WKWebView (Tauri macOS) finishes reading the blob
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ensureExtension(fileName: string, ext: string): string {
  const cleanExt = ext.startsWith(".") ? ext : `.${ext}`;
  const trimmed = (fileName || "export").trim();
  return trimmed.toLowerCase().endsWith(cleanExt.toLowerCase())
    ? trimmed
    : `${trimmed}${cleanExt}`;
}

export async function exportToExcelFile(params: {
  columns: QueryColumn[];
  rows: ExportCellValue[][];
  options: ExcelExportOptions;
}): Promise<void> {
  const bytes = await buildExcelWorkbookBuffer(params);
  const finalName = ensureExtension(params.options.fileName, ".xlsx");
  triggerFileDownload(
    bytes,
    finalName,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
}

export function exportToHtmlFile(params: {
  fileName: string;
  title: string;
  columns: QueryColumn[];
  rows: ExportCellValue[][];
  blocks?: HighlightBlock[];
  columnHeaders?: Record<number, string>;
}): void {
  const html = buildHtmlExport({
    title: params.title,
    columns: params.columns,
    rows: params.rows,
    blocks: params.blocks,
    columnHeaders: params.columnHeaders,
  });
  const finalName = ensureExtension(params.fileName, ".html");
  triggerFileDownload(html, finalName, "text/html;charset=utf-8;");
}
