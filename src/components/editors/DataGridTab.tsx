import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Code,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  BarChart3,
  Filter,
  Grid,
  KeyRound,
  Link2,
  Loader2,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  TableProperties,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type {
  CellEdit,
  DistinctValueCount,
  QueryColumn,
  QueryResult,
  TableMetadata,
} from "../../types";
import { ExcelExportModal } from "../modals/ExcelExportModal";
import { ChartPivotModal } from "../modals/ChartPivotModal";
import { buildHtmlExport } from "../../utils/exportData";

type CellVal = string | number | boolean | null;
type ViewMode = "grid" | "text" | "record";

const VIEWPORT_MENU_PADDING = 8;
const HEADER_MENU_FALLBACK_WIDTH = 224;
const HEADER_MENU_FALLBACK_HEIGHT = 320;
const CONTEXT_MENU_FALLBACK_WIDTH = 208;
const CONTEXT_MENU_FALLBACK_HEIGHT = 240;
const CONTEXT_SUBMENU_MAX_WIDTH = 192;

function computeFloatingMenuPosition(
  anchor: { x: number; y: number; anchorRight?: number; anchorTop?: number },
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = VIEWPORT_MENU_PADDING
): { left: number; top: number } {
  const maxLeft = Math.max(padding, viewportWidth - menuWidth - padding);
  let left = anchor.x;
  if (left + menuWidth > viewportWidth - padding) {
    left =
      anchor.anchorRight !== undefined
        ? anchor.anchorRight - menuWidth
        : maxLeft;
  }
  left = Math.max(padding, Math.min(left, maxLeft));

  const maxTop = Math.max(padding, viewportHeight - menuHeight - padding);
  let top = anchor.y;
  if (top + menuHeight > viewportHeight - padding) {
    top =
      anchor.anchorTop !== undefined
        ? anchor.anchorTop - menuHeight - 2
        : maxTop;
  }
  top = Math.max(padding, Math.min(top, maxTop));

  return { left, top };
}

interface EditableCellInputProps {
  initialValue: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

const EditableCellInput: React.FC<EditableCellInputProps> = ({
  initialValue,
  onCommit,
  onCancel,
}) => {
  const [draft, setDraft] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, []);

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (!finishedRef.current) {
          finishedRef.current = true;
          onCommit(draft);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!finishedRef.current) {
            finishedRef.current = true;
            onCommit(draft);
          }
        } else if (e.key === "Escape") {
          e.preventDefault();
          finishedRef.current = true;
          onCancel();
        }
      }}
      className="w-full h-full px-1.5 py-0.5 bg-[#1e1f22] text-[#dfe1e5] border border-[#3574f0] outline-none font-mono text-xs"
    />
  );
};

interface DataGridTabProps {
  connectionId: string;
  tableName: string;
  metadata: TableMetadata | null;
}

function getTypeBadge(dataType: string): { label: string; color: string } {
  const dt = dataType.toUpperCase();
  if (
    dt.includes("INT") ||
    dt.includes("NUM") ||
    dt.includes("DEC") ||
    dt.includes("FLOAT") ||
    dt.includes("DOUBLE") ||
    dt.includes("REAL") ||
    dt.includes("SERIAL")
  ) {
    return { label: "123", color: "text-sky-400" };
  }
  if (dt.includes("BOOL") || dt.includes("BIT") || dt.includes("BLOB") || dt.includes("BYTEA")) {
    return { label: "01", color: "text-purple-400" };
  }
  return { label: "A-Z", color: "text-emerald-400" };
}

function sqlLiteral(val: CellVal): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return String(val);
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  return `'${String(val).replace(/'/g, "''")}'`;
}

function formatCellDisplay(val: CellVal): string {
  if (val === null || val === undefined) return "[NULL]";
  return String(val);
}

function formatFilterPreview(val: CellVal): string {
  if (val === null || val === undefined) return "NULL";
  const s = String(val);
  const truncated = s.length > 20 ? `${s.slice(0, 20)}...` : s;
  return typeof val === "number" || typeof val === "boolean" ? truncated : `'${truncated}'`;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatRowsAs(
  format: "csv" | "json" | "sql" | "markdown" | "html" | "xml" | "txt",
  tableName: string,
  columns: QueryColumn[],
  rows: CellVal[][]
): string {
  const colNames = columns.map((c) => c.name);
  if (format === "csv") {
    const esc = (v: CellVal) => {
      if (v === null || v === undefined) return "";
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [colNames.join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  }
  if (format === "json") {
    const objs = rows.map((r) => {
      const o: Record<string, CellVal> = {};
      colNames.forEach((c, i) => (o[c] = r[i] ?? null));
      return o;
    });
    return JSON.stringify(objs, null, 2);
  }
  if (format === "sql") {
    const colsSql = colNames.map((c) => `"${c}"`).join(", ");
    return rows
      .map(
        (r) =>
          `INSERT INTO "${tableName}" (${colsSql}) VALUES (${r
            .map((v) => sqlLiteral(v ?? null))
            .join(", ")});`
      )
      .join("\n");
  }
  if (format === "markdown") {
    const header = `| ${colNames.join(" | ")} |`;
    const sep = `| ${colNames.map(() => "---").join(" | ")} |`;
    const body = rows.map(
      (r) => `| ${r.map((v) => (v === null ? "NULL" : String(v).replace(/\|/g, "\\|"))).join(" | ")} |`
    );
    return [header, sep, ...body].join("\n");
  }
  if (format === "txt") {
    return [
      colNames.join("\t"),
      ...rows.map((r) => r.map((v) => (v === null ? "NULL" : String(v))).join("\t")),
    ].join("\n");
  }
  const escXml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  if (format === "xml") {
    const rowXml = rows
      .map(
        (r) =>
          `  <row>\n${colNames
            .map((c, i) => {
              const v = r[i];
              return `    <${c}>${v === null || v === undefined ? "" : escXml(String(v))}</${c}>`;
            })
            .join("\n")}\n  </row>`
      )
      .join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<${tableName}>\n${rowXml}\n</${tableName}>`;
  }
  // html
  return buildHtmlExport({ title: tableName, columns, rows });
}

const PREVIEW_SQL_KEYWORDS = new Set([
  "UPDATE",
  "SET",
  "WHERE",
  "AND",
  "IS",
  "NULL",
  "INSERT",
  "INTO",
  "VALUES",
  "DELETE",
  "FROM",
  "TRUE",
  "FALSE",
]);

function highlightPreviewSql(sql: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex =
    /(--[^\n]*|'(?:''|[^'])*'|"(?:""|[^"])*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[^\sA-Za-z0-9_'"]+|\s+)/g;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(sql)) !== null) {
    const token = match[0];
    if (token.startsWith("--")) {
      tokens.push(
        <span key={idx++} className="text-[#6a9955] italic">
          {token}
        </span>
      );
    } else if (token.startsWith("'")) {
      tokens.push(
        <span key={idx++} className="text-[#ce9178]">
          {token}
        </span>
      );
    } else if (token.startsWith('"')) {
      tokens.push(
        <span key={idx++} className="text-[#9cdcfe]">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      tokens.push(
        <span key={idx++} className="text-[#b5cea8]">
          {token}
        </span>
      );
    } else if (/^[A-Za-z_]/.test(token) && PREVIEW_SQL_KEYWORDS.has(token.toUpperCase())) {
      tokens.push(
        <span key={idx++} className="text-[#569cd6] font-semibold">
          {token}
        </span>
      );
    } else {
      tokens.push(<span key={idx++}>{token}</span>);
    }
  }
  return tokens;
}

export const DataGridTab: React.FC<DataGridTabProps> = ({
  connectionId,
  tableName,
  metadata,
}) => {
  const openSqlTab = useAppStore((s) => s.openSqlTab);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filter & Sort & Batch size
  const [showFilterPanel, setShowFilterPanel] = useState(true);
  const [showSql, setShowSql] = useState(false);
  const [whereInput, setWhereInput] = useState("");
  const [appliedWhere, setAppliedWhere] = useState("");
  const [showAutocomplete, setShowAutocomplete] = useState(false);
  const [autocompleteHoverIdx, setAutocompleteHoverIdx] = useState(0);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"ASC" | "DESC">("ASC");
  const [pageSize, setPageSize] = useState(50);

  // View & Selection
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selectedCell, setSelectedCell] = useState<{ rowIndex: number; colIndex: number } | null>(
    null
  );
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [selectionAnchorRow, setSelectionAnchorRow] = useState<number | null>(null);
  const [editingCell, setEditingCell] = useState<{ rowIndex: number; colIndex: number } | null>(
    null
  );

  // Pending edits
  const [editedCells, setEditedCells] = useState<Record<string, CellVal>>({});
  const [insertedRows, setInsertedRows] = useState<Record<string, CellVal>[]>([]);
  const [deletedRowIndices, setDeletedRowIndices] = useState<Set<number>>(new Set());

  // Right Value Panel
  const [valuePanelOpen, setValuePanelOpen] = useState(false);
  const [valueFormat, setValueFormat] = useState<"text" | "json">("text");

  // Menus & Modals
  const [headerMenu, setHeaderMenu] = useState<{
    colName: string;
    x: number;
    y: number;
    anchorRight?: number;
    anchorTop?: number;
  } | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const [headerMenuPos, setHeaderMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    rowIndex: number;
    colIndex: number;
    x: number;
    y: number;
  } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{
    left: number;
    top: number;
    submenuLeft: boolean;
    submenuUp: boolean;
  } | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<
    "advancedCopy" | "filter" | "edit" | "layout" | null
  >(null);
  const [clipboardFilterText, setClipboardFilterText] = useState<string | null>(null);
  const [filterModalCol, setFilterModalCol] = useState<string | null>(null);
  const [distinctValues, setDistinctValues] = useState<DistinctValueCount[]>([]);
  const [distinctLoading, setDistinctLoading] = useState(false);
  const [distinctSearch, setDistinctSearch] = useState("");
  const [selectedDistinct, setSelectedDistinct] = useState<Set<string>>(new Set());
  const [filterReadFromServer, setFilterReadFromServer] = useState(true);
  const [filterShowRowCount, setFilterShowRowCount] = useState(true);
  const [filterShowDistinctCount, setFilterShowDistinctCount] = useState(true);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [useFullyQualifiedNames, setUseFullyQualifiedNames] = useState(false);
  const [showConfirmBeforeSave, setShowConfirmBeforeSave] = useState(false);
  const [saving, setSaving] = useState(false);

  // Bottom dropdowns
  const [refreshMenuOpen, setRefreshMenuOpen] = useState(false);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number | null>(null);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);

  const whereInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  const loadedCountRef = useRef(0);
  const hasMoreRef = useRef(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    loadingMoreRef.current = false;
    setLoadingMore(false);
    try {
      const orderBy = sortCol ? `"${sortCol}" ${sortDir}` : undefined;
      const res = await api.queryTableData({
        connectionId,
        tableName,
        whereClause: appliedWhere.trim() || undefined,
        orderBy,
        limit: pageSize,
        offset: 0,
      });
      loadedCountRef.current = res.rows.length;
      hasMoreRef.current = Boolean(res.hasMore);
      setResult(res);
      setTotalCount(res.totalCount ?? null);
      setSelectedRows(new Set());
      setSelectionAnchorRow(null);
      setSelectedCell(null);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, tableName, appliedWhere, sortCol, sortDir, pageSize]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const orderBy = sortCol ? `"${sortCol}" ${sortDir}` : undefined;
      const offset = loadedCountRef.current;
      const res = await api.queryTableData({
        connectionId,
        tableName,
        whereClause: appliedWhere.trim() || undefined,
        orderBy,
        limit: pageSize,
        offset,
      });
      loadedCountRef.current = offset + res.rows.length;
      hasMoreRef.current = Boolean(res.hasMore);
      setResult((prev) => {
        if (!prev) return res;
        const mergedRows = [...prev.rows, ...res.rows];
        return {
          ...prev,
          rows: mergedRows,
          rowCount: mergedRows.length,
          hasMore: res.hasMore,
          durationMs: res.durationMs,
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [connectionId, tableName, appliedWhere, sortCol, sortDir, pageSize, loading]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 150) {
        loadMore();
      }
    },
    [loadMore]
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Auto-refresh timer
  useEffect(() => {
    if (!autoRefreshSec) return;
    const id = setInterval(() => {
      fetchData();
    }, autoRefreshSec * 1000);
    return () => clearInterval(id);
  }, [autoRefreshSec, fetchData]);

  // Keep floating header menu inside viewport
  useLayoutEffect(() => {
    if (!headerMenu) {
      setHeaderMenuPos(null);
      return;
    }
    const updatePosition = () => {
      const el = headerMenuRef.current;
      const width = el?.offsetWidth || HEADER_MENU_FALLBACK_WIDTH;
      const height = el?.offsetHeight || HEADER_MENU_FALLBACK_HEIGHT;
      setHeaderMenuPos(
        computeFloatingMenuPosition(
          headerMenu,
          width,
          height,
          window.innerWidth,
          window.innerHeight
        )
      );
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [headerMenu]);

  // Keep floating cell context menu and its submenus inside viewport
  useLayoutEffect(() => {
    if (!contextMenu) {
      setContextMenuPos(null);
      return;
    }
    const updatePosition = () => {
      const el = contextMenuRef.current;
      const width = el?.offsetWidth || CONTEXT_MENU_FALLBACK_WIDTH;
      const height = el?.offsetHeight || CONTEXT_MENU_FALLBACK_HEIGHT;
      const pos = computeFloatingMenuPosition(
        contextMenu,
        width,
        height,
        window.innerWidth,
        window.innerHeight
      );
      const submenuLeft =
        pos.left + width + CONTEXT_SUBMENU_MAX_WIDTH > window.innerWidth - VIEWPORT_MENU_PADDING;
      const submenuUp =
        pos.top + height + 120 > window.innerHeight - VIEWPORT_MENU_PADDING;
      setContextMenuPos({ ...pos, submenuLeft, submenuUp });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [contextMenu]);

  // Close menus on global click
  useEffect(() => {
    const closeAll = () => {
      setHeaderMenu(null);
      setContextMenu(null);
      setActiveSubmenu(null);
      setRefreshMenuOpen(false);
      setSaveMenuOpen(false);
      setExportMenuOpen(false);
    };
    window.addEventListener("click", closeAll);
    return () => window.removeEventListener("click", closeAll);
  }, []);

  // Read clipboard text when column header menu or cell context menu opens
  useEffect(() => {
    if (!headerMenu && !contextMenu) {
      setClipboardFilterText(null);
      return;
    }
    let cancelled = false;
    const readClipboard = async () => {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
          const text = await navigator.clipboard.readText();
          const normalized = text.replace(/\r?\n$/, "");
          if (!cancelled) {
            setClipboardFilterText(normalized.length > 0 ? normalized : null);
          }
        }
      } catch {
        if (!cancelled) setClipboardFilterText(null);
      }
    };
    readClipboard();
    return () => {
      cancelled = true;
    };
  }, [headerMenu, contextMenu]);

  // Merge columns with metadata PK/FK info
  const columns: QueryColumn[] = useMemo(() => {
    const raw = result?.columns ?? [];
    const metaMap = new Map(metadata?.columns.map((c) => [c.name, c]) ?? []);
    return raw.map((c) => {
      const m = metaMap.get(c.name);
      return {
        ...c,
        isPrimaryKey: c.isPrimaryKey ?? m?.isPrimaryKey ?? false,
        isForeignKey: c.isForeignKey ?? m?.isForeignKey ?? false,
      };
    });
  }, [result, metadata]);

  const pkColumns = useMemo(() => {
    const pks = columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
    if (pks.length > 0) return pks;
    return columns.length > 0 ? [columns[0].name] : [];
  }, [columns]);

  // Combined rows: existing rows + inserted rows
  const baseRows = result?.rows ?? [];
  const totalDisplayedRows = baseRows.length + insertedRows.length;

  const getCellValue = useCallback(
    (rowIndex: number, colIndex: number): CellVal => {
      const colName = columns[colIndex]?.name;
      if (!colName) return null;
      if (rowIndex >= baseRows.length) {
        const insIdx = rowIndex - baseRows.length;
        return insertedRows[insIdx]?.[colName] ?? null;
      }
      const key = `${rowIndex}:${colName}`;
      if (key in editedCells) return editedCells[key];
      return baseRows[rowIndex]?.[colIndex] ?? null;
    },
    [baseRows, columns, editedCells, insertedRows]
  );

  const hasPendingChanges =
    Object.keys(editedCells).length > 0 ||
    insertedRows.length > 0 ||
    deletedRowIndices.size > 0;

  // Build row primary key map for a base row
  const getRowPk = useCallback(
    (rowIndex: number): Record<string, CellVal> => {
      const pk: Record<string, CellVal> = {};
      pkColumns.forEach((pkCol) => {
        const colIdx = columns.findIndex((c) => c.name === pkCol);
        if (colIdx >= 0) {
          pk[pkCol] = baseRows[rowIndex]?.[colIdx] ?? null;
        }
      });
      return pk;
    },
    [baseRows, columns, pkColumns]
  );

  // Build preview SQL statements
  const previewSqlStatements = useMemo(() => {
    const qualifiedTable =
      useFullyQualifiedNames && metadata?.schema
        ? `"${metadata.schema}"."${tableName}"`
        : `"${tableName}"`;
    const stmts: string[] = [];
    // Edits
    Object.entries(editedCells).forEach(([key, newVal]) => {
      const sep = key.indexOf(":");
      const rowIdx = Number(key.slice(0, sep));
      const colName = key.slice(sep + 1);
      if (deletedRowIndices.has(rowIdx)) return;
      const pk = getRowPk(rowIdx);
      const whereParts = Object.entries(pk).map(([k, v]) =>
        v === null ? `"${k}" IS NULL` : `"${k}" = ${sqlLiteral(v)}`
      );
      stmts.push(
        `UPDATE ${qualifiedTable} SET "${colName}" = ${sqlLiteral(newVal)} WHERE ${whereParts.join(
          " AND "
        )};`
      );
    });
    // Inserts
    insertedRows.forEach((row) => {
      const entries = Object.entries(row).filter(([, v]) => v !== undefined);
      if (entries.length === 0) return;
      const colsSql = entries.map(([k]) => `"${k}"`).join(", ");
      const valsSql = entries.map(([, v]) => sqlLiteral(v)).join(", ");
      stmts.push(`INSERT INTO ${qualifiedTable} (${colsSql}) VALUES (${valsSql});`);
    });
    // Deletes
    Array.from(deletedRowIndices).forEach((rowIdx) => {
      const pk = getRowPk(rowIdx);
      const whereParts = Object.entries(pk).map(([k, v]) =>
        v === null ? `"${k}" IS NULL` : `"${k}" = ${sqlLiteral(v)}`
      );
      stmts.push(`DELETE FROM ${qualifiedTable} WHERE ${whereParts.join(" AND ")};`);
    });
    return stmts;
  }, [editedCells, insertedRows, deletedRowIndices, getRowPk, tableName, useFullyQualifiedNames, metadata?.schema]);

  const handleSaveChanges = async () => {
    if (!hasPendingChanges) return;
    setSaving(true);
    setError(null);
    try {
      const edits: CellEdit[] = [];
      Object.entries(editedCells).forEach(([key, newValue]) => {
        const sep = key.indexOf(":");
        const rowIdx = Number(key.slice(0, sep));
        const column = key.slice(sep + 1);
        if (deletedRowIndices.has(rowIdx)) return;
        edits.push({
          rowPrimaryKey: getRowPk(rowIdx),
          column,
          newValue,
        });
      });

      const deletes = Array.from(deletedRowIndices).map((rowIdx) => getRowPk(rowIdx));

      await api.applyTableEdits(connectionId, tableName, edits, insertedRows, deletes);
      setEditedCells({});
      setInsertedRows([]);
      setDeletedRowIndices(new Set());
      setPreviewModalOpen(false);
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCancelChanges = () => {
    setEditedCells({});
    setInsertedRows([]);
    setDeletedRowIndices(new Set());
    setEditingCell(null);
  };

  const commitEdit = useCallback(
    (rowIndex: number, colIndex: number, draftValue: string) => {
      const col = columns[colIndex];
      if (!col) {
        setEditingCell(null);
        return;
      }
      const parsed: CellVal = draftValue === "" ? null : draftValue;
      if (rowIndex >= baseRows.length) {
        const insIdx = rowIndex - baseRows.length;
        setInsertedRows((prev) =>
          prev.map((r, i) => (i === insIdx ? { ...r, [col.name]: parsed } : r))
        );
      } else {
        const orig = baseRows[rowIndex]?.[colIndex] ?? null;
        const key = `${rowIndex}:${col.name}`;
        if (String(orig ?? "") === String(parsed ?? "")) {
          setEditedCells((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        } else {
          setEditedCells((prev) => ({ ...prev, [key]: parsed }));
        }
      }
      setEditingCell(null);
    },
    [columns, baseRows]
  );

  const startEditing = useCallback((rowIndex: number, colIndex: number) => {
    setEditingCell({ rowIndex, colIndex });
  }, []);

  const handleRowSelect = useCallback(
    (
      rowIndex: number,
      colIndex: number,
      e?: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }
    ) => {
      const isShift = Boolean(e?.shiftKey);
      const isMod = Boolean(e?.metaKey || e?.ctrlKey);

      setSelectedCell({ rowIndex, colIndex });

      if (isShift) {
        const anchor = selectionAnchorRow ?? selectedCell?.rowIndex ?? rowIndex;
        const start = Math.min(anchor, rowIndex);
        const end = Math.max(anchor, rowIndex);
        setSelectedRows((prev) => {
          const next = isMod ? new Set(prev) : new Set<number>();
          for (let i = start; i <= end; i++) {
            next.add(i);
          }
          return next;
        });
        if (selectionAnchorRow === null) {
          setSelectionAnchorRow(anchor);
        }
      } else if (isMod) {
        setSelectedRows((prev) => {
          const next = new Set(prev);
          if (next.has(rowIndex)) {
            next.delete(rowIndex);
          } else {
            next.add(rowIndex);
          }
          return next;
        });
        setSelectionAnchorRow(rowIndex);
      } else {
        setSelectedRows(new Set([rowIndex]));
        setSelectionAnchorRow(rowIndex);
      }
    },
    [selectionAnchorRow, selectedCell]
  );

  const sortedSelectedRows = useMemo(
    () =>
      Array.from(selectedRows)
        .filter((r) => r >= 0 && r < totalDisplayedRows)
        .sort((a, b) => a - b),
    [selectedRows, totalDisplayedRows]
  );

  const handleAddRow = () => {
    const blank: Record<string, CellVal> = {};
    columns.forEach((c) => {
      blank[c.name] = null;
    });
    setInsertedRows((prev) => [...prev, blank]);
    const newRowIndex = baseRows.length + insertedRows.length;
    setSelectedCell({ rowIndex: newRowIndex, colIndex: 0 });
    setSelectedRows(new Set([newRowIndex]));
    setSelectionAnchorRow(newRowIndex);
  };

  const handleDuplicateRows = (rowIndicesToDup: number[]) => {
    if (rowIndicesToDup.length === 0) return;
    const dups = rowIndicesToDup.map((rowIndex) => {
      const dup: Record<string, CellVal> = {};
      columns.forEach((c, idx) => {
        dup[c.name] = getCellValue(rowIndex, idx);
      });
      return dup;
    });
    setInsertedRows((prev) => [...prev, ...dups]);
  };

  const handleDeleteRows = (rowIndicesToDel: number[]) => {
    if (rowIndicesToDel.length === 0) return;
    const insertedToRemove = new Set<number>();
    const baseToToggle: number[] = [];
    for (const rowIndex of rowIndicesToDel) {
      if (rowIndex >= baseRows.length) {
        insertedToRemove.add(rowIndex - baseRows.length);
      } else {
        baseToToggle.push(rowIndex);
      }
    }
    if (insertedToRemove.size > 0) {
      setInsertedRows((prev) => prev.filter((_, i) => !insertedToRemove.has(i)));
    }
    if (baseToToggle.length > 0) {
      setDeletedRowIndices((prev) => {
        const next = new Set(prev);
        for (const rowIndex of baseToToggle) {
          if (next.has(rowIndex)) next.delete(rowIndex);
          else next.add(rowIndex);
        }
        return next;
      });
    }
  };

  const handleCopyFromAdjacentRow = (rowIndex: number, colIndex: number, delta: -1 | 1) => {
    const sourceRow = rowIndex + delta;
    if (sourceRow < 0 || sourceRow >= totalDisplayedRows) return;
    const col = columns[colIndex];
    if (!col) return;
    const val = getCellValue(sourceRow, colIndex);
    if (rowIndex >= baseRows.length) {
      const insIdx = rowIndex - baseRows.length;
      setInsertedRows((prev) =>
        prev.map((r, i) => (i === insIdx ? { ...r, [col.name]: val } : r))
      );
    } else {
      const key = `${rowIndex}:${col.name}`;
      setEditedCells((prev) => ({ ...prev, [key]: val }));
    }
  };

  // Filter by value modal
  const openFilterModal = async (colName: string) => {
    setFilterModalCol(colName);
    setDistinctSearch("");
    setSelectedDistinct(new Set());
    setDistinctLoading(true);
    try {
      const vals = await api.getDistinctValues(connectionId, tableName, colName);
      setDistinctValues(vals);
    } catch (err) {
      setDistinctValues([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDistinctLoading(false);
    }
  };

  const applyDistinctFilter = () => {
    if (!filterModalCol || selectedDistinct.size === 0) {
      setFilterModalCol(null);
      return;
    }
    const vals = Array.from(selectedDistinct);
    const hasNull = vals.includes("__NULL__");
    const nonNull = vals.filter((v) => v !== "__NULL__");
    const parts: string[] = [];
    if (nonNull.length > 0) {
      parts.push(`"${filterModalCol}" IN (${nonNull.map((v) => sqlLiteral(v)).join(", ")})`);
    }
    if (hasNull) {
      parts.push(`"${filterModalCol}" IS NULL`);
    }
    const expr = parts.length > 1 ? `(${parts.join(" OR ")})` : parts[0];
    setWhereInput(expr);
    setAppliedWhere(expr);
    setFilterModalCol(null);
  };

  const applyQuickFilter = (
    colName: string,
    op: "=" | "<>" | ">" | "<" | "LIKE",
    val?: CellVal
  ) => {
    const expr =
      val === undefined
        ? `"${colName}" ${op} ''`
        : val === null
        ? op === "="
          ? `"${colName}" IS NULL`
          : `"${colName}" IS NOT NULL`
        : `"${colName}" ${op} ${sqlLiteral(val)}`;
    setWhereInput(expr);
    setAppliedWhere(expr);
  };

  const applyClipboardFilter = async (
    colName: string,
    op: "=" | "<>" | ">" | "<" | "LIKE"
  ) => {
    let val = clipboardFilterText;
    if (val === null && typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      try {
        const text = await navigator.clipboard.readText();
        const normalized = text.replace(/\r?\n$/, "");
        val = normalized.length > 0 ? normalized : null;
      } catch {
        val = null;
      }
    }
    if (val === null) return;
    applyQuickFilter(colName, op, val);
  };

  const handleSortClick = (colName: string) => {
    if (sortCol === colName) {
      setSortDir((d) => (d === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortCol(colName);
      setSortDir("ASC");
    }
  };

  // Autocomplete suggestions for WHERE bar (with column metadata)
  const autocompleteCols = useMemo(() => {
    const lastWord = whereInput.split(/[\s,()=<>!]+/).pop()?.toLowerCase() ?? "";
    const metaMap = new Map(metadata?.columns.map((c) => [c.name, c]) ?? []);
    return columns
      .filter((c) => !lastWord || c.name.toLowerCase().includes(lastWord))
      .slice(0, 10)
      .map((c) => ({
        ...c,
        meta: metaMap.get(c.name),
      }));
  }, [whereInput, columns, metadata]);

  // TanStack Table setup
  const rowIndices = useMemo(
    () => Array.from({ length: totalDisplayedRows }, (_, i) => i),
    [totalDisplayedRows]
  );

  const tableColumns = useMemo<ColumnDef<number>[]>(() => {
    return columns.map((col, colIndex) => {
      const badge = getTypeBadge(col.dataType);
      return {
        id: col.name,
        header: () => (
          <div className="flex items-center justify-between gap-1 w-full group">
            <button
              onClick={() => handleSortClick(col.name)}
              className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer"
              title={`${col.name} (${col.dataType})`}
            >
              <span className={`text-[9px] font-mono font-bold ${badge.color}`}>
                {badge.label}
              </span>
              {col.isPrimaryKey && <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />}
              {col.isForeignKey && <Link2 className="w-3 h-3 text-sky-400 shrink-0" />}
              <span className="truncate font-medium text-[#dfe1e5]">{col.name}</span>
              {sortCol === col.name &&
                (sortDir === "ASC" ? (
                  <ArrowUp className="w-3 h-3 text-[#3574f0] shrink-0" />
                ) : (
                  <ArrowDown className="w-3 h-3 text-[#3574f0] shrink-0" />
                ))}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setHeaderMenu({
                  colName: col.name,
                  x: rect.left,
                  y: rect.bottom + 2,
                  anchorRight: rect.right,
                  anchorTop: rect.top,
                });
              }}
              className="p-0.5 rounded opacity-50 group-hover:opacity-100 hover:bg-[#393b40] cursor-pointer"
              title="Column options"
            >
              <Filter className="w-3 h-3" />
            </button>
          </div>
        ),
        cell: ({ row }) => {
          const rowIndex = row.original;
          const val = getCellValue(rowIndex, colIndex);
          const isSelected =
            selectedCell?.rowIndex === rowIndex && selectedCell?.colIndex === colIndex;
          const isEditing =
            editingCell?.rowIndex === rowIndex && editingCell?.colIndex === colIndex;
          const isEdited = `${rowIndex}:${col.name}` in editedCells;
          const isInserted = rowIndex >= baseRows.length;
          const isDeleted = deletedRowIndices.has(rowIndex);

          if (isEditing) {
            return (
              <EditableCellInput
                initialValue={val === null || val === undefined ? "" : String(val)}
                onCommit={(nextVal) => commitEdit(rowIndex, colIndex, nextVal)}
                onCancel={() => setEditingCell(null)}
              />
            );
          }

          return (
            <div
              onClick={(e) => {
                if (e.shiftKey) e.preventDefault();
                handleRowSelect(rowIndex, colIndex, e);
              }}
              onDoubleClick={() => startEditing(rowIndex, colIndex)}
              onContextMenu={(e) => {
                e.preventDefault();
                setSelectedCell({ rowIndex, colIndex });
                if (!selectedRows.has(rowIndex)) {
                  setSelectedRows(new Set([rowIndex]));
                  setSelectionAnchorRow(rowIndex);
                }
                setContextMenu({ rowIndex, colIndex, x: e.clientX, y: e.clientY });
              }}
              className={`px-2 py-1 truncate font-mono text-xs cursor-default select-none ${
                isSelected ? "ring-1 ring-inset ring-[#3574f0] bg-[#3574f0]/20" : ""
              } ${isEdited ? "bg-amber-500/15 text-amber-200" : ""} ${
                isInserted ? "bg-emerald-500/10" : ""
              } ${isDeleted ? "line-through text-red-400/70 bg-red-500/10" : ""}`}
            >
              {val === null || val === undefined ? (
                <span className="text-[#6c7079] italic">[NULL]</span>
              ) : (
                String(val)
              )}
            </div>
          );
        },
      };
    });
  }, [
    columns,
    sortCol,
    sortDir,
    selectedCell,
    selectedRows,
    editingCell,
    editedCells,
    baseRows.length,
    deletedRowIndices,
    getCellValue,
    handleRowSelect,
    commitEdit,
    startEditing,
  ]);

  const table = useReactTable({
    data: rowIndices,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  // ASCII Text view
  const asciiTable = useMemo(() => {
    if (columns.length === 0) return "";
    const widths = columns.map((c, ci) => {
      let max = c.name.length;
      for (let ri = 0; ri < totalDisplayedRows; ri++) {
        const len = formatCellDisplay(getCellValue(ri, ci)).length;
        if (len > max) max = Math.min(len, 40);
      }
      return max;
    });
    const pad = (s: string, w: number) =>
      s.length > w ? s.slice(0, w - 1) + "…" : s.padEnd(w, " ");
    const sep = "+" + widths.map((w) => "-".repeat(w + 2)).join("+") + "+";
    const header =
      "|" + columns.map((c, i) => ` ${pad(c.name, widths[i])} `).join("|") + "|";
    const body = Array.from({ length: totalDisplayedRows }, (_, ri) => {
      return (
        "|" +
        columns
          .map((_, ci) => ` ${pad(formatCellDisplay(getCellValue(ri, ci)), widths[ci])} `)
          .join("|") +
        "|"
      );
    });
    return [sep, header, sep, ...body, sep].join("\n");
  }, [columns, totalDisplayedRows, getCellValue]);

  // Selected cell value for right Value panel
  const selectedValue = useMemo(() => {
    if (!selectedCell) return null;
    return getCellValue(selectedCell.rowIndex, selectedCell.colIndex);
  }, [selectedCell, getCellValue]);

  const formattedPanelValue = useMemo(() => {
    if (selectedValue === null || selectedValue === undefined) return "[NULL]";
    const str = String(selectedValue);
    if (valueFormat === "json") {
      try {
        return JSON.stringify(JSON.parse(str), null, 2);
      } catch {
        return str;
      }
    }
    return str;
  }, [selectedValue, valueFormat]);

  const activeRecordRow = selectedCell?.rowIndex ?? 0;
  const recordRowIndices = useMemo(() => {
    if (sortedSelectedRows.length > 0) return sortedSelectedRows;
    if (totalDisplayedRows > 0) {
      return [Math.min(activeRecordRow, totalDisplayedRows - 1)];
    }
    return [];
  }, [sortedSelectedRows, totalDisplayedRows, activeRecordRow]);

  return (
    <div
      className="flex flex-col h-full w-full bg-[#1e1f22] text-[#dfe1e5] relative outline-none"
      onKeyDown={(e) => {
        const target = e.target as HTMLElement | null;
        const isFormField =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.tagName === "SELECT" ||
          target?.isContentEditable;

        if (e.key === "Tab" && !editingCell && !isFormField) {
          e.preventDefault();
          setViewMode((m) => (m === "record" ? "grid" : "record"));
          return;
        }
        if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === "a" &&
          !editingCell &&
          !isFormField &&
          viewMode === "grid" &&
          totalDisplayedRows > 0
        ) {
          e.preventDefault();
          setSelectedRows(new Set(Array.from({ length: totalDisplayedRows }, (_, i) => i)));
          return;
        }
        if (e.key === "Enter" && selectedCell && !editingCell && !isFormField && viewMode === "grid") {
          startEditing(selectedCell.rowIndex, selectedCell.colIndex);
        }
      }}
      tabIndex={0}
    >
      {/* Top Filter Bar */}
      {showFilterPanel && (
        <div className="flex items-center gap-2 px-2 py-1.5 bg-[#2b2d30] border-b border-[#393b40] shrink-0">
          <button
            onClick={() => setShowSql((s) => !s)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs border cursor-pointer shrink-0 ${
              showSql
                ? "bg-[#3574f0]/20 border-[#3574f0] text-[#dfe1e5]"
                : "bg-[#1e1f22] border-[#393b40] text-[#b5bac1] hover:text-[#dfe1e5]"
            }`}
            title="Show current SQL"
          >
            <Code className="w-3.5 h-3.5" />
            <span>Show SQL</span>
          </button>

          <div className="relative flex-1 min-w-0">
            <div className="flex items-center bg-[#1e1f22] border border-[#393b40] focus-within:border-[#3574f0] rounded px-2 py-1">
              <Filter className="w-3.5 h-3.5 text-[#8c919b] mr-1.5 shrink-0" />
              <input
                ref={whereInputRef}
                value={whereInput}
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(e) => {
                  setWhereInput(e.target.value);
                  setShowAutocomplete(true);
                  setAutocompleteHoverIdx(0);
                }}
                onFocus={() => setShowAutocomplete(true)}
                onBlur={() => setTimeout(() => setShowAutocomplete(false), 180)}
                onKeyDown={(e) => {
                  if (e.ctrlKey && e.code === "Space") {
                    e.preventDefault();
                    setShowAutocomplete(true);
                    return;
                  }
                  if (e.key === "ArrowDown" && showAutocomplete && autocompleteCols.length > 0) {
                    e.preventDefault();
                    setAutocompleteHoverIdx((i) => (i + 1) % autocompleteCols.length);
                    return;
                  }
                  if (e.key === "ArrowUp" && showAutocomplete && autocompleteCols.length > 0) {
                    e.preventDefault();
                    setAutocompleteHoverIdx(
                      (i) => (i - 1 + autocompleteCols.length) % autocompleteCols.length
                    );
                    return;
                  }
                  if (e.key === "Escape") {
                    setShowAutocomplete(false);
                    return;
                  }
                  if ((e.key === "Enter" || e.key === "Tab") && showAutocomplete && autocompleteCols.length > 0) {
                    const selected =
                      autocompleteCols[autocompleteHoverIdx] ?? autocompleteCols[0];
                    if (selected) {
                      e.preventDefault();
                      const parts = whereInput.split(/(\s+)/);
                      parts[parts.length - 1] = selected.name + " ";
                      setWhereInput(parts.join(""));
                      setShowAutocomplete(false);
                      setAutocompleteHoverIdx(0);
                      return;
                    }
                  }
                  if (e.key === "Enter") {
                    setAppliedWhere(whereInput);
                    setShowAutocomplete(false);
                  }
                }}
                placeholder="Enter a SQL expression to filter results (use Ctrl+Space)"
                className="w-full bg-transparent text-xs font-mono text-[#dfe1e5] placeholder-[#6c7079] outline-none"
              />
              {whereInput && (
                <button
                  onClick={() => {
                    setWhereInput("");
                    setAppliedWhere("");
                  }}
                  className="text-[#8c919b] hover:text-[#dfe1e5] ml-1 cursor-pointer"
                  title="Clear filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showAutocomplete && autocompleteCols.length > 0 && (() => {
              const hovered =
                autocompleteCols[autocompleteHoverIdx] ?? autocompleteCols[0];
              return (
                <div className="absolute left-0 top-full mt-1 flex bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl z-40 overflow-hidden">
                  <div className="w-60 py-1 max-h-56 overflow-auto border-r border-[#393b40]">
                    {autocompleteCols.map((col, idx) => {
                      const badge = getTypeBadge(col.dataType);
                      const isActive = idx === autocompleteHoverIdx;
                      return (
                        <button
                          key={col.name}
                          onMouseEnter={() => setAutocompleteHoverIdx(idx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            const parts = whereInput.split(/(\s+)/);
                            parts[parts.length - 1] = col.name + " ";
                            setWhereInput(parts.join(""));
                            setShowAutocomplete(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1 text-xs font-mono cursor-pointer ${
                            isActive
                              ? "bg-[#3574f0] text-white"
                              : "text-[#dfe1e5] hover:bg-[#33363b]"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            <span
                              className={`text-[9px] font-bold ${
                                isActive ? "text-white/90" : badge.color
                              }`}
                            >
                              {badge.label}
                            </span>
                            <span className="truncate">{col.name}</span>
                          </span>
                          <span
                            className={`text-[10px] shrink-0 ${
                              isActive ? "text-white/80" : "text-[#8c919b]"
                            }`}
                          >
                            {col.dataType}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {/* Right-side metadata detail tooltip */}
                  {hovered && (
                    <div className="w-56 p-2.5 bg-[#1e1f22] text-[11px] flex flex-col gap-1">
                      <div className="font-mono font-semibold text-[#dfe1e5] truncate">
                        {hovered.name}
                      </div>
                      <div className="text-[#6cb6ff] font-mono text-[10px]">
                        {hovered.dataType}
                        {hovered.meta?.length ? `(${hovered.meta.length})` : ""}
                      </div>
                      <div className="border-t border-[#393b40] my-1" />
                      <div className="flex justify-between text-[#8c919b]">
                        <span>Table:</span>
                        <span className="font-mono text-[#b5bac1]">{tableName}</span>
                      </div>
                      <div className="flex justify-between text-[#8c919b]">
                        <span>Not Null:</span>
                        <span className="text-[#b5bac1]">
                          {hovered.meta?.notNull ? "Yes" : "No"}
                        </span>
                      </div>
                      {(hovered.isPrimaryKey || hovered.isForeignKey) && (
                        <div className="flex items-center gap-1 mt-0.5">
                          {hovered.isPrimaryKey && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-300">
                              PK
                            </span>
                          )}
                          {hovered.isForeignKey && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-semibold bg-sky-500/20 text-sky-300">
                              FK
                            </span>
                          )}
                        </div>
                      )}
                      {hovered.meta?.defaultValue && (
                        <div className="flex justify-between text-[#8c919b]">
                          <span>Default:</span>
                          <span className="font-mono text-[#b5bac1] truncate max-w-[120px]">
                            {hovered.meta.defaultValue}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <button
            onClick={() => {
              setAppliedWhere(whereInput);
            }}
            className="px-2.5 py-1 rounded text-xs bg-[#3574f0] hover:bg-[#2b65d9] text-white font-medium cursor-pointer"
          >
            Apply
          </button>
          {appliedWhere && (
            <button
              onClick={() => {
                setWhereInput("");
                setAppliedWhere("");
              }}
              className="px-2 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] text-[#b5bac1] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Collapsible SQL Preview */}
      {showSql && (
        <div className="px-3 py-1.5 bg-[#191a1c] border-b border-[#393b40] font-mono text-[11px] text-[#9cdcfe] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{result?.sql || `SELECT * FROM "${tableName}"`}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const sqlText = result?.sql || `SELECT * FROM "${tableName}"`;
                openSqlTab?.(connectionId, sqlText);
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#2b2d30] hover:bg-[#393b40] border border-[#393b40] text-[#dfe1e5] font-sans text-[11px] cursor-pointer transition-colors"
              title="Open query as new SQL script file"
            >
              <FileCode2 className="w-3 h-3 text-amber-400" />
              <span>Open as Script</span>
            </button>
            <button
              type="button"
              onClick={() =>
                navigator.clipboard.writeText(
                  result?.sql || `SELECT * FROM "${tableName}"`
                )
              }
              className="p-1 rounded hover:bg-[#2b2d30] text-[#8c919b] hover:text-[#dfe1e5] shrink-0 cursor-pointer"
              title="Copy SQL"
            >
              <Copy className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="px-3 py-1.5 bg-red-500/15 border-b border-red-500/40 text-xs text-red-300 flex items-center justify-between shrink-0">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Middle Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Presentation Strip */}
        <div className="w-8 bg-[#2b2d30] border-r border-[#393b40] flex flex-col items-center py-2 gap-1.5 shrink-0">
          {(
            [
              { id: "grid", icon: <Grid className="w-3.5 h-3.5" />, title: "Grid view" },
              { id: "text", icon: <AlignLeft className="w-3.5 h-3.5" />, title: "Text view" },
              {
                id: "record",
                icon: <TableProperties className="w-3.5 h-3.5" />,
                title: "Record / Column view (Tab)",
              },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => setViewMode(m.id)}
              title={m.title}
              className={`p-1.5 rounded cursor-pointer ${
                viewMode === m.id
                  ? "bg-[#3574f0] text-white"
                  : "text-[#8c919b] hover:text-[#dfe1e5] hover:bg-[#393b40]"
              }`}
            >
              {m.icon}
            </button>
          ))}
        </div>

        {/* Center Data View */}
        <div className="relative flex-1 min-w-0 flex flex-col overflow-hidden">
          {loadingMore && (
            <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#2b2d30]/95 border border-[#393b40] shadow-lg text-xs text-[#dfe1e5]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6cb6ff]" />
                <span>Loading more records...</span>
              </div>
            </div>
          )}
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className="flex-1 min-w-0 overflow-auto bg-[#1e1f22]"
          >
          {loading && !result ? (
            <div className="flex items-center justify-center h-full text-xs text-[#8c919b]">
              Loading data...
            </div>
          ) : viewMode === "grid" ? (
            <>
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#2b2d30]">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="border-b border-[#393b40]">
                    <th className="w-10 px-2 py-1.5 text-right text-[10px] text-[#8c919b] border-r border-[#393b40] font-normal">
                      #
                    </th>
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        className="px-2 py-1.5 text-left border-r border-[#393b40] min-w-[110px] max-w-[300px]"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => {
                  const rowIndex = row.original;
                  const isDeleted = deletedRowIndices.has(rowIndex);
                  const isInserted = rowIndex >= baseRows.length;
                  const isRowSelected = selectedRows.has(rowIndex);
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-[#2b2d30] ${
                        isRowSelected
                          ? "bg-[#3574f0]/20 hover:bg-[#3574f0]/25"
                          : rowIndex % 2 === 0
                          ? "bg-[#1e1f22] hover:bg-[#2b2d30]"
                          : "bg-[#232528] hover:bg-[#2b2d30]"
                      }`}
                    >
                      <td
                        onClick={(e) => {
                          if (e.shiftKey) e.preventDefault();
                          handleRowSelect(rowIndex, selectedCell?.colIndex ?? 0, e);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSelectedCell({ rowIndex, colIndex: selectedCell?.colIndex ?? 0 });
                          if (!selectedRows.has(rowIndex)) {
                            setSelectedRows(new Set([rowIndex]));
                            setSelectionAnchorRow(rowIndex);
                          }
                          setContextMenu({
                            rowIndex,
                            colIndex: selectedCell?.colIndex ?? 0,
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }}
                        className={`px-2 py-1 text-right font-mono text-[10px] border-r border-[#2b2d30] select-none cursor-pointer ${
                          isRowSelected
                            ? "bg-[#3574f0]/35 text-[#dfe1e5] font-semibold"
                            : isDeleted
                            ? "text-red-400"
                            : isInserted
                            ? "text-emerald-400"
                            : "text-[#6c7079]"
                        }`}
                      >
                        {isInserted ? "+" : rowIndex + 1}
                      </td>
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className="p-0 border-r border-[#2b2d30] max-w-[300px]"
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {totalDisplayedRows === 0 && (
                  <tr>
                    <td
                      colSpan={columns.length + 1}
                      className="px-4 py-10 text-center text-[#8c919b]"
                    >
                      No rows returned
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {loadingMore && (
              <div className="sticky left-0 px-4 py-2 flex items-center justify-center gap-2 text-[11px] text-[#8c919b]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6cb6ff]" />
                <span>Loading more records...</span>
              </div>
            )}
            {!loadingMore && result?.hasMore && (
              <div className="sticky left-0 px-4 py-2 flex items-center justify-center">
                <button
                  onClick={loadMore}
                  className="px-3 py-1 rounded text-[11px] bg-[#2b2d30] border border-[#393b40] hover:bg-[#393b40] text-[#b5bac1] cursor-pointer"
                >
                  Load more
                </button>
              </div>
            )}
            </>
          ) : viewMode === "text" ? (
            <pre className="p-3 font-mono text-xs text-[#dfe1e5] select-text whitespace-pre">
              {asciiTable || "No rows returned"}
            </pre>
          ) : (
            <div className="p-3">
              <div className="flex items-center justify-between mb-2 text-xs text-[#8c919b] gap-2">
                <div className="flex items-center gap-2">
                  {recordRowIndices.length > 1 ? (
                    <span className="text-[#dfe1e5] font-medium">
                      Viewing {recordRowIndices.length} selected rows by column
                    </span>
                  ) : (
                    <span>
                      Record {totalDisplayedRows > 0 ? (recordRowIndices[0] ?? 0) + 1 : 0} of{" "}
                      {totalDisplayedRows}
                    </span>
                  )}
                  <span className="text-[11px] text-[#6c7079]">
                    (Press{" "}
                    <kbd className="px-1 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] text-[#b5bac1] font-mono text-[10px]">
                      Tab
                    </kbd>{" "}
                    to return to Grid)
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {recordRowIndices.length <= 1 && (
                    <>
                      <button
                        disabled={activeRecordRow <= 0}
                        onClick={() => {
                          const prevRow = Math.max(0, activeRecordRow - 1);
                          setSelectedCell({ rowIndex: prevRow, colIndex: 0 });
                          setSelectedRows(new Set([prevRow]));
                          setSelectionAnchorRow(prevRow);
                        }}
                        className="px-2 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        disabled={activeRecordRow >= totalDisplayedRows - 1}
                        onClick={() => {
                          const nextRow = Math.min(totalDisplayedRows - 1, activeRecordRow + 1);
                          setSelectedCell({ rowIndex: nextRow, colIndex: 0 });
                          setSelectedRows(new Set([nextRow]));
                          setSelectionAnchorRow(nextRow);
                        }}
                        className="px-2 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="overflow-auto border border-[#393b40] rounded">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[#2b2d30] text-[#b5bac1] sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-1.5 text-left border-r border-[#393b40] w-56 min-w-[180px] sticky left-0 bg-[#2b2d30] z-20">
                        Column
                      </th>
                      {recordRowIndices.length > 0 ? (
                        recordRowIndices.map((rIdx) => {
                          const isInserted = rIdx >= baseRows.length;
                          return (
                            <th
                              key={rIdx}
                              className="px-3 py-1.5 text-left border-r border-[#393b40] min-w-[180px] font-mono"
                            >
                              {isInserted ? `Row +` : `Row #${rIdx + 1}`}
                            </th>
                          );
                        })
                      ) : (
                        <th className="px-3 py-1.5 text-left">Value</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {columns.map((col, ci) => {
                      const badge = getTypeBadge(col.dataType);
                      return (
                        <tr key={col.name} className="border-t border-[#2b2d30] hover:bg-[#2b2d30]/40">
                          <td className="px-3 py-1.5 font-mono text-[#b5bac1] bg-[#25272a] border-r border-[#393b40] sticky left-0 z-10">
                            <div className="flex items-center gap-1.5">
                              <span className={`text-[9px] font-bold ${badge.color}`}>
                                {badge.label}
                              </span>
                              {col.isPrimaryKey && (
                                <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                              )}
                              {col.isForeignKey && (
                                <Link2 className="w-3 h-3 text-sky-400 shrink-0" />
                              )}
                              <span className="truncate text-[#dfe1e5]">{col.name}</span>
                            </div>
                          </td>
                          {recordRowIndices.length > 0 ? (
                            recordRowIndices.map((rIdx) => {
                              const val = getCellValue(rIdx, ci);
                              const isEdited = `${rIdx}:${col.name}` in editedCells;
                              const isDeleted = deletedRowIndices.has(rIdx);
                              return (
                                <td
                                  key={rIdx}
                                  className={`px-3 py-1.5 font-mono text-[#dfe1e5] border-r border-[#2b2d30] select-text whitespace-pre-wrap break-all ${
                                    isEdited ? "bg-amber-500/15 text-amber-200" : ""
                                  } ${isDeleted ? "line-through text-red-400/70 bg-red-500/10" : ""}`}
                                >
                                  {val === null || val === undefined ? (
                                    <span className="text-[#6c7079] italic">[NULL]</span>
                                  ) : (
                                    String(val)
                                  )}
                                </td>
                              );
                            })
                          ) : (
                            <td className="px-3 py-1.5 font-mono text-[#6c7079] italic">—</td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          </div>
        </div>

        {/* Right Value Side Panel */}
        {valuePanelOpen && (
          <div className="w-72 bg-[#2b2d30] border-l border-[#393b40] flex flex-col shrink-0">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#393b40]">
              <span className="text-xs font-medium">Value</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setValueFormat("text")}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    valueFormat === "text" ? "bg-[#3574f0] text-white" : "text-[#8c919b]"
                  }`}
                >
                  Text
                </button>
                <button
                  onClick={() => setValueFormat("json")}
                  className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                    valueFormat === "json" ? "bg-[#3574f0] text-white" : "text-[#8c919b]"
                  }`}
                >
                  JSON
                </button>
                <button
                  onClick={() => navigator.clipboard.writeText(formattedPanelValue)}
                  className="p-1 text-[#8c919b] hover:text-[#dfe1e5] cursor-pointer"
                  title="Copy value"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="px-3 py-1 text-[10px] text-[#8c919b] border-b border-[#393b40] font-mono">
              {selectedCell
                ? `${columns[selectedCell.colIndex]?.name ?? ""} (Row ${
                    selectedCell.rowIndex + 1
                  })`
                : "No cell selected"}
            </div>
            <pre className="flex-1 p-3 font-mono text-xs text-[#dfe1e5] overflow-auto whitespace-pre-wrap break-all select-text bg-[#1e1f22]">
              {selectedCell ? formattedPanelValue : ""}
            </pre>
          </div>
        )}

        {/* Right vertical Panels toggle strip */}
        <div className="w-7 bg-[#2b2d30] border-l border-[#393b40] flex flex-col items-center py-2 shrink-0">
          <button
            onClick={() => setValuePanelOpen((o) => !o)}
            title="Toggle Value Panel"
            className={`flex flex-col items-center gap-1.5 px-1 py-2 rounded cursor-pointer ${
              valuePanelOpen
                ? "bg-[#3574f0] text-white"
                : "text-[#8c919b] hover:text-[#dfe1e5] hover:bg-[#393b40]"
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
            <span
              className="text-[10px] font-medium tracking-wide"
              style={{ writingMode: "vertical-rl" }}
            >
              Panels
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Toolbar */}
      <div className="flex flex-wrap items-center justify-between px-2 py-1 bg-[#2b2d30] border-t border-[#393b40] text-xs shrink-0 gap-x-2 gap-y-1">
        <div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
          {/* Refresh + Auto-refresh */}
          <div className="relative flex items-center">
            <button
              onClick={fetchData}
              className="flex items-center gap-1 px-2 py-1 rounded-l bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
              title="Refresh data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>{autoRefreshSec ? `${autoRefreshSec}s` : "Refresh"}</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setRefreshMenuOpen((o) => !o);
              }}
              className="px-1 py-1 rounded-r bg-[#1e1f22] border-y border-r border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
            {refreshMenuOpen && (
              <div className="absolute bottom-full left-0 mb-1 w-36 bg-[#2b2d30] border border-[#393b40] rounded shadow-xl py-1 z-50">
                {[1, 5, 10, 15, 30, 60].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => setAutoRefreshSec(sec)}
                    className={`w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer ${
                      autoRefreshSec === sec ? "text-[#6cb6ff] font-semibold" : ""
                    }`}
                  >
                    Every {sec}s
                  </button>
                ))}
                <div className="my-1 border-t border-[#393b40]" />
                <button
                  onClick={() => setAutoRefreshSec(null)}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] text-red-300 cursor-pointer"
                >
                  Stop
                </button>
              </div>
            )}
          </div>

          {/* Save / Preview */}
          <div className="relative flex items-center">
            <button
              disabled={!hasPendingChanges || saving}
              onClick={() => {
                if (showConfirmBeforeSave) setPreviewModalOpen(true);
                else handleSaveChanges();
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-l bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] disabled:opacity-40 cursor-pointer text-emerald-400"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setSaveMenuOpen((o) => !o);
              }}
              className="px-1 py-1 rounded-r bg-[#1e1f22] border-y border-r border-[#393b40] hover:bg-[#393b40] cursor-pointer"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
            {saveMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-full left-0 mb-1 w-56 bg-[#2b2d30] border border-[#393b40] rounded shadow-xl py-1 z-50"
              >
                <button
                  disabled={!hasPendingChanges}
                  onClick={() => {
                    setPreviewModalOpen(true);
                    setSaveMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] disabled:opacity-40 cursor-pointer"
                >
                  Generate script
                </button>
                <label className="flex items-center gap-2 px-3 py-1.5 hover:bg-[#33363b] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showConfirmBeforeSave}
                    onChange={(e) => setShowConfirmBeforeSave(e.target.checked)}
                  />
                  <span>Show confirmation before save</span>
                </label>
              </div>
            )}
          </div>

          <button
            disabled={!hasPendingChanges}
            onClick={handleCancelChanges}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] disabled:opacity-40 cursor-pointer"
            title="Cancel pending changes"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>

          <div className="h-4 w-px bg-[#393b40] mx-1" />

          {/* Row actions */}
          <button
            onClick={handleAddRow}
            className="p-1 rounded hover:bg-[#393b40] text-emerald-400 cursor-pointer"
            title="Add row"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={sortedSelectedRows.length === 0 && !selectedCell}
            onClick={() =>
              handleDuplicateRows(
                sortedSelectedRows.length > 0
                  ? sortedSelectedRows
                  : selectedCell
                  ? [selectedCell.rowIndex]
                  : []
              )
            }
            className="p-1 rounded hover:bg-[#393b40] disabled:opacity-40 cursor-pointer"
            title="Duplicate selected row(s)"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={sortedSelectedRows.length === 0 && !selectedCell}
            onClick={() =>
              handleDeleteRows(
                sortedSelectedRows.length > 0
                  ? sortedSelectedRows
                  : selectedCell
                  ? [selectedCell.rowIndex]
                  : []
              )
            }
            className="p-1 rounded hover:bg-[#393b40] text-red-400 disabled:opacity-40 cursor-pointer"
            title="Delete selected row(s)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {sortedSelectedRows.length > 0 && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#3574f0]/20 text-[#6cb6ff] text-[11px] font-medium">
              {sortedSelectedRows.length} selected
            </span>
          )}
        </div>

        {/* Center Record Status & Batch Size */}
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          <span className="text-[#dfe1e5] font-mono text-[11px]">
            {result ? (
              <>
                <span className="text-[#8c919b]">Loaded </span>
                <span className="font-semibold">{baseRows.length.toLocaleString()}</span>
                {totalCount !== null && (
                  <>
                    <span className="text-[#8c919b]"> / </span>
                    <span className="font-semibold">{totalCount.toLocaleString()}</span>
                  </>
                )}
                <span className="text-[#8c919b]">
                  {" "}
                  records ({result.durationMs} ms)
                </span>
              </>
            ) : (
              "—"
            )}
          </span>

          {loadingMore && (
            <span className="text-[#6cb6ff] text-[11px]">Loading more...</span>
          )}

          <div className="flex items-center gap-1 ml-1">
            <span className="text-[#8c919b] text-[11px]">Batch:</span>
            <input
              type="number"
              min={1}
              max={1000}
              value={pageSize}
              onChange={(e) => {
                const n = Math.max(1, Math.min(1000, Number(e.target.value) || 50));
                setPageSize(n);
              }}
              className="w-14 px-1.5 py-0.5 rounded bg-[#1e1f22] border border-[#393b40] text-center font-mono text-xs outline-none focus:border-[#3574f0]"
              title="Batch size (rows per load)"
            />
          </div>
        </div>

        {/* Right Export */}
        <div className="relative shrink-0 whitespace-nowrap">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setExportMenuOpen((o) => !o);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export data</span>
            <ChevronDown className="w-3 h-3" />
          </button>
          {exportMenuOpen && (
            <div className="absolute bottom-full right-0 mb-1 w-48 bg-[#2b2d30] border border-[#393b40] rounded shadow-xl py-1 z-50">
              <button
                onClick={() => {
                  setExportMenuOpen(false);
                  setChartModalOpen(true);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer flex items-center gap-2 font-medium text-sky-300 hover:text-white"
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>Chart &amp; Pivot Studio...</span>
              </button>
              <button
                onClick={() => {
                  setExportMenuOpen(false);
                  setExcelModalOpen(true);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer flex items-center gap-2 font-medium text-emerald-300 hover:text-white"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Export as Excel (.xlsx)...</span>
              </button>
              <div className="my-1 border-t border-[#393b40]" />
              {(
                [
                  { fmt: "html", label: "Export as HTML", ext: "html", mime: "text/html;charset=utf-8;" },
                  { fmt: "csv", label: "Export as CSV", ext: "csv", mime: "text/csv" },
                  { fmt: "json", label: "Export as JSON", ext: "json", mime: "application/json" },
                  { fmt: "sql", label: "Export as SQL", ext: "sql", mime: "text/sql" },
                ] as const
              ).map((item) => (
                <button
                  key={item.fmt}
                  onClick={() => {
                    setExportMenuOpen(false);
                    const out = formatRowsAs(item.fmt, tableName, columns, baseRows);
                    downloadFile(`${tableName}.${item.ext}`, out, item.mime);
                  }}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Column Header Dropdown Menu */}
      {headerMenu && (() => {
        const pos =
          headerMenuPos ??
          computeFloatingMenuPosition(
            headerMenu,
            HEADER_MENU_FALLBACK_WIDTH,
            HEADER_MENU_FALLBACK_HEIGHT,
            window.innerWidth,
            window.innerHeight
          );
        return (
        <div
          ref={headerMenuRef}
          style={{ left: pos.left, top: pos.top }}
          className="fixed w-56 max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] overflow-y-auto bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 text-xs z-50"
        >
          <button
            onClick={() => {
              setSortCol(headerMenu.colName);
              setSortDir("ASC");
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer truncate"
          >
            Order by {headerMenu.colName} ASC
          </button>
          <button
            onClick={() => {
              setSortCol(headerMenu.colName);
              setSortDir("DESC");
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer truncate"
          >
            Order by {headerMenu.colName} DESC
          </button>
          <div className="my-1 border-t border-[#393b40]" />
          <button
            onClick={() => openFilterModal(headerMenu.colName)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer"
          >
            Filter by value
          </button>
          <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-[#8c919b] flex items-center justify-between gap-2">
            <span>Cell value</span>
            {!selectedCell && <span className="normal-case text-[9px] text-[#6c7079]">none</span>}
          </div>
          {(["=", "<>", ">", "<", "LIKE"] as const).map((op) => {
            const isNullVal = selectedCell !== null && selectedValue === null;
            const disabled = !selectedCell || (isNullVal && op !== "=" && op !== "<>");
            const label = !selectedCell
              ? `${headerMenu.colName} ${op} ...`
              : isNullVal
              ? op === "="
                ? `${headerMenu.colName} IS NULL`
                : op === "<>"
                ? `${headerMenu.colName} IS NOT NULL`
                : `${headerMenu.colName} ${op} NULL`
              : `${headerMenu.colName} ${op} ${formatFilterPreview(selectedValue)}`;
            return (
              <button
                key={`cell-${op}`}
                disabled={disabled}
                onClick={() => applyQuickFilter(headerMenu.colName, op, selectedValue)}
                className="w-full text-left pl-5 pr-3 py-1 hover:bg-[#3574f0] disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer font-mono truncate"
                title={label}
              >
                {label}
              </button>
            );
          })}
          <div className="my-1 border-t border-[#393b40]" />
          <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-[#8c919b] flex items-center justify-between gap-2">
            <span>Clipboard</span>
            {clipboardFilterText === null && (
              <span className="normal-case text-[9px] text-[#6c7079]">empty</span>
            )}
          </div>
          {(["=", "<>", ">", "<", "LIKE"] as const).map((op) => {
            const disabled = clipboardFilterText === null;
            const label = disabled
              ? `${headerMenu.colName} ${op} ...`
              : `${headerMenu.colName} ${op} ${formatFilterPreview(clipboardFilterText)}`;
            return (
              <button
                key={`clip-${op}`}
                disabled={disabled}
                onClick={() => applyClipboardFilter(headerMenu.colName, op)}
                className="w-full text-left pl-5 pr-3 py-1 hover:bg-[#3574f0] disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer font-mono truncate"
                title={label}
              >
                {label}
              </button>
            );
          })}
          <button
            onClick={() => {
              setShowFilterPanel(true);
              setWhereInput(`"${headerMenu.colName}" `);
              setTimeout(() => whereInputRef.current?.focus(), 0);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer"
          >
            Custom...
          </button>
          <div className="my-1 border-t border-[#393b40]" />
          <button
            onClick={() => {
              setWhereInput("");
              setAppliedWhere("");
              setSortCol(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] text-red-300 cursor-pointer"
          >
            Remove all filters/orderings
          </button>
        </div>
        );
      })()}

      {/* Right-Click Cell Context Menu */}
      {contextMenu && (() => {
        const pos =
          contextMenuPos ?? {
            ...computeFloatingMenuPosition(
              contextMenu,
              CONTEXT_MENU_FALLBACK_WIDTH,
              CONTEXT_MENU_FALLBACK_HEIGHT,
              window.innerWidth,
              window.innerHeight
            ),
            submenuLeft:
              contextMenu.x + CONTEXT_MENU_FALLBACK_WIDTH + CONTEXT_SUBMENU_MAX_WIDTH >
              window.innerWidth - VIEWPORT_MENU_PADDING,
            submenuUp:
              contextMenu.y + CONTEXT_MENU_FALLBACK_HEIGHT + 120 >
              window.innerHeight - VIEWPORT_MENU_PADDING,
          };
        const submenuPositionClass = `${pos.submenuLeft ? "right-full" : "left-full"} ${
          pos.submenuUp ? "bottom-0" : "top-0"
        }`;
        return (
        <div
          ref={contextMenuRef}
          style={{ left: pos.left, top: pos.top }}
          className="fixed w-52 max-w-[calc(100vw-16px)] bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 text-xs z-50"
        >
          <button
            onClick={() => {
              const v = getCellValue(contextMenu.rowIndex, contextMenu.colIndex);
              navigator.clipboard.writeText(v === null ? "" : String(v));
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer"
          >
            Copy
          </button>

          {/* Advanced Copy > */}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("advancedCopy")}
          >
            <div className="flex items-center justify-between px-3 py-1.5 hover:bg-[#3574f0] cursor-default">
              <span>Advanced Copy</span>
              <ChevronRight className="w-3 h-3" />
            </div>
            {activeSubmenu === "advancedCopy" && (
              <div className={`absolute ${submenuPositionClass} w-36 bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 z-50`}>
                {(["csv", "json", "sql", "markdown", "html", "xml", "txt"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => {
                      const targetRows =
                        sortedSelectedRows.length > 0
                          ? sortedSelectedRows
                          : [contextMenu.rowIndex];
                      const rowsVals = targetRows.map((rIdx) =>
                        columns.map((_, ci) => getCellValue(rIdx, ci))
                      );
                      navigator.clipboard.writeText(
                        formatRowsAs(fmt, tableName, columns, rowsVals)
                      );
                    }}
                    className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer uppercase text-[11px]"
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Filter > */}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("filter")}
          >
            <div className="flex items-center justify-between px-3 py-1.5 hover:bg-[#3574f0] cursor-default">
              <span>Filter</span>
              <ChevronRight className="w-3 h-3" />
            </div>
            {activeSubmenu === "filter" && (
              <div className={`absolute ${submenuPositionClass} w-48 bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 z-50`}>
                {(["=", "<>", ">", "<", "LIKE"] as const).map((op) => (
                  <button
                    key={op}
                    onClick={() => {
                      const col = columns[contextMenu.colIndex];
                      if (!col) return;
                      const v = getCellValue(contextMenu.rowIndex, contextMenu.colIndex);
                      applyQuickFilter(col.name, op, v);
                    }}
                    className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer font-mono"
                  >
                    Cell value {op}
                  </button>
                ))}
                <div className="my-1 border-t border-[#393b40]" />
                {(["=", "<>", ">", "<", "LIKE"] as const).map((op) => (
                  <button
                    key={`ctx-clip-${op}`}
                    disabled={clipboardFilterText === null}
                    onClick={() => {
                      const col = columns[contextMenu.colIndex];
                      if (!col) return;
                      applyClipboardFilter(col.name, op);
                    }}
                    className="w-full text-left px-3 py-1 hover:bg-[#3574f0] disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed cursor-pointer font-mono truncate"
                    title={
                      clipboardFilterText !== null
                        ? `Clipboard ${op} ${formatFilterPreview(clipboardFilterText)}`
                        : "Clipboard is empty"
                    }
                  >
                    Clipboard {op}
                  </button>
                ))}
                <div className="my-1 border-t border-[#393b40]" />
                <button
                  onClick={() => {
                    const col = columns[contextMenu.colIndex];
                    if (col) openFilterModal(col.name);
                  }}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  Filter by value...
                </button>
                <button
                  onClick={() => {
                    setWhereInput("");
                    setAppliedWhere("");
                    setSortCol(null);
                  }}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] text-red-300 cursor-pointer"
                >
                  Remove all filters/orderings
                </button>
              </div>
            )}
          </div>

          {/* Edit > */}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("edit")}
          >
            <div className="flex items-center justify-between px-3 py-1.5 hover:bg-[#3574f0] cursor-default">
              <span>Edit</span>
              <ChevronRight className="w-3 h-3" />
            </div>
            {activeSubmenu === "edit" && (
              <div className={`absolute ${submenuPositionClass} w-48 bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 z-50`}>
                <button
                  onClick={() => startEditing(contextMenu.rowIndex, contextMenu.colIndex)}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  Edit cell
                </button>
                <button
                  onClick={handleAddRow}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  Add row
                </button>
                <button
                  onClick={() =>
                    handleDuplicateRows(
                      sortedSelectedRows.length > 0
                        ? sortedSelectedRows
                        : [contextMenu.rowIndex]
                    )
                  }
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  Duplicate {sortedSelectedRows.length > 1 ? `${sortedSelectedRows.length} rows` : "row"}
                </button>
                <button
                  onClick={() =>
                    handleDeleteRows(
                      sortedSelectedRows.length > 0
                        ? sortedSelectedRows
                        : [contextMenu.rowIndex]
                    )
                  }
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] text-red-300 cursor-pointer"
                >
                  Delete {sortedSelectedRows.length > 1 ? `${sortedSelectedRows.length} rows` : "current row"}
                </button>
                <div className="my-1 border-t border-[#393b40]" />
                <button
                  disabled={contextMenu.rowIndex <= 0}
                  onClick={() =>
                    handleCopyFromAdjacentRow(contextMenu.rowIndex, contextMenu.colIndex, -1)
                  }
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] disabled:opacity-40 cursor-pointer"
                >
                  Copy from row above
                </button>
                <button
                  disabled={contextMenu.rowIndex >= totalDisplayedRows - 1}
                  onClick={() =>
                    handleCopyFromAdjacentRow(contextMenu.rowIndex, contextMenu.colIndex, 1)
                  }
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] disabled:opacity-40 cursor-pointer"
                >
                  Copy from row below
                </button>
              </div>
            )}
          </div>

          {/* Layout > */}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("layout")}
          >
            <div className="flex items-center justify-between px-3 py-1.5 hover:bg-[#3574f0] cursor-default">
              <span>Layout</span>
              <ChevronRight className="w-3 h-3" />
            </div>
            {activeSubmenu === "layout" && (
              <div className={`absolute ${submenuPositionClass} w-44 bg-[#2b2d30] border border-[#393b40] rounded shadow-2xl py-1 z-50`}>
                {(
                  [
                    { id: "record", label: "Record" },
                    { id: "grid", label: "Grid" },
                    { id: "text", label: "Text" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setViewMode(m.id)}
                    className={`w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer ${
                      viewMode === m.id ? "text-[#6cb6ff] font-semibold" : ""
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
                <div className="my-1 border-t border-[#393b40]" />
                <button
                  onClick={() => setShowFilterPanel((s) => !s)}
                  className="w-full text-left px-3 py-1 hover:bg-[#3574f0] cursor-pointer"
                >
                  {showFilterPanel ? "✓ " : ""}Show filter panel
                </button>
              </div>
            )}
          </div>

          <div className="my-1 border-t border-[#393b40]" />
          <button
            onClick={() => {
              setContextMenu(null);
              setExcelModalOpen(true);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer"
          >
            Export data (Excel / HTML)...
          </button>
          <button
            onClick={fetchData}
            className="w-full text-left px-3 py-1.5 hover:bg-[#3574f0] cursor-pointer"
          >
            Refresh
          </button>
        </div>
        );
      })()}

      {/* Filter by Value Modal */}
      {filterModalCol && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="w-[440px] max-h-[80vh] bg-[#2b2d30] border border-[#393b40] rounded-lg shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#393b40]">
              <span className="text-sm font-medium">
                Filter by value: <span className="font-mono text-[#6cb6ff]">{filterModalCol}</span>
              </span>
              <button
                onClick={() => setFilterModalCol(null)}
                className="text-[#8c919b] hover:text-[#dfe1e5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#393b40]">
              <div className="flex items-center bg-[#1e1f22] border border-[#393b40] rounded px-2 py-1">
                <Search className="w-3.5 h-3.5 text-[#8c919b] mr-1.5" />
                <input
                  value={distinctSearch}
                  onChange={(e) => setDistinctSearch(e.target.value)}
                  placeholder="Search values..."
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-auto min-h-[200px] bg-[#1e1f22]">
              {distinctLoading ? (
                <div className="p-6 text-center text-xs text-[#8c919b]">Loading distinct values...</div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-[#2b2d30] text-[#b5bac1] border-b border-[#393b40]">
                    <tr>
                      <th className="w-8 px-2 py-1.5" />
                      <th className="px-2 py-1.5 text-left">
                        Value{filterShowDistinctCount ? ` (${distinctValues.length})` : ""}
                      </th>
                      {filterShowRowCount && (
                        <th className="px-2 py-1.5 text-right w-20">Count</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {distinctValues
                      .filter((d) =>
                        !distinctSearch
                          ? true
                          : (d.value ?? "[NULL]")
                              .toLowerCase()
                              .includes(distinctSearch.toLowerCase())
                      )
                      .map((d, idx) => {
                        const key = d.value === null ? "__NULL__" : d.value;
                        const checked = selectedDistinct.has(key);
                        return (
                          <tr
                            key={`${key}-${idx}`}
                            onClick={() => {
                              setSelectedDistinct((prev) => {
                                const next = new Set(prev);
                                if (next.has(key)) next.delete(key);
                                else next.add(key);
                                return next;
                              });
                            }}
                            className="border-b border-[#2b2d30] hover:bg-[#2b2d30] cursor-pointer"
                          >
                            <td className="px-2 py-1 text-center">
                              <input type="checkbox" checked={checked} readOnly />
                            </td>
                            <td className="px-2 py-1 font-mono truncate max-w-[240px]">
                              {d.value === null ? (
                                <span className="text-[#6c7079] italic">[NULL]</span>
                              ) : (
                                d.value
                              )}
                            </td>
                            {filterShowRowCount && (
                              <td className="px-2 py-1 text-right font-mono text-[#8c919b]">
                                {d.count}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Options section */}
            <div className="px-4 py-2 border-t border-[#393b40] bg-[#25272a] flex flex-col gap-1 text-[11px] text-[#b5bac1]">
              <div className="text-[10px] uppercase tracking-wider text-[#8c919b] mb-0.5">
                Options
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filterReadFromServer}
                  onChange={(e) => setFilterReadFromServer(e.target.checked)}
                />
                <span>Read from server</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filterShowRowCount}
                  onChange={(e) => setFilterShowRowCount(e.target.checked)}
                />
                <span>Show row count</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filterShowDistinctCount}
                  onChange={(e) => setFilterShowDistinctCount(e.target.checked)}
                />
                <span>Show distinct values count</span>
              </label>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 border-t border-[#393b40]">
              <button
                onClick={() => setSelectedDistinct(new Set())}
                className="px-2.5 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
              >
                Clear All
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setFilterModalCol(null)}
                  className="px-2.5 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={applyDistinctFilter}
                  className="px-3 py-1 rounded text-xs bg-[#3574f0] hover:bg-[#2b65d9] text-white font-medium cursor-pointer"
                >
                  Apply filter criteria
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preview Changes Modal */}
      {previewModalOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="w-[620px] max-h-[75vh] bg-[#2b2d30] border border-[#393b40] rounded-lg shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#393b40]">
              <div className="flex items-center gap-2 text-sm font-medium">
                <FileCode2 className="w-4 h-4 text-[#3574f0]" />
                <span>Preview Changes ({previewSqlStatements.length} statements)</span>
              </div>
              <button
                onClick={() => setPreviewModalOpen(false)}
                className="text-[#8c919b] hover:text-[#dfe1e5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 p-4 bg-[#1e1f22] font-mono text-xs text-[#dfe1e5] overflow-auto whitespace-pre-wrap select-text min-h-[180px]">
              {previewSqlStatements.length > 0
                ? highlightPreviewSql(previewSqlStatements.join("\n"))
                : "-- No pending changes"}
            </pre>
            <div className="flex items-center justify-between px-4 py-2.5 border-t border-[#393b40]">
              <label className="flex items-center gap-2 text-xs text-[#b5bac1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useFullyQualifiedNames}
                  onChange={(e) => setUseFullyQualifiedNames(e.target.checked)}
                />
                <span>Use fully qualified names</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    navigator.clipboard.writeText(previewSqlStatements.join("\n"))
                  }
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
                <button
                  onClick={() => setPreviewModalOpen(false)}
                  className="px-2.5 py-1 rounded text-xs bg-[#1e1f22] border border-[#393b40] hover:bg-[#393b40] cursor-pointer"
                >
                  Close
                </button>
                <button
                  disabled={saving || previewSqlStatements.length === 0}
                  onClick={handleSaveChanges}
                  className="flex items-center gap-1 px-3 py-1 rounded text-xs bg-[#3574f0] hover:bg-[#2b65d9] text-white font-medium disabled:opacity-40 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{saving ? "Executing..." : "Execute"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Excel & Styled HTML Export Modal */}
      {excelModalOpen && (
        <ExcelExportModal
          isOpen={excelModalOpen}
          onClose={() => setExcelModalOpen(false)}
          defaultName={tableName}
          columns={columns}
          rows={baseRows}
        />
      )}

      {/* Pivot & Multi-Chart Studio Modal */}
      {chartModalOpen && (
        <ChartPivotModal
          isOpen={chartModalOpen}
          onClose={() => setChartModalOpen(false)}
          defaultName={tableName}
          columns={columns}
          rows={baseRows}
        />
      )}
    </div>
  );
};
