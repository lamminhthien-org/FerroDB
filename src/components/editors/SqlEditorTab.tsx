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
  FileCode,
  FileSpreadsheet,
  BarChart3,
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
  Database,
  Layers,
  ChevronDown,
  Server,
  RefreshCw,
  Save,
  SaveAll,
  FolderOpen,
  Bookmark,
  BookmarkCheck,
  Highlighter,
} from "lucide-react";
import { api } from "../../api/tauri";
import type {
  EditorTab,
  QueryResult,
  SchemaMetadata,
  TableMetadata,
} from "../../types";
import { useAppStore } from "../../store/useAppStore";
import { resolveTheme } from "../../themes/themeCatalog";
import { ChooseDatabaseSchemaModal } from "../modals/ChooseDatabaseSchemaModal";
import { ExcelExportModal } from "../modals/ExcelExportModal";
import { ChartPivotModal } from "../modals/ChartPivotModal";
import { exportToHtmlFile } from "../../utils/exportData";
import {
  buildSqlCompletions,
  resolveActiveSchemaName,
} from "../../utils/sqlAutocomplete";
import {
  getMatchingWhereConditions,
  parseWhereConditions,
  type WhereCondition,
} from "../../utils/whereHighlight";

type ResultDock = "bottom" | "right" | "top" | "left";
const RESULT_DRAG_MIME = "application/x-ferrolensdb-sql-result";

interface SqlEditorTabProps {
  tab: EditorTab;
}

function getBaseConnId(connectionId: string): string {
  const idx = connectionId.indexOf("::");
  return idx === -1 ? connectionId : connectionId.slice(0, idx);
}

function getScopedDb(connectionId: string): string | null {
  const idx = connectionId.indexOf("::");
  return idx === -1 ? null : connectionId.slice(idx + 2) || null;
}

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
  const connections = useAppStore((s) => s.connections) ?? [];
  const connectedIds = useAppStore((s) => s.connectedIds) ?? [];
  const schemasMap = useAppStore((s) => s.schemas) ?? {};
  const tableMetadataCache = useAppStore((s) => s.tableMetadataCache) ?? {};
  const scriptBookmarks = useAppStore((s) => s.scriptBookmarks) ?? [];
  const connect = useAppStore((s) => s.connect);
  const setSqlTabContext = useAppStore((s) => s.setSqlTabContext);
  const refreshSchema = useAppStore((s) => s.refreshSchema);
  const updateTab = useAppStore((s) => s.updateTab);
  const saveSqlTab = useAppStore((s) => s.saveSqlTab);
  const saveSqlTabAs = useAppStore((s) => s.saveSqlTabAs);
  const openSqlFileFromDisk = useAppStore((s) => s.openSqlFileFromDisk);
  const bookmarkSqlScript = useAppStore((s) => s.bookmarkSqlScript);
  const removeScriptBookmark = useAppStore((s) => s.removeScriptBookmark);

  const monacoTheme = resolveTheme(themeId, customThemes).isLight
    ? "vs"
    : "vs-dark";
  const [sql, setSql] = useState<string>(
    tab.sqlContent ?? "-- Write your SQL query here\nSELECT 1;\n"
  );
  const [result, setResult] = useState<QueryResult | null>(
    tab.sqlResult ?? null
  );
  const [executedSql, setExecutedSql] = useState<string>(
    tab.sqlExecutedSql ?? ""
  );
  const [whereHighlightEnabled, setWhereHighlightEnabled] = useState<boolean>(true);
  const [disabledWhereIds, setDisabledWhereIds] = useState<Set<string>>(new Set());
  const [scriptSummary, setScriptSummary] = useState<string | null>(
    tab.sqlScriptSummary ?? null
  );
  const [error, setError] = useState<string | null>(tab.sqlError ?? null);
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
  const [connMenuOpen, setConnMenuOpen] = useState(false);
  const [chooseDbModalOpen, setChooseDbModalOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [isSwitchingContext, setIsSwitchingContext] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [localSchemaMeta, setLocalSchemaMeta] = useState<SchemaMetadata | null>(
    null
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const connMenuRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<MonacoInstance | null>(null);
  const completionDisposableRef = useRef<{ dispose: () => void } | null>(null);
  const schemaRef = useRef<SchemaMetadata | null>(null);
  const activeSchemaRef = useRef<string | undefined>(tab.activeSchema);
  const connectionIdRef = useRef<string>(tab.connectionId);
  const tableMetaLocalCacheRef = useRef<Map<string, TableMetadata>>(new Map());
  const tableMetaInFlightRef = useRef<Map<string, Promise<TableMetadata | null>>>(
    new Map()
  );
  const isDraggingRef = useRef(false);

  const baseConnId = getBaseConnId(tab.connectionId);
  const activeConn = connections.find((c) => c.id === baseConnId) ?? null;
  const isConnected =
    connectedIds.includes(tab.connectionId) || connectedIds.includes(baseConnId);

  const storeSchemaMeta =
    schemasMap[tab.connectionId] ?? schemasMap[baseConnId] ?? null;
  const effectiveMeta = storeSchemaMeta ?? localSchemaMeta;
  const effectiveSchema = resolveActiveSchemaName(
    effectiveMeta,
    tab.activeSchema
  );
  const effectiveDbName =
    getScopedDb(tab.connectionId) ??
    effectiveMeta?.databaseName ??
    activeConn?.database ??
    "";

  const hostLabel = activeConn?.host
    ? `${activeConn.host}${activeConn.port ? `:${activeConn.port}` : ""}`
    : activeConn?.engine === "sqlite"
    ? activeConn.database
    : "";

  const dbSchemaLabel =
    effectiveSchema && effectiveDbName
      ? `${effectiveSchema}@${effectiveDbName}`
      : effectiveDbName || "Select database";

  // Keep refs in sync for Monaco completion provider
  useEffect(() => {
    schemaRef.current = effectiveMeta;
  }, [effectiveMeta]);

  useEffect(() => {
    activeSchemaRef.current = effectiveSchema;
  }, [effectiveSchema]);

  useEffect(() => {
    connectionIdRef.current = tab.connectionId;
  }, [tab.connectionId]);

  // Seed local column cache from global store cache
  useEffect(() => {
    for (const [k, v] of Object.entries(tableMetadataCache)) {
      tableMetaLocalCacheRef.current.set(k, v);
    }
  }, [tableMetadataCache]);

  // Close connection dropdown on outside click
  useEffect(() => {
    if (!connMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (connMenuRef.current && !connMenuRef.current.contains(e.target as Node)) {
        setConnMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [connMenuOpen]);

  // Fetch schema metadata for schema-aware autocomplete whenever connection changes
  useEffect(() => {
    let active = true;
    api
      .getSchemaMetadata(tab.connectionId)
      .then((meta) => {
        if (active) {
          schemaRef.current = meta;
          setLocalSchemaMeta(meta);
        }
      })
      .catch(() => {
        // Ignore metadata fetch errors; SQL keywords still autocomplete
      });
    return () => {
      active = false;
    };
  }, [tab.connectionId]);

  const handleSelectConnection = async (targetConnId: string) => {
    setConnMenuOpen(false);
    if (getBaseConnId(tab.connectionId) === targetConnId) return;
    setIsSwitchingContext(true);
    setError(null);
    try {
      const targetAlreadyConnected = connectedIds.includes(targetConnId);
      if (!targetAlreadyConnected && connect) {
        await connect(targetConnId);
      }
      const freshState = useAppStore.getState();
      const targetMeta =
        freshState.schemas?.[targetConnId] ??
        Object.entries(freshState.schemas ?? {}).find(([k]) =>
          k.startsWith(`${targetConnId}::`)
        )?.[1];
      const nextConnId = targetMeta?.databaseName
        ? `${targetConnId}::${targetMeta.databaseName}`
        : targetConnId;
      const nextSchema = resolveActiveSchemaName(targetMeta ?? null, undefined);
      setSqlTabContext?.(tab.id, nextConnId, nextSchema);
    } finally {
      setIsSwitchingContext(false);
    }
  };

  const handleRefreshContextMetadata = async () => {
    setIsSwitchingContext(true);
    try {
      // Clear cached table columns for this connection so fresh columns are fetched
      const prefix = `${tab.connectionId}::`;
      for (const k of Array.from(tableMetaLocalCacheRef.current.keys())) {
        if (k.startsWith(prefix)) {
          tableMetaLocalCacheRef.current.delete(k);
        }
      }
      if (refreshSchema) {
        await refreshSchema(tab.connectionId);
      }
      const meta = await api.getSchemaMetadata(tab.connectionId);
      schemaRef.current = meta;
      setLocalSchemaMeta(meta);
    } catch {
      // ignore
    } finally {
      setIsSwitchingContext(false);
    }
  };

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
      const msg = "No SQL statement to execute.";
      setError(msg);
      updateTab?.(tab.id, { sqlError: msg });
      return;
    }
    setIsExecuting(true);
    setError(null);
    setScriptSummary(null);
    updateTab?.(tab.id, { sqlError: null, sqlScriptSummary: null });
    try {
      const res = tab.activeSchema
        ? await api.executeSql(tab.connectionId, statement, tab.activeSchema)
        : await api.executeSql(tab.connectionId, statement);
      setResult(res);
      setExecutedSql(statement);
      setDisabledWhereIds(new Set());
      setSelectedRows(new Set());
      setSelectionAnchorRow(null);
      updateTab?.(tab.id, {
        sqlResult: res,
        sqlExecutedSql: statement,
        sqlError: null,
        sqlScriptSummary: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      updateTab?.(tab.id, { sqlError: msg });
    } finally {
      setIsExecuting(false);
    }
  }, [getStatementToExecute, tab.id, tab.connectionId, tab.activeSchema, updateTab]);

  const executeScript = useCallback(async () => {
    const fullText = editorRef.current?.getModel()?.getValue() ?? sql;
    const statements = splitStatements(fullText);
    if (statements.length === 0) {
      const msg = "No SQL statements to execute.";
      setError(msg);
      updateTab?.(tab.id, { sqlError: msg });
      return;
    }
    setIsExecuting(true);
    setError(null);
    setScriptSummary(null);
    updateTab?.(tab.id, { sqlError: null, sqlScriptSummary: null });

    let lastResult: QueryResult | null = null;
    let lastStatement = "";
    let totalDuration = 0;
    let executedCount = 0;

    try {
      for (const stmt of statements) {
        const res = tab.activeSchema
          ? await api.executeSql(tab.connectionId, stmt, tab.activeSchema)
          : await api.executeSql(tab.connectionId, stmt);
        lastResult = res;
        lastStatement = stmt;
        totalDuration += res.durationMs;
        executedCount += 1;
      }
      const summary = `Executed ${executedCount} statement${executedCount === 1 ? "" : "s"} in ${totalDuration} ms`;
      if (lastResult) {
        setResult(lastResult);
        setExecutedSql(lastStatement);
        setDisabledWhereIds(new Set());
        setSelectedRows(new Set());
        setSelectionAnchorRow(null);
      }
      setScriptSummary(summary);
      updateTab?.(tab.id, {
        ...(lastResult
          ? { sqlResult: lastResult, sqlExecutedSql: lastStatement }
          : {}),
        sqlScriptSummary: summary,
        sqlError: null,
      });
    } catch (err) {
      const msg = `Failed at statement #${executedCount + 1}: ${
        err instanceof Error ? err.message : String(err)
      }`;
      setError(msg);
      updateTab?.(tab.id, { sqlError: msg });
    } finally {
      setIsExecuting(false);
    }
  }, [sql, tab.id, tab.connectionId, tab.activeSchema, updateTab]);

  // Keep latest executeStatement ref for Monaco keybinding
  const executeStatementRef = useRef(executeStatement);
  useEffect(() => {
    executeStatementRef.current = executeStatement;
  }, [executeStatement]);

  const existingBookmark = useMemo(() => {
    if (!tab.filePath) return null;
    return (
      scriptBookmarks.find(
        (b) =>
          b.filePath === tab.filePath &&
          b.connectionId === baseConnId &&
          b.databaseName === effectiveDbName
      ) ?? null
    );
  }, [scriptBookmarks, tab.filePath, baseConnId, effectiveDbName]);

  const handleSave = useCallback(async () => {
    if (!saveSqlTab) return;
    setIsSaving(true);
    try {
      const currentSql = editorRef.current?.getModel()?.getValue() ?? sql;
      await saveSqlTab(tab.id, currentSql);
    } finally {
      setIsSaving(false);
    }
  }, [saveSqlTab, sql, tab.id]);

  const handleSaveAs = useCallback(async () => {
    if (!saveSqlTabAs) return;
    setIsSaving(true);
    try {
      const currentSql = editorRef.current?.getModel()?.getValue() ?? sql;
      await saveSqlTabAs(tab.id, currentSql);
    } finally {
      setIsSaving(false);
    }
  }, [saveSqlTabAs, sql, tab.id]);

  const handleToggleBookmark = useCallback(async () => {
    if (existingBookmark) {
      await removeScriptBookmark?.(existingBookmark.id);
      return;
    }
    if (!bookmarkSqlScript) return;
    const currentSql = editorRef.current?.getModel()?.getValue() ?? sql;
    await bookmarkSqlScript({
      tabId: tab.id,
      name: tab.title,
      filePath: tab.filePath,
      content: currentSql,
      connectionId: baseConnId,
      databaseName: effectiveDbName,
    });
  }, [
    existingBookmark,
    removeScriptBookmark,
    bookmarkSqlScript,
    sql,
    tab.id,
    tab.title,
    tab.filePath,
    baseConnId,
    effectiveDbName,
  ]);

  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  }, [handleSave]);

  const handleSaveAsRef = useRef(handleSaveAs);
  useEffect(() => {
    handleSaveAsRef.current = handleSaveAs;
  }, [handleSaveAs]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Register Cmd/Ctrl + Enter to execute statement
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      void executeStatementRef.current();
    });

    // Register Cmd/Ctrl + S to save script
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void handleSaveRef.current();
    });

    // Register Cmd/Ctrl + Shift + S to save script as
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS,
      () => {
        void handleSaveAsRef.current();
      }
    );

    // Register schema- and column-aware SQL completion provider scoped to this editor model
    completionDisposableRef.current?.dispose();
    completionDisposableRef.current =
      monaco.languages.registerCompletionItemProvider("sql", {
        triggerCharacters: ["."],
        provideCompletionItems: async (model: any, position: any) => {
          // Only provide suggestions for this tab's own Monaco model
          if (model !== editor.getModel()) {
            return { suggestions: [] };
          }

          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn,
          };

          const fullSql: string = model.getValue();
          const cursorOffset: number = model.getOffsetAt(position);
          const textBeforeCursor = fullSql.slice(0, cursorOffset);
          const currentConnId = connectionIdRef.current;

          const getTableMeta = async (
            tableKey: string
          ): Promise<TableMetadata | null> => {
            const cacheKey = `${currentConnId}::${tableKey}`;
            const cached = tableMetaLocalCacheRef.current.get(cacheKey);
            if (cached) return cached;

            const existingInFlight =
              tableMetaInFlightRef.current.get(cacheKey);
            if (existingInFlight) return existingInFlight;

            const promise = api
              .getTableMetadata(currentConnId, tableKey)
              .then((meta) => {
                tableMetaLocalCacheRef.current.set(cacheKey, meta);
                return meta;
              })
              .catch(() => null)
              .finally(() => {
                tableMetaInFlightRef.current.delete(cacheKey);
              });

            tableMetaInFlightRef.current.set(cacheKey, promise);
            return promise;
          };

          const items = await buildSqlCompletions({
            fullSql,
            textBeforeCursor,
            cursorOffset,
            schemaMetadata: schemaRef.current,
            activeSchema: activeSchemaRef.current,
            getTableMetadata: getTableMeta,
          });

          const kindMap = {
            keyword: monaco.languages.CompletionItemKind.Keyword,
            schema: monaco.languages.CompletionItemKind.Module,
            table: monaco.languages.CompletionItemKind.Class,
            view: monaco.languages.CompletionItemKind.Interface,
            column: monaco.languages.CompletionItemKind.Field,
            function: monaco.languages.CompletionItemKind.Function,
            sequence: monaco.languages.CompletionItemKind.Constant,
          };

          return {
            suggestions: items.map((item) => ({
              label: item.label,
              kind: kindMap[item.kind],
              insertText: item.insertText,
              filterText: item.filterText,
              detail: item.detail,
              documentation: item.documentation,
              sortText: item.sortText,
              range,
            })),
          };
        },
      });
  };

  const handleFormat = () => {
    const current = editorRef.current?.getModel()?.getValue() ?? sql;
    const formatted = formatSql(current);
    setSql(formatted);
    editorRef.current?.setValue(formatted);
    updateTab?.(tab.id, { sqlContent: formatted, dirty: true });
  };

  const handleClear = () => {
    setSql("");
    editorRef.current?.setValue("");
    updateTab?.(tab.id, {
      sqlContent: "",
      dirty: true,
      sqlError: null,
      sqlScriptSummary: null,
    });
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

  const handleExportHtml = () => {
    if (!result) return;
    const baseTitle = (tab.title || "query").replace(/\.(sql|html|xlsx|csv|json)$/i, "");
    exportToHtmlFile({
      fileName: baseTitle,
      title: baseTitle || "Query Results",
      columns: result.columns,
      rows: result.rows,
    });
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
          onChange={(val) => {
            const nextVal = val ?? "";
            setSql(nextVal);
            updateTab?.(tab.id, { sqlContent: nextVal, dirty: true });
          }}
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

  const whereConditions = useMemo(
    () => parseWhereConditions(executedSql),
    [executedSql]
  );

  const activeWhereConditions = useMemo(() => {
    if (!whereHighlightEnabled) return [];
    return whereConditions.filter((c) => !disabledWhereIds.has(c.id));
  }, [whereHighlightEnabled, whereConditions, disabledWhereIds]);

  const columnWhereMap = useMemo(() => {
    const map = new Map<string, WhereCondition[]>();
    for (const cond of activeWhereConditions) {
      const existing = map.get(cond.column) ?? [];
      existing.push(cond);
      map.set(cond.column, existing);
    }
    return map;
  }, [activeWhereConditions]);

  const toggleWhereConditionId = useCallback((id: string) => {
    setDisabledWhereIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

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
          {/* WHERE Condition Highlight Toggle */}
          {result && result.columns.length > 0 && whereConditions.length > 0 && (
            <button
              type="button"
              onClick={() => setWhereHighlightEnabled((v) => !v)}
              title={
                whereHighlightEnabled
                  ? "Disable WHERE condition cell highlighting"
                  : "Enable WHERE condition cell highlighting"
              }
              className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors cursor-pointer ${
                whereHighlightEnabled
                  ? "bg-amber-500/15 border-amber-500/45 text-amber-300 hover:bg-amber-500/25"
                  : "bg-[#1e1f22] border-[#393b40] text-[#9da0a8] hover:text-[#dfe1e5]"
              }`}
            >
              <Highlighter className="w-3 h-3" />
              <span>WHERE ({whereConditions.length})</span>
            </button>
          )}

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
          <button
            type="button"
            onClick={handleExportHtml}
            disabled={!result || result.columns.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-[#3574f0] disabled:opacity-40 transition-colors"
            title="Export results to HTML"
          >
            <FileCode className="w-3.5 h-3.5 text-sky-400" />
            HTML
          </button>
          <button
            type="button"
            onClick={() => setChartModalOpen(true)}
            disabled={!result || result.columns.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-sky-400 disabled:opacity-40 transition-colors"
            title="Visualize results with Pivot & Auto Charts"
          >
            <BarChart3 className="w-3.5 h-3.5 text-sky-400" />
            Chart
          </button>
          <button
            type="button"
            onClick={() => setExcelModalOpen(true)}
            disabled={!result || result.columns.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-emerald-400 disabled:opacity-40 transition-colors"
            title="Export results to Excel (.xlsx) with custom highlight rules"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            Excel
          </button>
        </div>
      </div>

      {/* WHERE Condition Color Legend Bar */}
      {result &&
        result.columns.length > 0 &&
        whereConditions.length > 0 &&
        whereHighlightEnabled && (
          <div
            data-testid="where-highlight-legend"
            className="flex items-center flex-wrap gap-1.5 px-2.5 py-1 bg-[#25272b] border-b border-[#393b40] text-[11px] shrink-0"
          >
            <span className="text-[#858585] font-medium mr-0.5 select-none">
              WHERE:
            </span>
            {whereConditions.map((cond) => {
              const isDisabled = disabledWhereIds.has(cond.id);
              return (
                <button
                  key={cond.id}
                  type="button"
                  onClick={() => toggleWhereConditionId(cond.id)}
                  title={
                    isDisabled
                      ? `Click to enable highlight for: ${cond.raw}`
                      : `Click to hide highlight for: ${cond.raw}`
                  }
                  style={
                    isDisabled
                      ? undefined
                      : {
                          backgroundColor: cond.color.badgeBg,
                          borderColor: cond.color.badgeBorder,
                          color: cond.color.badgeText,
                        }
                  }
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-mono text-[11px] transition-opacity cursor-pointer ${
                    isDisabled
                      ? "bg-[#1e1f22] border-[#393b40] text-[#6f737a] opacity-50 line-through"
                      : "hover:opacity-90"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: isDisabled ? "#6f737a" : cond.color.dot,
                    }}
                  />
                  <span className="max-w-[240px] truncate">{cond.raw}</span>
                </button>
              );
            })}
          </div>
        )}

      {/* Error Banner */}
      {error && (
        <div className="flex items-start justify-between gap-2 px-3 py-2 bg-[#402529] border-b border-[#f75464]/50 text-[#f75464] text-xs select-text shrink-0">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <pre className="whitespace-pre-wrap font-mono break-words">{error}</pre>
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              updateTab?.(tab.id, { sqlError: null });
            }}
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
                        const matchedConds = getMatchingWhereConditions(
                          col.name,
                          cell,
                          activeWhereConditions
                        );
                        const primaryMatch = matchedConds[0];
                        return (
                          <td
                            key={rIdx}
                            data-where-highlight={
                              matchedConds.length > 0
                                ? matchedConds.map((c) => c.id).join(",")
                                : undefined
                            }
                            style={
                              primaryMatch
                                ? {
                                    backgroundColor: primaryMatch.color.cellBg,
                                    boxShadow: `inset 3px 0 0 ${primaryMatch.color.cellBorder}`,
                                  }
                                : undefined
                            }
                            title={
                              matchedConds.length > 0
                                ? `${isNull ? "NULL" : String(cell)} — WHERE: ${matchedConds
                                    .map((c) => c.raw)
                                    .join(" & ")}`
                                : isNull
                                ? "NULL"
                                : String(cell)
                            }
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
                {result.columns.map((col, idx) => {
                  const colConds = columnWhereMap.get(col.name.toLowerCase());
                  return (
                    <th
                      key={`${col.name}-${idx}`}
                      className="px-2.5 py-1.5 text-left font-semibold text-[#dfe1e5] border-b border-r border-[#393b40] whitespace-nowrap"
                      title={
                        colConds && colConds.length > 0
                          ? `${col.dataType ? `${col.dataType} — ` : ""}WHERE: ${colConds
                              .map((c) => c.raw)
                              .join(", ")}`
                          : col.dataType
                      }
                    >
                      <div className="flex items-center gap-1.5">
                        {colConds && colConds.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            {colConds.map((c) => (
                              <span
                                key={c.id}
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: c.color.dot }}
                              />
                            ))}
                          </span>
                        )}
                        <span>{col.name}</span>
                        {col.dataType && (
                          <span className="text-[10px] font-normal text-[#6f737a]">
                            {col.dataType}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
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
                      const matchedConds = getMatchingWhereConditions(
                        col.name,
                        cell,
                        activeWhereConditions
                      );
                      const primaryMatch = matchedConds[0];
                      return (
                        <td
                          key={`${rowIdx}-${col.name}-${colIdx}`}
                          data-where-highlight={
                            matchedConds.length > 0
                              ? matchedConds.map((c) => c.id).join(",")
                              : undefined
                          }
                          style={
                            primaryMatch
                              ? {
                                  backgroundColor: primaryMatch.color.cellBg,
                                  boxShadow: `inset 3px 0 0 ${primaryMatch.color.cellBorder}`,
                                }
                              : undefined
                          }
                          className="px-2.5 py-1 border-b border-r border-[#393b40]/70 whitespace-nowrap max-w-[360px] truncate"
                          title={
                            matchedConds.length > 0
                              ? `${isNull ? "NULL" : String(cell)} — WHERE: ${matchedConds
                                  .map((c) => c.raw)
                                  .join(" & ")}`
                              : isNull
                              ? "NULL"
                              : String(cell)
                          }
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
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "s") {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) {
            void handleSaveAs();
          } else {
            void handleSave();
          }
        }
      }}
      className="flex flex-col h-full w-full bg-[#1e1f22] text-[#dfe1e5] select-none overflow-hidden"
    >
      {/* DBeaver-style SQL Context Bar: Active Connection (Host) & Database/Schema */}
      <div className="flex items-center justify-between gap-2 px-2.5 h-8 bg-[#2b2d30] border-b border-[#393b40] text-xs shrink-0 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {/* Connection / DB Host Selector */}
          <div className="relative min-w-0 shrink" ref={connMenuRef}>
            <button
              type="button"
              onClick={() => setConnMenuOpen((v) => !v)}
              title={
                activeConn
                  ? `Connection: ${activeConn.name}${hostLabel ? ` (${hostLabel})` : ""} — click to switch`
                  : "Select Connection"
              }
              className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#1e1f22] hover:bg-[#35373b] border border-[#393b40] text-[#dfe1e5] transition-colors max-w-[240px] min-w-0 whitespace-nowrap"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isConnected ? "bg-emerald-400" : "bg-[#6f737a]"
                }`}
              />
              <Server className="w-3.5 h-3.5 text-[#3794ff] shrink-0" />
              <span className="font-medium truncate">
                {activeConn?.name ?? tab.connectionId}
              </span>
              {hostLabel && (
                <span className="text-[11px] text-[#858585] truncate hidden sm:inline">
                  ({hostLabel})
                </span>
              )}
              <ChevronDown className="w-3 h-3 text-[#9da0a8] shrink-0" />
            </button>

            {connMenuOpen && (
              <div className="absolute left-0 top-full mt-1 w-72 max-h-72 overflow-y-auto bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-[#858585] border-b border-[#3c3c3c]">
                  Switch SQL Script Connection
                </div>
                {connections.length === 0 ? (
                  <div className="px-3 py-2 text-[#858585]">
                    No connections configured
                  </div>
                ) : (
                  connections.map((c) => {
                    const isSelected = c.id === baseConnId;
                    const cConnected = connectedIds.includes(c.id);
                    const cHost = c.host
                      ? `${c.host}${c.port ? `:${c.port}` : ""}`
                      : c.database;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => void handleSelectConnection(c.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                          isSelected
                            ? "bg-[#094771] text-white"
                            : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              cConnected ? "bg-emerald-400" : "bg-[#6f737a]"
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-medium truncate">{c.name}</div>
                            {cHost && (
                              <div className="text-[10px] text-[#9da0a8] truncate">
                                {cHost}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="text-[10px] uppercase text-[#858585] shrink-0">
                          {c.engine}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Database / Schema Selector (DBeaver style: schema@database) */}
          <button
            type="button"
            onClick={() => setChooseDbModalOpen(true)}
            title="Choose Database/Schema for this SQL script and autocomplete"
            className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#1e1f22] hover:bg-[#35373b] border border-[#393b40] text-[#dfe1e5] transition-colors max-w-[220px] min-w-0 shrink whitespace-nowrap"
          >
            {effectiveSchema ? (
              <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="font-mono text-[11px] truncate">
              {dbSchemaLabel}
            </span>
            <ChevronDown className="w-3 h-3 text-[#9da0a8] shrink-0" />
          </button>

          {/* Refresh Metadata for Autocomplete */}
          <button
            type="button"
            onClick={() => void handleRefreshContextMetadata()}
            disabled={isSwitchingContext}
            title="Refresh tables & columns for autocomplete"
            className="p-1 rounded hover:bg-[#393b40] text-[#9da0a8] hover:text-[#dfe1e5] disabled:opacity-40 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSwitchingContext ? "animate-spin" : ""}`}
            />
          </button>

          <div className="w-px h-4 bg-[#393b40] mx-0.5 shrink-0" />

          {/* Script File Actions: Open, Save, Save As, Bookmark */}
          <button
            type="button"
            onClick={() => void openSqlFileFromDisk?.(tab.connectionId)}
            title="Open SQL File (Cmd/Ctrl+O)"
            className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#393b40] text-[#bcbec4] hover:text-[#dfe1e5] transition-colors shrink-0 whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden xl:inline">Open</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            title={
              tab.filePath
                ? `Save Script (Cmd/Ctrl+S)\n${tab.filePath}`
                : "Save Script (Cmd/Ctrl+S)"
            }
            className={`flex items-center gap-1 px-1.5 py-1 rounded transition-colors shrink-0 whitespace-nowrap disabled:opacity-40 ${
              tab.dirty
                ? "bg-[#3574f0]/20 text-[#6cb6ff] hover:bg-[#3574f0]/30"
                : "hover:bg-[#393b40] text-[#bcbec4] hover:text-[#dfe1e5]"
            }`}
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Save</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveAs()}
            disabled={isSaving}
            title="Save Script As... (Cmd/Ctrl+Shift+S)"
            className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#393b40] text-[#bcbec4] hover:text-[#dfe1e5] disabled:opacity-40 transition-colors shrink-0 whitespace-nowrap"
          >
            <SaveAll className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden 2xl:inline">Save As</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleBookmark()}
            title={
              existingBookmark
                ? "Bookmarked in Scripts folder (click to remove)"
                : "Bookmark script to Scripts folder in database tree"
            }
            className={`flex items-center gap-1 px-1.5 py-1 rounded transition-colors shrink-0 whitespace-nowrap ${
              existingBookmark
                ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                : "hover:bg-[#393b40] text-[#bcbec4] hover:text-[#dfe1e5]"
            }`}
          >
            {existingBookmark ? (
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Bookmark className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden 2xl:inline">
              {existingBookmark ? "Bookmarked" : "Bookmark"}
            </span>
          </button>
        </div>

        {/* Right side: Tmp indicator, Engine & Schema summary hint */}
        <div className="hidden md:flex items-center gap-2 text-[11px] text-[#858585] shrink-0">
          {tab.isTempFile && (
            <span
              title={tab.filePath ? `Temporary file: ${tab.filePath}` : "Temporary script file"}
              className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px]"
            >
              tmp
            </span>
          )}
          {effectiveMeta && (
            <span>
              {(() => {
                const activeGroup = effectiveMeta.schemas?.find(
                  (s) => s.name === effectiveSchema
                );
                const tCount = activeGroup
                  ? activeGroup.tables.length
                  : effectiveMeta.tables.length;
                return `${tCount} table${tCount === 1 ? "" : "s"} indexed`;
              })()}
            </span>
          )}
          {activeConn?.engine && (
            <span className="px-1.5 py-0.5 rounded bg-[#1e1f22] border border-[#393b40] uppercase text-[10px] text-[#9da0a8]">
              {activeConn.engine}
            </span>
          )}
        </div>
      </div>

      {/* Editor + Results Split Area */}
      <div
        ref={containerRef}
        onDragOver={handleContainerDragOver}
        onDragLeave={handleContainerDragLeave}
        onDrop={handleContainerDrop}
        className={`relative flex flex-1 min-h-0 min-w-0 overflow-hidden ${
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

      {/* Choose Database/Schema Modal */}
      {chooseDbModalOpen && (
        <ChooseDatabaseSchemaModal
          connectionId={tab.connectionId}
          currentSchema={effectiveSchema}
          onSelect={(nextConnId, nextSchema) => {
            setSqlTabContext?.(tab.id, nextConnId, nextSchema);
          }}
          onClose={() => setChooseDbModalOpen(false)}
        />
      )}

      {/* Excel & Styled HTML Export Modal */}
      {excelModalOpen && result && (
        <ExcelExportModal
          isOpen={excelModalOpen}
          onClose={() => setExcelModalOpen(false)}
          defaultName={tab.title || "query"}
          columns={result.columns}
          rows={result.rows}
        />
      )}

      {/* Pivot & Multi-Chart Studio Modal */}
      {chartModalOpen && result && (
        <ChartPivotModal
          isOpen={chartModalOpen}
          onClose={() => setChartModalOpen(false)}
          defaultName={tab.title || "query"}
          columns={result.columns}
          rows={result.rows}
        />
      )}
    </div>
  );
};

export default SqlEditorTab;
