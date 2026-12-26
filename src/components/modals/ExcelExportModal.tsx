import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Copy,
  FileSpreadsheet,
  FileCode,
  Sparkles,
  SlidersHorizontal,
  Ban,
  Tags,
  Code2,
  Loader2,
  Eye,
  Check,
  Pencil,
  RotateCcw,
} from "lucide-react";
import type { QueryColumn } from "../../types";
import {
  COLOR_PRESETS,
  buildColumnIndexMap,
  createBlockId,
  exportToExcelFile,
  exportToHtmlFile,
  parseHighlightBlocksJson,
  resolveCellHighlight,
  resolveColumnHeader,
  sanitizeSheetName,
  type ConditionBlock,
  type ConditionOperator,
  type EnumColorMapping,
  type EnumMapBlock,
  type ExportCellValue,
  type HighlightBlock,
  type HighlightStyle,
  type HighlightTargetScope,
  type NullCheckBlock,
  type NullCheckMode,
} from "../../utils/exportData";

interface ExcelExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultName: string;
  columns: QueryColumn[];
  rows: ExportCellValue[][];
}

const OPERATORS: Array<{ value: ConditionOperator; label: string }> = [
  { value: ">", label: "> (greater than)" },
  { value: ">=", label: ">= (greater or equal)" },
  { value: "<", label: "< (less than)" },
  { value: "<=", label: "<= (less or equal)" },
  { value: "=", label: "= (equals)" },
  { value: "!=", label: "!= (not equals)" },
  { value: "between", label: "between" },
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "starts_with", label: "starts with" },
  { value: "ends_with", label: "ends with" },
];

function StylePickerRow({
  style,
  onChange,
}: {
  style: HighlightStyle;
  onChange: (next: HighlightStyle) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-[#393b40]/70">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-[#8c919b]">Fill</span>
        <input
          type="color"
          aria-label="Fill color"
          value={style.bgColor}
          onChange={(e) => onChange({ ...style, bgColor: e.target.value.toUpperCase() })}
          className="w-6 h-5 rounded border border-[#393b40] bg-transparent cursor-pointer"
        />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-[#8c919b]">Text</span>
        <input
          type="color"
          aria-label="Text color"
          value={style.textColor}
          onChange={(e) => onChange({ ...style, textColor: e.target.value.toUpperCase() })}
          className="w-6 h-5 rounded border border-[#393b40] bg-transparent cursor-pointer"
        />
      </div>

      <button
        type="button"
        onClick={() => onChange({ ...style, bold: !style.bold })}
        className={`px-1.5 py-0.5 rounded text-[11px] font-bold border cursor-pointer ${
          style.bold
            ? "bg-[#3574f0] border-[#3574f0] text-white"
            : "bg-[#1e1f22] border-[#393b40] text-[#9da0a8] hover:text-[#dfe1e5]"
        }`}
        title="Bold"
      >
        B
      </button>
      <button
        type="button"
        onClick={() => onChange({ ...style, italic: !style.italic })}
        className={`px-1.5 py-0.5 rounded text-[11px] italic border cursor-pointer ${
          style.italic
            ? "bg-[#3574f0] border-[#3574f0] text-white"
            : "bg-[#1e1f22] border-[#393b40] text-[#9da0a8] hover:text-[#dfe1e5]"
        }`}
        title="Italic"
      >
        I
      </button>

      <div className="flex items-center gap-1 ml-1">
        {COLOR_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() =>
              onChange({ ...style, bgColor: preset.bg, textColor: preset.text })
            }
            title={preset.name}
            className="w-4 h-4 rounded-sm border border-black/30 cursor-pointer hover:scale-110 transition-transform"
            style={{ backgroundColor: preset.bg }}
          />
        ))}
      </div>

      <span
        className="ml-auto px-2 py-0.5 rounded text-[11px] border border-black/20"
        style={{
          backgroundColor: style.bgColor,
          color: style.textColor,
          fontWeight: style.bold ? 700 : 400,
          fontStyle: style.italic ? "italic" : "normal",
        }}
      >
        Sample
      </span>
    </div>
  );
}

export const ExcelExportModal: React.FC<ExcelExportModalProps> = ({
  isOpen,
  onClose,
  defaultName,
  columns,
  rows,
}) => {
  const baseName = useMemo(
    () => (defaultName || "export").replace(/\.(xlsx|html|csv|json|sql)$/i, ""),
    [defaultName]
  );

  const [fileName, setFileName] = useState(baseName);
  const [sheetName, setSheetName] = useState(sanitizeSheetName(baseName));
  const [includeHeaderStyle, setIncludeHeaderStyle] = useState(true);
  const [freezeHeader, setFreezeHeader] = useState(true);
  const [autoFilter, setAutoFilter] = useState(true);
  const [autoFitColumns, setAutoFitColumns] = useState(true);
  const [zebraStriping, setZebraStriping] = useState(true);

  const [blocks, setBlocks] = useState<HighlightBlock[]>([]);
  const [showJsonEditor, setShowJsonEditor] = useState(false);
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [detectNotice, setDetectNotice] = useState<Record<string, string>>({});
  const [customHeaders, setCustomHeaders] = useState<Record<number, string>>({});
  const [editingColIdx, setEditingColIdx] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const skipBlurCommitRef = useRef(false);

  const firstCol = columns[0]?.name ?? "";
  const colIndexMap = useMemo(() => buildColumnIndexMap(columns), [columns]);
  const renamedCount = useMemo(
    () => Object.keys(customHeaders).length,
    [customHeaders]
  );

  useEffect(() => {
    if (!isOpen) return;
    setFileName(baseName);
    setSheetName(sanitizeSheetName(baseName));
    setExportError(null);
    setJsonError(null);
    setCustomHeaders({});
    setEditingColIdx(null);
    setEditingValue("");
  }, [isOpen, baseName]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingColIdx !== null) {
          setEditingColIdx(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose, editingColIdx]);

  const previewRows = useMemo(() => rows.slice(0, 8), [rows]);

  const highlightedCellCount = useMemo(() => {
    if (blocks.length === 0) return 0;
    let count = 0;
    for (const row of rows) {
      for (let c = 0; c < columns.length; c++) {
        if (resolveCellHighlight(row, c, columns, blocks, colIndexMap)) {
          count++;
        }
      }
    }
    return count;
  }, [rows, columns, blocks, colIndexMap]);

  if (!isOpen) return null;

  const addConditionBlock = () => {
    const preset = COLOR_PRESETS[blocks.length % COLOR_PRESETS.length];
    const next: ConditionBlock = {
      id: createBlockId(),
      type: "condition",
      enabled: true,
      column: firstCol,
      operator: ">",
      value: "",
      scope: "row",
      style: { bgColor: preset.bg, textColor: preset.text, bold: false, italic: false },
    };
    setBlocks((prev) => [...prev, next]);
  };

  const addNullCheckBlock = () => {
    const preset = COLOR_PRESETS[(blocks.length + 1) % COLOR_PRESETS.length];
    const next: NullCheckBlock = {
      id: createBlockId(),
      type: "null_check",
      enabled: true,
      column: firstCol || "*",
      mode: "is_not_null",
      scope: "cell",
      style: { bgColor: preset.bg, textColor: preset.text, bold: false, italic: false },
    };
    setBlocks((prev) => [...prev, next]);
  };

  const addEnumMapBlock = () => {
    const next: EnumMapBlock = {
      id: createBlockId(),
      type: "enum_map",
      enabled: true,
      column: firstCol,
      caseSensitive: false,
      scope: "cell",
      mappings: [
        {
          id: createBlockId(),
          value: "",
          bgColor: COLOR_PRESETS[1].bg,
          textColor: COLOR_PRESETS[1].text,
          bold: true,
        },
      ],
    };
    setBlocks((prev) => [...prev, next]);
  };

  const updateBlock = (id: string, updater: (b: HighlightBlock) => HighlightBlock) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? updater(b) : b)));
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const duplicateBlock = (id: string) => {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      if (idx === -1) return prev;
      const original = prev[idx];
      const copy: HighlightBlock =
        original.type === "enum_map"
          ? {
              ...original,
              id: createBlockId(),
              mappings: original.mappings.map((m) => ({ ...m, id: createBlockId() })),
            }
          : {
              ...original,
              id: createBlockId(),
              style: { ...original.style },
            };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const moveBlock = (id: string, delta: -1 | 1) => {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      const target = idx + delta;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const detectEnumValues = (blockId: string, colName: string) => {
    const colIdx = columns.findIndex((c) => c.name === colName);
    if (colIdx === -1) return;

    const currentBlock = blocks.find((b) => b.id === blockId);
    const caseSensitive =
      currentBlock?.type === "enum_map" ? Boolean(currentBlock.caseSensitive) : false;

    const seen = new Set<string>();
    const values: string[] = [];
    let truncated = false;
    for (const row of rows) {
      const raw = row[colIdx];
      if (raw === null || raw === undefined) continue;
      const str = String(raw);
      if (str === "") continue;
      const key = caseSensitive ? str : str.toLowerCase();
      if (!seen.has(key)) {
        if (values.length >= 25) {
          truncated = true;
          break;
        }
        seen.add(key);
        values.push(str);
      }
    }

    if (values.length === 0) {
      setDetectNotice((prev) => ({
        ...prev,
        [blockId]: `No non-empty values found in "${colName}".`,
      }));
      return;
    }

    const mappings: EnumColorMapping[] = values.map((val, i) => {
      const preset = COLOR_PRESETS[i % COLOR_PRESETS.length];
      return {
        id: createBlockId(),
        value: val,
        bgColor: preset.bg,
        textColor: preset.text,
        bold: true,
      };
    });

    setDetectNotice((prev) => ({
      ...prev,
      [blockId]: truncated
        ? `Loaded first 25 distinct values from "${colName}".`
        : `Loaded ${values.length} distinct value${values.length === 1 ? "" : "s"}.`,
    }));

    updateBlock(blockId, (b) =>
      b.type === "enum_map" ? { ...b, mappings } : b
    );
  };

  const openJsonConfig = () => {
    setJsonDraft(JSON.stringify(blocks, null, 2));
    setJsonError(null);
    setShowJsonEditor((v) => !v);
  };

  const applyJsonConfig = () => {
    try {
      const normalized = parseHighlightBlocksJson(jsonDraft, firstCol);
      setBlocks(normalized);
      setJsonError(null);
      setShowJsonEditor(false);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };

  const applyHeaderEdit = (
    prev: Record<number, string>,
    colIdx: number,
    rawVal: string
  ): Record<number, string> => {
    const col = columns[colIdx];
    if (!col) return prev;
    const trimmed = rawVal.trim();
    const next = { ...prev };
    if (!trimmed || trimmed === col.name) {
      delete next[colIdx];
    } else {
      next[colIdx] = trimmed;
    }
    return next;
  };

  const startEditingHeader = (colIdx: number) => {
    const col = columns[colIdx];
    if (!col) return;
    skipBlurCommitRef.current = false;
    setEditingColIdx(colIdx);
    setEditingValue(resolveColumnHeader(col, colIdx, customHeaders));
  };

  const commitEditingHeader = (colIdx: number, rawVal: string) => {
    setCustomHeaders((prev) => applyHeaderEdit(prev, colIdx, rawVal));
    setEditingColIdx(null);
  };

  const cancelEditingHeader = () => {
    skipBlurCommitRef.current = true;
    setEditingColIdx(null);
  };

  const resetAllCustomHeaders = () => {
    skipBlurCommitRef.current = true;
    setCustomHeaders({});
    setEditingColIdx(null);
  };

  const getEffectiveColumnHeaders = (): Record<number, string> | undefined => {
    const effective =
      editingColIdx !== null
        ? applyHeaderEdit(customHeaders, editingColIdx, editingValue)
        : customHeaders;
    return Object.keys(effective).length > 0 ? effective : undefined;
  };

  const handleExportExcel = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await exportToExcelFile({
        columns,
        rows,
        options: {
          fileName: fileName || baseName,
          sheetName: sheetName || baseName,
          includeHeaderStyle,
          freezeHeader,
          autoFilter,
          autoFitColumns,
          zebraStriping,
          blocks,
          columnHeaders: getEffectiveColumnHeaders(),
        },
      });
      onClose();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleExportHtml = () => {
    setExportError(null);
    try {
      exportToHtmlFile({
        fileName: fileName || baseName,
        title: sheetName || baseName,
        columns,
        rows,
        blocks,
        columnHeaders: getEffectiveColumnHeaders(),
      });
      onClose();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/65 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="w-[860px] max-w-[96vw] max-h-[90vh] bg-[#2b2d30] border border-[#393b40] rounded-lg shadow-2xl flex flex-col text-xs text-[#dfe1e5]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#393b40] shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span className="text-sm font-semibold">
              Export to Excel (.xlsx) &amp; Styled HTML
            </span>
            <span className="px-2 py-0.5 rounded bg-[#1e1f22] border border-[#393b40] text-[11px] text-[#9da0a8]">
              {rows.length} row{rows.length === 1 ? "" : "s"} &middot; {columns.length} col
              {columns.length === 1 ? "" : "s"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1 rounded text-[#8c919b] hover:text-[#dfe1e5] hover:bg-[#393b40] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* File & Sheet Settings */}
          <div className="p-3 rounded-md bg-[#1e1f22] border border-[#393b40] space-y-2.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#8c919b] mb-1">
                  File Name
                </label>
                <input
                  type="text"
                  aria-label="File Name"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="export"
                  className="w-full px-2.5 py-1.5 rounded bg-[#2b2d30] border border-[#393b40] text-xs outline-none focus:border-[#3574f0]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#8c919b] mb-1">
                  Excel Sheet Name
                </label>
                <input
                  type="text"
                  aria-label="Excel Sheet Name"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  placeholder="Sheet1"
                  maxLength={31}
                  className="w-full px-2.5 py-1.5 rounded bg-[#2b2d30] border border-[#393b40] text-xs outline-none focus:border-[#3574f0]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-[#bcbec4]">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHeaderStyle}
                  onChange={(e) => setIncludeHeaderStyle(e.target.checked)}
                />
                Styled header
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={freezeHeader}
                  onChange={(e) => setFreezeHeader(e.target.checked)}
                />
                Freeze header row
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFilter}
                  onChange={(e) => setAutoFilter(e.target.checked)}
                />
                Auto-filter
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFitColumns}
                  onChange={(e) => setAutoFitColumns(e.target.checked)}
                />
                Auto-fit widths
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={zebraStriping}
                  onChange={(e) => setZebraStriping(e.target.checked)}
                />
                Zebra striping
              </label>
            </div>
          </div>

          {/* Highlight Blocks Toolbar */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#dfe1e5]">
                  Highlight Rules (Block Config)
                </span>
                {blocks.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#3574f0]/20 text-[#6cb6ff] text-[10px]">
                    {blocks.filter((b) => b.enabled).length} active &middot;{" "}
                    {highlightedCellCount} cell{highlightedCellCount === 1 ? "" : "s"} matched
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={addConditionBlock}
                  disabled={columns.length === 0}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:border-[#3574f0] text-[#dfe1e5] disabled:opacity-40 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3 text-amber-400" />
                  <span>+ Condition</span>
                </button>
                <button
                  type="button"
                  onClick={addNullCheckBlock}
                  disabled={columns.length === 0}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:border-[#3574f0] text-[#dfe1e5] disabled:opacity-40 cursor-pointer"
                >
                  <Ban className="w-3 h-3 text-sky-400" />
                  <span>+ Null Check</span>
                </button>
                <button
                  type="button"
                  onClick={addEnumMapBlock}
                  disabled={columns.length === 0}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:border-[#3574f0] text-[#dfe1e5] disabled:opacity-40 cursor-pointer"
                >
                  <Tags className="w-3 h-3 text-emerald-400" />
                  <span>+ Enum / Constant</span>
                </button>
                <button
                  type="button"
                  onClick={openJsonConfig}
                  disabled={columns.length === 0}
                  className={`flex items-center gap-1 px-2 py-1 rounded border disabled:opacity-40 cursor-pointer ${
                    showJsonEditor
                      ? "bg-[#3574f0] border-[#3574f0] text-white"
                      : "bg-[#1e1f22] border-[#393b40] hover:border-[#3574f0] text-[#9da0a8]"
                  }`}
                  title="Edit block configuration as JSON"
                >
                  <Code2 className="w-3 h-3" />
                  <span>JSON</span>
                </button>
              </div>
            </div>

            {/* Optional JSON Config Editor */}
            {showJsonEditor && (
              <div className="p-3 rounded-md bg-[#1e1f22] border border-[#3574f0]/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#6cb6ff]">
                    Block Config JSON (copy / paste reusable rule presets)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowJsonEditor(false)}
                      className="px-2 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      onClick={applyJsonConfig}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#3574f0] hover:bg-[#2b62d1] text-white cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Apply JSON
                    </button>
                  </div>
                </div>
                <textarea
                  value={jsonDraft}
                  onChange={(e) => setJsonDraft(e.target.value)}
                  rows={6}
                  className="w-full p-2 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-[11px] outline-none focus:border-[#3574f0]"
                />
                {jsonError && (
                  <div className="text-[11px] text-red-400">{jsonError}</div>
                )}
              </div>
            )}

            {/* Empty State */}
            {blocks.length === 0 ? (
              <div className="p-5 rounded-md border border-dashed border-[#393b40] bg-[#1e1f22]/50 text-center text-[#8c919b] space-y-1">
                <div className="text-xs text-[#bcbec4]">
                  No highlight blocks configured yet.
                </div>
                <div className="text-[11px]">
                  Add a <span className="text-amber-300">Condition</span> (e.g.{" "}
                  <code className="text-[#dfe1e5]">age &gt; 7</code>),{" "}
                  <span className="text-sky-300">Null Check</span> (e.g.{" "}
                  <code className="text-[#dfe1e5]">IS NOT NULL</code>), or{" "}
                  <span className="text-emerald-300">Enum / Constant</span> color map
                  above.
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {blocks.map((block, index) => (
                  <div
                    key={block.id}
                    className={`p-3 rounded-md border transition-opacity space-y-2.5 ${
                      block.enabled
                        ? "bg-[#1e1f22] border-[#393b40]"
                        : "bg-[#1e1f22]/40 border-[#393b40]/50 opacity-60"
                    }`}
                  >
                    {/* Block Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={block.enabled}
                          onChange={(e) =>
                            updateBlock(block.id, (b) => ({
                              ...b,
                              enabled: e.target.checked,
                            }))
                          }
                          aria-label={`Enable rule ${index + 1}`}
                          className="cursor-pointer"
                        />
                        <span className="text-[10px] font-mono text-[#8c919b]">
                          #{index + 1}
                        </span>
                        {block.type === "condition" && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold uppercase tracking-wide">
                            Condition
                          </span>
                        )}
                        {block.type === "null_check" && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-semibold uppercase tracking-wide">
                            Null Check
                          </span>
                        )}
                        {block.type === "enum_map" && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold uppercase tracking-wide">
                            Enum / Constant
                          </span>
                        )}

                        <div className="flex items-center gap-1 ml-2">
                          <span className="text-[11px] text-[#8c919b]">Highlight:</span>
                          <select
                            aria-label={`Scope for rule ${index + 1}`}
                            value={block.scope}
                            onChange={(e) =>
                              updateBlock(block.id, (b) => ({
                                ...b,
                                scope: e.target.value as HighlightTargetScope,
                              }))
                            }
                            className="px-1.5 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] text-[11px] outline-none focus:border-[#3574f0]"
                          >
                            <option value="cell">Cell only</option>
                            <option value="row">Entire row</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveBlock(block.id, -1)}
                          disabled={index === 0}
                          title="Move up"
                          className="p-1 rounded hover:bg-[#393b40] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveBlock(block.id, 1)}
                          disabled={index === blocks.length - 1}
                          title="Move down"
                          className="p-1 rounded hover:bg-[#393b40] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateBlock(block.id)}
                          title="Duplicate block"
                          className="p-1 rounded hover:bg-[#393b40] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeBlock(block.id)}
                          title="Remove block"
                          className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Condition Block Body */}
                    {block.type === "condition" && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Column for rule ${index + 1}`}
                            value={block.column}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "condition"
                                  ? { ...b, column: e.target.value }
                                  : b
                              )
                            }
                            className="px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                          >
                            {columns.map((c, cIdx) => (
                              <option key={`${c.name}-${cIdx}`} value={c.name}>
                                {customHeaders[cIdx]
                                  ? `${c.name} (${customHeaders[cIdx]})`
                                  : c.name}
                              </option>
                            ))}
                          </select>

                          <select
                            aria-label={`Operator for rule ${index + 1}`}
                            value={block.operator}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "condition"
                                  ? {
                                      ...b,
                                      operator: e.target.value as ConditionOperator,
                                    }
                                  : b
                              )
                            }
                            className="px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] text-xs outline-none focus:border-[#3574f0]"
                          >
                            {OPERATORS.map((op) => (
                              <option key={op.value} value={op.value}>
                                {op.label}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            aria-label={`Value for rule ${index + 1}`}
                            value={block.value}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "condition"
                                  ? { ...b, value: e.target.value }
                                  : b
                              )
                            }
                            placeholder={
                              block.operator === "between" ? "Min value" : "Value (e.g. 7)"
                            }
                            className="w-36 px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                          />

                          {block.operator === "between" && (
                            <>
                              <span className="text-[#8c919b]">and</span>
                              <input
                                type="text"
                                aria-label={`Second value for rule ${index + 1}`}
                                value={block.value2 ?? ""}
                                onChange={(e) =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "condition"
                                      ? { ...b, value2: e.target.value }
                                      : b
                                  )
                                }
                                placeholder="Max value"
                                className="w-32 px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                              />
                            </>
                          )}

                          <label className="flex items-center gap-1 text-[11px] text-[#8c919b] cursor-pointer ml-auto">
                            <input
                              type="checkbox"
                              checked={Boolean(block.caseSensitive)}
                              onChange={(e) =>
                                updateBlock(block.id, (b) =>
                                  b.type === "condition"
                                    ? { ...b, caseSensitive: e.target.checked }
                                    : b
                                )
                              }
                            />
                            Case-sensitive
                          </label>
                        </div>

                        <StylePickerRow
                          style={block.style}
                          onChange={(style) =>
                            updateBlock(block.id, (b) =>
                              b.type === "condition" ? { ...b, style } : b
                            )
                          }
                        />
                      </div>
                    )}

                    {/* Null Check Block Body */}
                    {block.type === "null_check" && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Column for rule ${index + 1}`}
                            value={block.column}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "null_check"
                                  ? { ...b, column: e.target.value }
                                  : b
                              )
                            }
                            className="px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                          >
                            <option value="*">Any column (*)</option>
                            {columns.map((c, cIdx) => (
                              <option key={`${c.name}-${cIdx}`} value={c.name}>
                                {customHeaders[cIdx]
                                  ? `${c.name} (${customHeaders[cIdx]})`
                                  : c.name}
                              </option>
                            ))}
                          </select>

                          <select
                            aria-label={`Null mode for rule ${index + 1}`}
                            value={block.mode}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "null_check"
                                  ? { ...b, mode: e.target.value as NullCheckMode }
                                  : b
                              )
                            }
                            className="px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] text-xs outline-none focus:border-[#3574f0]"
                          >
                            <option value="is_not_null">IS NOT NULL (has value)</option>
                            <option value="is_null">IS NULL (empty)</option>
                          </select>
                        </div>

                        <StylePickerRow
                          style={block.style}
                          onChange={(style) =>
                            updateBlock(block.id, (b) =>
                              b.type === "null_check" ? { ...b, style } : b
                            )
                          }
                        />
                      </div>
                    )}

                    {/* Enum / Constant Block Body */}
                    {block.type === "enum_map" && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Column for rule ${index + 1}`}
                            value={block.column}
                            onChange={(e) =>
                              updateBlock(block.id, (b) =>
                                b.type === "enum_map"
                                  ? { ...b, column: e.target.value }
                                  : b
                              )
                            }
                            className="px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                          >
                            {columns.map((c, cIdx) => (
                              <option key={`${c.name}-${cIdx}`} value={c.name}>
                                {customHeaders[cIdx]
                                  ? `${c.name} (${customHeaders[cIdx]})`
                                  : c.name}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => detectEnumValues(block.id, block.column)}
                            className="flex items-center gap-1 px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] hover:border-emerald-400 text-emerald-300 cursor-pointer"
                            title="Populate distinct values found in this column"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Detect values</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              updateBlock(block.id, (b) => {
                                if (b.type !== "enum_map") return b;
                                const preset =
                                  COLOR_PRESETS[b.mappings.length % COLOR_PRESETS.length];
                                return {
                                  ...b,
                                  mappings: [
                                    ...b.mappings,
                                    {
                                      id: createBlockId(),
                                      value: "",
                                      bgColor: preset.bg,
                                      textColor: preset.text,
                                      bold: true,
                                    },
                                  ],
                                };
                              })
                            }
                            className="flex items-center gap-1 px-2 py-1 rounded bg-[#2b2d30] border border-[#393b40] hover:border-[#3574f0] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add value</span>
                          </button>

                          <label className="flex items-center gap-1 text-[11px] text-[#8c919b] cursor-pointer ml-auto">
                            <input
                              type="checkbox"
                              checked={Boolean(block.caseSensitive)}
                              onChange={(e) =>
                                updateBlock(block.id, (b) =>
                                  b.type === "enum_map"
                                    ? { ...b, caseSensitive: e.target.checked }
                                    : b
                                )
                              }
                            />
                            Case-sensitive
                          </label>
                        </div>

                        {detectNotice[block.id] && (
                          <div className="text-[11px] text-[#9da0a8] pl-1">
                            {detectNotice[block.id]}
                          </div>
                        )}

                        <div className="space-y-1.5 pl-1">
                          {block.mappings.map((mapping, mIdx) => (
                            <div
                              key={mapping.id}
                              className="flex flex-wrap items-center gap-2 bg-[#2b2d30]/70 px-2 py-1.5 rounded border border-[#393b40]/60"
                            >
                              <input
                                type="text"
                                aria-label={`Enum value ${mIdx + 1} for rule ${index + 1}`}
                                value={mapping.value}
                                onChange={(e) =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "enum_map"
                                      ? {
                                          ...b,
                                          mappings: b.mappings.map((m) =>
                                            m.id === mapping.id
                                              ? { ...m, value: e.target.value }
                                              : m
                                          ),
                                        }
                                      : b
                                  )
                                }
                                placeholder="Constant / enum value (e.g. ACTIVE)"
                                className="flex-1 min-w-[140px] px-2 py-0.5 rounded bg-[#1e1f22] border border-[#393b40] font-mono text-xs outline-none focus:border-[#3574f0]"
                              />
                              <input
                                type="color"
                                aria-label={`Enum fill color ${mIdx + 1}`}
                                value={mapping.bgColor}
                                onChange={(e) =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "enum_map"
                                      ? {
                                          ...b,
                                          mappings: b.mappings.map((m) =>
                                            m.id === mapping.id
                                              ? { ...m, bgColor: e.target.value.toUpperCase() }
                                              : m
                                          ),
                                        }
                                      : b
                                  )
                                }
                                title="Fill color"
                                className="w-6 h-5 rounded border border-[#393b40] bg-transparent cursor-pointer"
                              />
                              <input
                                type="color"
                                aria-label={`Enum text color ${mIdx + 1}`}
                                value={mapping.textColor}
                                onChange={(e) =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "enum_map"
                                      ? {
                                          ...b,
                                          mappings: b.mappings.map((m) =>
                                            m.id === mapping.id
                                              ? { ...m, textColor: e.target.value.toUpperCase() }
                                              : m
                                          ),
                                        }
                                      : b
                                  )
                                }
                                title="Text color"
                                className="w-6 h-5 rounded border border-[#393b40] bg-transparent cursor-pointer"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "enum_map"
                                      ? {
                                          ...b,
                                          mappings: b.mappings.map((m) =>
                                            m.id === mapping.id
                                              ? { ...m, bold: !m.bold }
                                              : m
                                          ),
                                        }
                                      : b
                                  )
                                }
                                className={`px-1.5 py-0.5 rounded text-[11px] font-bold border cursor-pointer ${
                                  mapping.bold
                                    ? "bg-[#3574f0] border-[#3574f0] text-white"
                                    : "bg-[#1e1f22] border-[#393b40] text-[#9da0a8]"
                                }`}
                                title="Bold"
                              >
                                B
                              </button>
                              <span
                                className="px-2 py-0.5 rounded text-[11px] min-w-[56px] text-center border border-black/20"
                                style={{
                                  backgroundColor: mapping.bgColor,
                                  color: mapping.textColor,
                                  fontWeight: mapping.bold ? 700 : 400,
                                }}
                              >
                                {mapping.value || "Preview"}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateBlock(block.id, (b) =>
                                    b.type === "enum_map"
                                      ? {
                                          ...b,
                                          mappings: b.mappings.filter(
                                            (m) => m.id !== mapping.id
                                          ),
                                        }
                                      : b
                                  )
                                }
                                title="Remove value"
                                className="p-0.5 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Preview */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-[#bcbec4] hover:text-[#dfe1e5] cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-[#6cb6ff]" />
                <span>
                  Live Preview ({previewRows.length} of {rows.length} rows)
                </span>
              </button>

              {showPreview && columns.length > 0 && (
                <div className="flex items-center gap-2 text-[11px] text-[#8c919b]">
                  <span className="flex items-center gap-1">
                    <Pencil className="w-3 h-3 text-[#6cb6ff]" />
                    Click any column header to rename
                  </span>
                  {renamedCount > 0 && (
                    <>
                      <span className="px-1.5 py-0.5 rounded bg-[#3574f0]/20 text-[#6cb6ff] text-[10px]">
                        {renamedCount} renamed
                      </span>
                      <button
                        type="button"
                        onClick={resetAllCustomHeaders}
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1e1f22] border border-[#393b40] hover:border-[#3574f0] text-[#bcbec4] hover:text-[#dfe1e5] cursor-pointer"
                        title="Restore all original column names"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset names</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {showPreview && columns.length > 0 && (
              <div className="overflow-x-auto rounded-md border border-[#393b40] bg-white text-slate-900">
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr
                      className={
                        includeHeaderStyle
                          ? "bg-slate-800 text-slate-50"
                          : "bg-slate-100 text-slate-800"
                      }
                    >
                      {columns.map((col, cIdx) => {
                        const displayName = resolveColumnHeader(
                          col,
                          cIdx,
                          customHeaders
                        );
                        const isRenamed = Boolean(customHeaders[cIdx]);
                        const isEditing = editingColIdx === cIdx;

                        return (
                          <th
                            key={`${col.name}-${cIdx}`}
                            className="text-left px-2 py-1 border-b border-slate-300 font-semibold whitespace-nowrap"
                          >
                            {isEditing ? (
                              <input
                                type="text"
                                autoFocus
                                aria-label={`Edit column header ${col.name}`}
                                value={editingValue}
                                placeholder={col.name}
                                onFocus={(e) => {
                                  skipBlurCommitRef.current = false;
                                  e.currentTarget.select();
                                }}
                                onChange={(e) => setEditingValue(e.target.value)}
                                onBlur={() => {
                                  if (skipBlurCommitRef.current) {
                                    skipBlurCommitRef.current = false;
                                    return;
                                  }
                                  commitEditingHeader(cIdx, editingValue);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    skipBlurCommitRef.current = true;
                                    commitEditingHeader(cIdx, editingValue);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    cancelEditingHeader();
                                  } else if (e.key === "Tab" && columns.length > 1) {
                                    e.preventDefault();
                                    skipBlurCommitRef.current = true;
                                    const nextHeaders = applyHeaderEdit(
                                      customHeaders,
                                      cIdx,
                                      editingValue
                                    );
                                    setCustomHeaders(nextHeaders);
                                    const nextIdx =
                                      (cIdx + (e.shiftKey ? -1 : 1) + columns.length) %
                                      columns.length;
                                    setEditingColIdx(nextIdx);
                                    setEditingValue(
                                      resolveColumnHeader(
                                        columns[nextIdx],
                                        nextIdx,
                                        nextHeaders
                                      )
                                    );
                                  }
                                }}
                                className={`w-full min-w-[80px] px-1.5 py-0.5 rounded text-[11px] font-semibold outline-none ring-1 ring-[#3574f0] ${
                                  includeHeaderStyle
                                    ? "bg-slate-700 text-white placeholder:text-slate-400"
                                    : "bg-white text-slate-900 placeholder:text-slate-400"
                                }`}
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditingHeader(cIdx)}
                                aria-label={`Rename column ${col.name}`}
                                title={
                                  isRenamed
                                    ? `Original: ${col.name} — Click to rename`
                                    : "Click to rename column"
                                }
                                className={`group w-full flex items-center justify-between gap-1.5 px-0.5 py-0.5 rounded text-left cursor-pointer transition-colors ${
                                  includeHeaderStyle
                                    ? "hover:bg-slate-700/80"
                                    : "hover:bg-slate-200/80"
                                }`}
                              >
                                <span
                                  className={
                                    isRenamed
                                      ? includeHeaderStyle
                                        ? "text-sky-300"
                                        : "text-blue-700"
                                      : undefined
                                  }
                                >
                                  {displayName}
                                </span>
                                <Pencil className="w-2.5 h-2.5 shrink-0 opacity-35 group-hover:opacity-100 transition-opacity" />
                              </button>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={columns.length}
                          className="px-3 py-4 text-center text-slate-400 italic"
                        >
                          No rows to preview
                        </td>
                      </tr>
                    ) : (
                      previewRows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            zebraStriping && rIdx % 2 === 1 ? "bg-slate-50" : "bg-white"
                          }
                        >
                          {columns.map((col, cIdx) => {
                            const val = row[cIdx];
                            const hl = resolveCellHighlight(
                              row,
                              cIdx,
                              columns,
                              blocks,
                              colIndexMap
                            );
                            return (
                              <td
                                key={`${col.name}-${cIdx}`}
                                className="px-2.5 py-1 border-b border-r border-slate-200 whitespace-nowrap max-w-[180px] truncate"
                                style={
                                  hl
                                    ? {
                                        backgroundColor: hl.bgColor,
                                        color: hl.textColor,
                                        fontWeight: hl.bold ? 700 : 400,
                                        fontStyle: hl.italic ? "italic" : "normal",
                                      }
                                    : undefined
                                }
                              >
                                {val === null || val === undefined ? (
                                  <span className="italic opacity-60">NULL</span>
                                ) : (
                                  String(val)
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#393b40] shrink-0">
          <div className="text-[11px] text-[#8c919b] truncate">
            {exportError ? (
              <span className="text-red-400">{exportError}</span>
            ) : (
              "Rules evaluate top-to-bottom; later matching rules override earlier ones."
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleExportHtml}
              disabled={columns.length === 0 || exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1e1f22] border border-[#393b40] hover:border-[#3574f0] text-[#dfe1e5] disabled:opacity-40 cursor-pointer"
              title="Export as styled HTML file with current highlight rules"
            >
              <FileCode className="w-3.5 h-3.5 text-sky-400" />
              <span>Export HTML</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={columns.length === 0 || exporting}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#3574f0] hover:bg-[#2b62d1] text-white font-medium disabled:opacity-40 cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              <span>Export Excel (.xlsx)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
