import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";

type MonacoEditor = Parameters<OnMount>[0];
type MonacoInstance = Parameters<OnMount>[1];
import {
  Play,
  FileCode2,
  AlignLeft,
  Trash2,
  Download,
  FileJson,
  AlertCircle,
  CheckCircle2,
  Clock,
  Rows3,
  Loader2,
  X,
  Columns2,
  Rows2,
  GripVertical,
  Grid,
  TableProperties,
} from "lucide-react";
import { api } from "../../api/tauri";
import type { EditorTab, QueryResult, SchemaMetadata } from "../../types";
import { useAppStore } from "../../store/useAppStore";
import { resolveTheme } from "../../themes/themeCatalog";

type ResultDock = "bottom" | "right" | "top" | "left";
const RESULT_DRAG_MIME = "application/x-ferrodb-sql-result";

interface SqlEditorTabProps {
  tab: EditorTab;
}

const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "CREATE",
  "TABLE",
  "ALTER",
  "DROP",
  "INDEX",
  "VIEW",
  "JOIN",
  "INNER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "FULL OUTER JOIN",
  "CROSS JOIN",
  "ON",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS NULL",
  "IS NOT NULL",
  "LIKE",
  "ILIKE",
  "BETWEEN",
  "GROUP BY",
  "ORDER BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "DISTINCT",
  "UNION",
  "UNION ALL",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
  "CAST",
  "EXISTS",
  "WITH",
  "EXPLAIN",
  "ANALYZE",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
];

function formatSql(input: string): string {
  if (!input.trim()) return input;
  let formatted = input.replace(/\s+/g, " ").trim();
  const majorClauses = [
    "SELECT",
    "FROM",
    "WHERE",
    "INNER JOIN",
    "LEFT JOIN",
    "RIGHT JOIN",
    "FULL OUTER JOIN",
    "CROSS JOIN",
    "JOIN",
    "GROUP BY",
    "HAVING",
    "ORDER BY",
    "LIMIT",
    "OFFSET",
    "UNION ALL",
    "UNION",
    "VALUES",
    "SET",
  ];
  for (const clause of majorClauses) {
    const regex = new RegExp(`\\b${clause}\\b`, "gi");
    formatted = formatted.replace(regex, `\n${clause}`);
  }
  return formatted.replace(/^\n+/, "").trim() + "\n";
}

function splitStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const SqlEditorTab: React.FC<SqlEditorTabProps> = ({ tab }) => {
  const themeId = useAppStore((s) => s.themeId);
  const customThemes = useAppStore((s) => s.customThemes);
  const monacoTheme = resolveTheme(themeId, customThemes).isLight
    ? "vs"
    : "vs-dark";
  const [sql, setSql] = useState<string>(
    tab.sqlContent ?? "-- Write your SQL query here\nSELECT 1;\n"
  );
  const [result, setResult] = useState<QueryResult | null>(null);
  const [scriptSummary, setScriptSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [editorSizePct, setEditorSizePct] = useState<number>(52);
  const [resultDock, setResultDock] = useState<ResultDock>("bottom");
  const [isDraggingResult, setIsDraggingResult] = useState(false);
  const [resultDropPreview, setResultDropPreview] = useState<ResultDock | null>(
    null
  );
  const [resultViewMode, setResultViewMode] = useState<"grid" | "record">("grid");
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [selectionAnchorRow, setSelectionAnchorRow] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<MonacoInstance | null>(null);
  const completionDisposableRef = useRef<{ dispose: () => void } | null>(null);
  const schemaRef = useRef<SchemaMetadata | null>(null);
  const isDraggingRef = useRef(false);

  // Fetch schema metadata for schema-aware autocomplete
  useEffect(() => {
    let active = true;
    api
      .getSchemaMetadata(tab.connectionId)
      .then((meta) => {
        if (active) {
          schemaRef.current = meta;
        }
      })
      .catch(() => {
        // Ignore metadata fetch errors; SQL keywords still autocomplete
      });
    return () => {
      active = false;
    };
  }, [tab.connectionId]);

  // Cleanup Monaco completion provider on unmount
  useEffect(() => {
    return () => {
      completionDisposableRef.current?.dispose();
      completionDisposableRef.current = null;
    };
  }, []);

  const getStatementToExecute = useCallback((): string => {
    const editor = editorRef.current;
    if (!editor) return sql.trim();

    const selection = editor.getSelection();
    const model = editor.getModel();
    if (selection && model && !selection.isEmpty()) {
      return model.getValueInRange(selection).trim();
    }

    const fullText = model ? model.getValue() : sql;
    const position = editor.getPosition();
    if (!model || !position) return fullText.trim();

    // Find statement surrounding cursor separated by ';'
    const offset = model.getOffsetAt(position);
    const before = fullText.slice(0, offset);
    const after = fullText.slice(offset);
    const startIdx = before.lastIndexOf(";") + 1;
    const nextSemi = after.indexOf(";");
    const endIdx = nextSemi === -1 ? fullText.length : offset + nextSemi;
    const stmt = fullText.slice(startIdx, endIdx).trim();
    return stmt || fullText.trim();
  }, [sql]);

  const executeStatement = useCallback(async () => {
    const statement = getStatementToExecute();
    if (!statement) {
      setError("No SQL statement to execute.");
      return;
    }
    setIsExecuting(true);
    setError(null);
    setScriptSummary(null);
    try {
      const res = await api.executeSql(tab.connectionId, statement);
      setResult(res);
      setSelectedRows(new Set());
      setSelectionAnchorRow(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExecuting(false);
    }
  }, [getStatementToExecute, tab.connectionId]);

  const executeScript = useCallback(async () => {
    const fullText = editorRef.current?.getModel()?.getValue() ?? sql;
    const statements = splitStatements(fullText);
    if (statements.length === 0) {
      setError("No SQL statements to execute.");
      return;
    }
    setIsExecuting(true);
    setError(null);
    setScriptSummary(null);

    let lastResult: QueryResult | null = null;
    let totalDuration = 0;
    let executedCount = 0;

    try {
      for (const stmt of statements) {
        const res = await api.executeSql(tab.connectionId, stmt);
        lastResult = res;
        totalDuration += res.durationMs;
        executedCount += 1;
      }
      if (lastResult) {
        setResult(lastResult);
        setSelectedRows(new Set());
        setSelectionAnchorRow(null);
      }
      setScriptSummary(
        `Executed ${executedCount} statement${executedCount === 1 ? "" : "s"} in ${totalDuration} ms`
      );
    } catch (err) {
      setError(
        `Failed at statement #${executedCount + 1}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setIsExecuting(false);
    }
  }, [sql, tab.connectionId]);

  // Keep latest executeStatement ref for Monaco keybinding
  const executeStatementRef = useRef(executeStatement);
  useEffect(() => {
    executeStatementRef.current = executeStatement;
  }, [executeStatement]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Register Cmd/Ctrl + Enter to execute statement
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      void executeStatementRef.current();
    });

    // Register schema-aware SQL completion provider
    completionDisposableRef.current?.dispose();
    completionDisposableRef.current =
      monaco.languages.registerCompletionItemProvider("sql", {
        provideCompletionItems: (model: any, position: any) => {
          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn,
          };

          const suggestions: Array<{
            label: string;
            kind: number;
            insertText: string;
            detail: string;
            range: typeof range;
          }> = [];

          for (const kw of SQL_KEYWORDS) {
            suggestions.push({
              label: kw,
              kind: monaco.languages.CompletionItemKind.Keyword,
              insertText: kw,
              detail: "SQL Keyword",
              range,
            });
          }

          const schema = schemaRef.current;
          if (schema) {
            for (const table of schema.tables) {
              suggestions.push({
                label: table,
                kind: monaco.languages.CompletionItemKind.Class,
                insertText: table,
                detail: `Table (${schema.databaseName})`,
                range,
              });
            }
            for (const view of schema.views) {
              suggestions.push({
                label: view,
                kind: monaco.languages.CompletionItemKind.Interface,
                insertText: view,
                detail: `View (${schema.databaseName})`,
                range,
              });
            }
            for (const seq of schema.sequences) {
              suggestions.push({
                label: seq.name,
                kind: monaco.languages.CompletionItemKind.Constant,
                insertText: seq.name,
                detail: "Sequence",
                range,
              });
            }
          }

          return { suggestions };
        },
      });
  };

  const handleFormat = () => {
    const current = editorRef.current?.getModel()?.getValue() ?? sql;
    const formatted = formatSql(current);
    setSql(formatted);
    editorRef.current?.setValue(formatted);
  };

  const handleClear = () => {
    setSql("");
    editorRef.current?.setValue("");
    setError(null);
    setScriptSummary(null);
  };

  const handleExportCsv = () => {
    if (!result) return;
    const escapeCsv = (val: string | number | boolean | null) => {
      if (val === null || val === undefined) return "";
      const str = String(val);
      if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const header = result.columns.map((c) => escapeCsv(c.name)).join(",");
    const lines = result.rows.map((row) => row.map(escapeCsv).join(","));
    downloadBlob([header, ...lines].join("\n"), `${tab.title || "query"}.csv`, "text/csv;charset=utf-8;");
  };

  const handleExportJson = () => {
    if (!result) return;
    const objects = result.rows.map((row) => {
      const obj: Record<string, string | number | boolean | null> = {};
      result.columns.forEach((col, idx) => {
        obj[col.name] = row[idx] ?? null;
      });
      return obj;
    });
    downloadBlob(
      JSON.stringify(objects, null, 2),
      `${tab.title || "query"}.json`,
      "application/json;charset=utf-8;"
    );
  };

  const isHorizontalDock = resultDock === "left" || resultDock === "right";
  const resultsFirst = resultDock === "top" || resultDock === "left";

  // Split resize handlers (works for both horizontal & vertical docks)
  const handleDividerMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    document.body.style.cursor = isHorizontalDock ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rawPct = isHorizontalDock
        ? ((moveEvent.clientX - rect.left) / rect.width) * 100
        : ((moveEvent.clientY - rect.top) / rect.height) * 100;
      const editorPct = resultsFirst ? 100 - rawPct : rawPct;
      setEditorSizePct(Math.max(20, Math.min(82, editorPct)));
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const isResultDrag = (e: React.DragEvent) =>
    isDraggingResult ||
    Array.from(e.dataTransfer.types).includes(RESULT_DRAG_MIME);

  const handleContainerDragOver = (e: React.DragEvent) => {
    if (!isResultDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const dists: Array<[ResultDock, number]> = [
      ["left", x],
      ["right", 1 - x],
      ["top", y],
      ["bottom", 1 - y],
    ];
    dists.sort((a, b) => a[1] - b[1]);
    const nextDock = dists[0][0];
    if (nextDock !== resultDropPreview) {
      setResultDropPreview(nextDock);
    }
  };

  const handleContainerDragLeave = (e: React.DragEvent) => {
    if (!isResultDrag(e)) return;
    if (!containerRef.current?.contains(e.relatedTarget as Node)) {
      setResultDropPreview(null);
    }
  };

  const handleContainerDrop = (e: React.DragEvent) => {
    if (!isResultDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (resultDropPreview) {
      setResultDock(resultDropPreview);
    }
    setResultDropPreview(null);
    setIsDraggingResult(false);
  };

  const editorPane = (
    <div
      className={`flex min-h-0 min-w-0 ${
        isHorizontalDock
          ? "h-full"
          : "w-full"
      }`}
      style={
        isHorizontalDock
          ? { width: `${editorSizePct}%`, flexShrink: 0 }
          : { height: `${editorSizePct}%`, flexShrink: 0 }
      }
    >
      {/* Left Vertical Editor Toolbar (DBeaver style) */}
      <div className="flex flex-col items-center gap-1 w-9 py-2 bg-[#2b2d30] border-r border-[#393b40] shrink-0">
        <button
          type="button"
          onClick={() => void executeStatement()}
          disabled={isExecuting}
          title="Execute SQL Statement (Cmd/Ctrl+Enter)"
          className="flex items-center justify-center w-7 h-7 rounded hover:bg-[#393b40] text-[#59a869] disabled:opacity-40 transition-colors"
        >
          {isExecuting ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#3574f0]" />
          ) : (
            <Play className="w-4 h-4 fill-current" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void executeScript()}
          disabled={isExecuting}
          title="Execute SQL Script (all statements)"
          className="flex items-center justify-center w-7 h-7 rounded hover:bg-[#393b40] text-[#3574f0] disabled:opacity-40 transition-colors"
        >
          <FileCode2 className="w-4 h-4" />
        </button>

        <div className="w-5 h-px bg-[#393b40] my-1" />

        <button
          type="button"
          onClick={handleFormat}
          title="Format SQL"
          className="flex items-center justify-center w-7 h-7 rounded hover:bg-[#393b40] text-[#bcbec4] hover:text-[#dfe1e5] transition-colors"
        >
          <AlignLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleClear}
          title="Clear Editor"
          className="flex items-center justify-center w-7 h-7 rounded hover:bg-[#393b40] text-[#bcbec4] hover:text-[#f75464] transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Monaco SQL Editor */}
      <div className="flex-1 min-w-0 h-full bg-[#1e1f22]">
        <Editor
          height="100%"
          defaultLanguage="sql"
          theme={monacoTheme}
          value={sql}
          onChange={(val) => setSql(val ?? "")}
          onMount={handleEditorMount}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily:
              "JetBrains Mono, Menlo, Monaco, Consolas, 'Courier New', monospace",
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            wordWrap: "off",
            renderLineHighlight: "line",
            padding: { top: 8, bottom: 8 },
          }}
        />
      </div>
    </div>
  );

  const handleResultRowClick = useCallback(
    (rowIdx: number, e: React.MouseEvent) => {
      const isShift = e.shiftKey;
      const isMod = e.metaKey || e.ctrlKey;
      if (isShift) {
        e.preventDefault();
        const anchor = selectionAnchorRow ?? rowIdx;
        const start = Math.min(anchor, rowIdx);
        const end = Math.max(anchor, rowIdx);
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
          if (next.has(rowIdx)) next.delete(rowIdx);
          else next.add(rowIdx);
          return next;
        });
        setSelectionAnchorRow(rowIdx);
      } else {
        setSelectedRows(new Set([rowIdx]));
        setSelectionAnchorRow(rowIdx);
      }
    },
    [selectionAnchorRow]
  );

  const sortedSelectedRows = useMemo(() => {
    const total = result?.rows.length ?? 0;
    return Array.from(selectedRows)
      .filter((r) => r >= 0 && r < total)
      .sort((a, b) => a - b);
  }, [selectedRows, result]);

  const recordRowIndices = useMemo(() => {
    if (sortedSelectedRows.length > 0) return sortedSelectedRows;
    if (result && result.rows.length > 0) return [0];
    return [];
  }, [sortedSelectedRows, result]);

  const resultsPane = (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (!result || result.columns.length === 0) return;
        if (e.key === "Tab") {
          e.preventDefault();
          setResultViewMode((m) => (m === "record" ? "grid" : "record"));
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a" && resultViewMode === "grid") {
          e.preventDefault();
          setSelectedRows(new Set(Array.from({ length: result.rows.length }, (_, i) => i)));
        }
      }}
      className="flex flex-col flex-1 min-h-0 min-w-0 bg-[#1e1f22] outline-none"
    >
      {/* Results Toolbar (draggable to dock Left/Right/Top/Bottom) */}
      <div
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData(RESULT_DRAG_MIME, tab.id);
          e.dataTransfer.effectAllowed = "move";
          setIsDraggingResult(true);
        }}
        onDragEnd={() => {
          setIsDraggingResult(false);
          setResultDropPreview(null);
        }}
        title="Drag to dock Results panel Left, Right, Top, or Bottom"
        className="flex items-center justify-between px-2.5 py-1.5 bg-[#2b2d30] border-b border-[#393b40] text-xs shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex items-center gap-1 font-medium text-[#dfe1e5] shrink-0">
            <GripVertical className="w-3.5 h-3.5 text-[#6f737a]" />
            Results
          </span>
          {result && (
            <>
              <span className="flex items-center gap-1 text-[#9da0a8] shrink-0">
                <Rows3 className="w-3.5 h-3.5 text-[#3574f0]" />
                {result.columns.length > 0
                  ? `${result.rowCount} row${result.rowCount === 1 ? "" : "s"}`
                  : `${result.affectedRows ?? 0} affected`}
              </span>
              <span className="flex items-center gap-1 text-[#9da0a8] shrink-0">
                <Clock className="w-3.5 h-3.5 text-[#59a869]" />
                {result.durationMs} ms
              </span>
              {sortedSelectedRows.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#3574f0]/20 text-[#6cb6ff] text-[11px] font-medium shrink-0">
                  {sortedSelectedRows.length} selected
                </span>
              )}
            </>
          )}
          {scriptSummary && (
            <span className="flex items-center gap-1 text-[#59a869] truncate">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{scriptSummary}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Grid / Column Record View Toggle */}
          {result && result.columns.length > 0 && (
            <div className="flex items-center rounded bg-[#1e1f22] border border-[#393b40] p-0.5">
              <button
                type="button"
                onClick={() => setResultViewMode("grid")}
                title="Grid view (Tab)"
                className={`p-1 rounded transition-colors cursor-pointer ${
                  resultViewMode === "grid"
                    ? "bg-[#3574f0] text-white"
                    : "text-[#9da0a8] hover:text-[#dfe1e5]"
                }`}
              >
                <Grid className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setResultViewMode("record")}
                title="Column / Record view (Tab)"
                className={`p-1 rounded transition-colors cursor-pointer ${
                  resultViewMode === "record"
                    ? "bg-[#3574f0] text-white"
                    : "text-[#9da0a8] hover:text-[#dfe1e5]"
                }`}
              >
                <TableProperties className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Quick Dock Layout Toggle */}
          <div className="flex items-center rounded bg-[#1e1f22] border border-[#393b40] p-0.5">
            <button
              type="button"
              onClick={() => setResultDock("bottom")}
              title="Split Vertically (Results on Bottom)"
              className={`p-1 rounded transition-colors ${
                !isHorizontalDock
                  ? "bg-[#3574f0] text-white"
                  : "text-[#9da0a8] hover:text-[#dfe1e5]"
              }`}
            >
              <Rows2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setResultDock("right")}
              title="Split Horizontally (Results on Right)"
              className={`p-1 rounded transition-colors ${
                isHorizontalDock
                  ? "bg-[#3574f0] text-white"
                  : "text-[#9da0a8] hover:text-[#dfe1e5]"
              }`}
            >
              <Columns2 className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!result || result.columns.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-[#3574f0] disabled:opacity-40 transition-colors"
            title="Export results to CSV"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!result || result.columns.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-[#3574f0] disabled:opacity-40 transition-colors"
            title="Export results to JSON"
          >
            <FileJson className="w-3.5 h-3.5" />
            JSON
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-start justify-between gap-2 px-3 py-2 bg-[#402529] border-b border-[#f75464]/50 text-[#f75464] text-xs select-text shrink-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <pre className="whitespace-pre-wrap font-mono break-words">{error}</pre>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-0.5 rounded hover:bg-[#f75464]/20 shrink-0"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Result Table / Empty State */}
      <div className="flex-1 overflow-auto select-text">
        {isExecuting ? (
          <div className="flex items-center justify-center h-full gap-2 text-xs text-[#9da0a8]">
            <Loader2 className="w-4 h-4 animate-spin text-[#3574f0]" />
            Executing query...
          </div>
        ) : !result ? (
          <div className="flex flex-col items-center justify-center h-full text-xs text-[#6f737a] gap-1">
            <span>No results yet.</span>
            <span>
              Press{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] text-[#dfe1e5] font-mono text-[11px]">
                Cmd/Ctrl + Enter
              </kbd>{" "}
              or click Play to execute.
            </span>
          </div>
        ) : result.columns.length === 0 ? (
          <div className="flex items-center gap-2 p-4 text-xs text-[#59a869]">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              Query executed successfully. Affected rows:{" "}
              <strong>{result.affectedRows ?? 0}</strong> ({result.durationMs} ms)
            </span>
          </div>
        ) : resultViewMode === "record" ? (
          <div className="p-3 select-none">
            <div className="flex items-center justify-between mb-2 text-xs text-[#9da0a8]">
              <div className="flex items-center gap-2">
                <span className="text-[#dfe1e5] font-medium">
                  {recordRowIndices.length > 1
                    ? `Viewing ${recordRowIndices.length} selected rows by column`
                    : `Record ${(recordRowIndices[0] ?? 0) + 1} of ${result.rows.length}`}
                </span>
                <span className="text-[11px] text-[#6f737a]">
                  (Press{" "}
                  <kbd className="px-1 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] text-[#b5bac1] font-mono text-[10px]">
                    Tab
                  </kbd>{" "}
                  to return to Grid)
                </span>
              </div>
              {recordRowIndices.length <= 1 && result.rows.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={(recordRowIndices[0] ?? 0) <= 0}
                    onClick={() => {
                      const prevRow = Math.max(0, (recordRowIndices[0] ?? 0) - 1);
                      setSelectedRows(new Set([prevRow]));
                      setSelectionAnchorRow(prevRow);
                    }}
                    className="px-2 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={(recordRowIndices[0] ?? 0) >= result.rows.length - 1}
                    onClick={() => {
                      const nextRow = Math.min(result.rows.length - 1, (recordRowIndices[0] ?? 0) + 1);
                      setSelectedRows(new Set([nextRow]));
                      setSelectionAnchorRow(nextRow);
                    }}
                    className="px-2 py-0.5 rounded bg-[#2b2d30] border border-[#393b40] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
            <div className="overflow-auto border border-[#393b40] rounded">
              <table className="w-full border-collapse text-xs font-mono">
                <thead className="sticky top-0 z-10 bg-[#2b2d30] text-[#b5bac1]">
                  <tr>
                    <th className="px-3 py-1.5 text-left border-b border-r border-[#393b40] w-56 min-w-[180px] sticky left-0 bg-[#2b2d30] z-20">
                      Column
                    </th>
                    {recordRowIndices.map((rIdx) => (
                      <th
                        key={rIdx}
                        className="px-3 py-1.5 text-left border-b border-r border-[#393b40] min-w-[180px]"
                      >
                        Row #{rIdx + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.columns.map((col, colIdx) => (
                    <tr
                      key={`${col.name}-${colIdx}`}
                      className="border-b border-[#393b40]/70 hover:bg-[#2b2d30]/40"
                    >
                      <td className="px-3 py-1.5 bg-[#25272a] border-r border-[#393b40] sticky left-0 z-10">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#dfe1e5] font-semibold">{col.name}</span>
                          {col.dataType && (
                            <span className="text-[10px] font-normal text-[#6f737a]">
                              {col.dataType}
                            </span>
                          )}
                        </div>
                      </td>
                      {recordRowIndices.map((rIdx) => {
                        const cell = result.rows[rIdx]?.[colIdx];
                        const isNull = cell === null || cell === undefined;
                        return (
                          <td
                            key={rIdx}
                            className="px-3 py-1.5 border-r border-[#393b40]/70 select-text whitespace-pre-wrap break-all"
                          >
                            {isNull ? (
                              <span className="italic text-[#6f737a] bg-[#2b2d30] px-1 py-0.5 rounded text-[11px]">
                                [NULL]
                              </span>
                            ) : typeof cell === "boolean" ? (
                              <span className="text-[#cf8e6d]">{String(cell)}</span>
                            ) : typeof cell === "number" ? (
                              <span className="text-[#2aacb8]">{cell}</span>
                            ) : (
                              <span className="text-[#dfe1e5]">{String(cell)}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <table className="w-full border-collapse text-xs font-mono">
            <thead className="sticky top-0 z-10 bg-[#2b2d30]">
              <tr>
                <th className="w-10 px-2 py-1.5 text-right text-[#6f737a] font-normal border-b border-r border-[#393b40] select-none">
                  #
                </th>
                {result.columns.map((col, idx) => (
                  <th
                    key={`${col.name}-${idx}`}
                    className="px-2.5 py-1.5 text-left font-semibold text-[#dfe1e5] border-b border-r border-[#393b40] whitespace-nowrap"
                    title={col.dataType}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{col.name}</span>
                      {col.dataType && (
                        <span className="text-[10px] font-normal text-[#6f737a]">
                          {col.dataType}
                        </span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, rowIdx) => {
                const isRowSelected = selectedRows.has(rowIdx);
                return (
                  <tr
                    key={rowIdx}
                    onClick={(e) => handleResultRowClick(rowIdx, e)}
                    className={`transition-colors cursor-default select-none ${
                      isRowSelected
                        ? "bg-[#3574f0]/25 hover:bg-[#3574f0]/30"
                        : "odd:bg-[#1e1f22] even:bg-[#232529] hover:bg-[#2e436e]/40"
                    }`}
                  >
                    <td
                      className={`px-2 py-1 text-right border-b border-r border-[#393b40]/70 select-none cursor-pointer ${
                        isRowSelected
                          ? "bg-[#3574f0]/35 text-[#dfe1e5] font-semibold"
                          : "text-[#6f737a]"
                      }`}
                    >
                      {rowIdx + 1}
                    </td>
                    {result.columns.map((col, colIdx) => {
                      const cell = row[colIdx];
                      const isNull = cell === null || cell === undefined;
                      return (
                        <td
                          key={`${rowIdx}-${col.name}-${colIdx}`}
                          className="px-2.5 py-1 border-b border-r border-[#393b40]/70 whitespace-nowrap max-w-[360px] truncate"
                          title={isNull ? "NULL" : String(cell)}
                        >
                          {isNull ? (
                            <span className="italic text-[#6f737a] bg-[#2b2d30] px-1 py-0.5 rounded text-[11px]">
                              [NULL]
                            </span>
                          ) : typeof cell === "boolean" ? (
                            <span className="text-[#cf8e6d]">{String(cell)}</span>
                          ) : typeof cell === "number" ? (
                            <span className="text-[#2aacb8]">{cell}</span>
                          ) : (
                            <span className="text-[#dfe1e5]">{String(cell)}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  const dockOverlayStyle: Record<ResultDock, string> = {
    left: "left-0 top-0 bottom-0 w-1/2",
    right: "right-0 top-0 bottom-0 w-1/2",
    top: "top-0 left-0 right-0 h-1/2",
    bottom: "bottom-0 left-0 right-0 h-1/2",
  };

  const dockOverlayLabel: Record<ResultDock, string> = {
    left: "Dock Results Left",
    right: "Dock Results Right",
    top: "Dock Results Top",
    bottom: "Dock Results Bottom",
  };

  return (
    <div
      ref={containerRef}
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
      className={`relative flex h-full w-full bg-[#1e1f22] text-[#dfe1e5] select-none overflow-hidden ${
        isHorizontalDock ? "flex-row" : "flex-col"
      }`}
    >
      {resultDropPreview && (
        <div className="pointer-events-none absolute inset-0 z-30">
          <div
            className={`absolute ${dockOverlayStyle[resultDropPreview]} bg-[#3574f0]/25 border-2 border-[#3574f0] transition-all duration-75 flex items-center justify-center`}
          >
            <span className="px-2.5 py-1 rounded bg-[#1e1f22]/90 border border-[#3574f0] text-[#dfe1e5] text-xs font-medium shadow-lg">
              {dockOverlayLabel[resultDropPreview]}
            </span>
          </div>
        </div>
      )}

      {resultsFirst ? resultsPane : editorPane}

      {/* Resizable Split Divider */}
      <div
        onMouseDown={handleDividerMouseDown}
        className={`bg-[#2b2d30] hover:bg-[#3574f0] transition-colors shrink-0 ${
          isHorizontalDock
            ? "w-1.5 h-full cursor-col-resize border-x border-[#393b40]"
            : "h-1.5 w-full cursor-row-resize border-y border-[#393b40]"
        }`}
        title="Drag to resize editor and results"
      />

      {resultsFirst ? editorPane : resultsPane}
    </div>
  );
};

export default SqlEditorTab;
