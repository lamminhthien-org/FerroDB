import { useState, useRef, useEffect } from "react";
import {
  Plug,
  Unplug,
  Plus,
  FileCode2,
  Terminal,
  ChevronDown,
  Check,
  RotateCcw,
  Lock,
  Unlock,
  HardDriveDownload,
  ScrollText,
  Search,
  Columns2,
  Rows2,
  Square,
  Database,
  RefreshCw,
  Palette,
  Bookmark,
  LayoutDashboard,
  Network,
  Info,
  Layers,
} from "lucide-react";
import {
  useAppStore,
  getBaseConnectionId,
  getScopedDatabaseName,
} from "../../store/useAppStore";
import { api } from "../../api/tauri";
import type { TransactionMode } from "../../types";
import { ChooseDatabaseSchemaModal } from "../modals/ChooseDatabaseSchemaModal";
import { findLeaf, getFirstLeaf } from "../../utils/layoutTree";
import { resolveActiveSchemaName } from "../../utils/sqlAutocomplete";

export function TopToolbar() {
  const {
    connections,
    activeConnectionId,
    connectedIds,
    connectingIds,
    schemas,
    tabs,
    activePaneId,
    transactionModes,
    readOnlyMap,
    layout,
    setActiveConnectionId,
    setSqlTabContext,
    connect,
    disconnect,
    refreshSchema,
    openSqlTab,
    setTransactionMode,
    toggleReadOnly,
    splitPane,
    collapseSplits,
    setModal,
    setStatusMessage,
  } = useAppStore();

  const isSplit = layout.type === "split";

  const [sqlMenuOpen, setSqlMenuOpen] = useState(false);
  const [txMenuOpen, setTxMenuOpen] = useState(false);
  const [rollbackMenuOpen, setRollbackMenuOpen] = useState(false);
  const [chooseDbModalOpen, setChooseDbModalOpen] = useState(false);
  const sqlMenuRef = useRef<HTMLDivElement>(null);
  const txMenuRef = useRef<HTMLDivElement>(null);
  const rollbackMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (sqlMenuRef.current && !sqlMenuRef.current.contains(e.target as Node)) {
        setSqlMenuOpen(false);
      }
      if (txMenuRef.current && !txMenuRef.current.contains(e.target as Node)) {
        setTxMenuOpen(false);
      }
      if (rollbackMenuRef.current && !rollbackMenuRef.current.contains(e.target as Node)) {
        setRollbackMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const baseActiveId = activeConnectionId
    ? getBaseConnectionId(activeConnectionId)
    : null;
  const activeConn = connections.find((c) => c.id === baseActiveId) ?? null;
  const isConnected = activeConnectionId ? connectedIds.includes(activeConnectionId) : false;
  const isConnecting = activeConnectionId ? connectingIds.includes(activeConnectionId) : false;
  const txMode: TransactionMode = activeConnectionId
    ? transactionModes[activeConnectionId] ?? "auto"
    : "auto";
  const isReadOnly = activeConnectionId ? Boolean(readOnlyMap[activeConnectionId]) : false;

  const activeLeaf = findLeaf(layout, activePaneId) ?? getFirstLeaf(layout);
  const activeTab = tabs.find((t) => t.id === activeLeaf.activeTabId) ?? null;
  const activeMeta = activeConnectionId
    ? schemas[activeConnectionId] ?? (baseActiveId ? schemas[baseActiveId] : undefined)
    : undefined;
  const activeDbName = activeConnectionId
    ? getScopedDatabaseName(activeConnectionId) ??
      activeMeta?.databaseName ??
      activeConn?.database ??
      ""
    : "";
  const activeSchemaName = resolveActiveSchemaName(
    activeMeta ?? null,
    activeTab?.type === "sql" ? activeTab.activeSchema : undefined
  );
  const activeDbSchemaLabel =
    activeSchemaName && activeDbName
      ? `${activeSchemaName}@${activeDbName}`
      : activeDbName;

  const handleCommit = async () => {
    if (!activeConnectionId) return;
    try {
      await api.commitTransaction(activeConnectionId);
      setStatusMessage("Transaction committed");
    } catch (err) {
      setStatusMessage(`Commit failed: ${String(err)}`);
    }
  };

  const handleRollback = async () => {
    if (!activeConnectionId) return;
    try {
      await api.rollbackTransaction(activeConnectionId);
      setStatusMessage("Transaction rolled back");
    } catch (err) {
      setStatusMessage(`Rollback failed: ${String(err)}`);
    }
  };

  return (
    <header className="h-9 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center px-2 gap-1 text-xs shrink-0">
      {/* New Connection */}
      <button
        onClick={() => setModal("newConnection", true)}
        title="New Database Connection"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4] transition-colors"
      >
        <div className="relative">
          <Database className="w-3.5 h-3.5 text-[#3794ff]" />
          <Plus className="w-2.5 h-2.5 text-emerald-400 absolute -right-1 -bottom-1 stroke-[3]" />
        </div>
        <span className="hidden xl:inline ml-0.5">New</span>
      </button>

      {/* Connect / Disconnect */}
      <button
        disabled={!activeConnectionId || isConnecting}
        onClick={() => {
          if (!activeConnectionId) return;
          if (isConnected) disconnect(activeConnectionId);
          else connect(activeConnectionId);
        }}
        title={isConnected ? "Disconnect" : "Connect"}
        className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
          !activeConnectionId
            ? "opacity-40"
            : isConnected
            ? "hover:bg-[#3e3e42] text-emerald-400"
            : "hover:bg-[#3e3e42] text-[#d4d4d4]"
        }`}
      >
        {isConnected ? (
          <Unplug className="w-3.5 h-3.5 text-rose-400" />
        ) : (
          <Plug className="w-3.5 h-3.5 text-emerald-400" />
        )}
        <span className="hidden lg:inline">
          {isConnecting ? "Connecting..." : isConnected ? "Disconnect" : "Connect"}
        </span>
      </button>

      {isConnected && activeConnectionId && (
        <button
          onClick={() => refreshSchema(activeConnectionId)}
          title="Refresh Active Schema"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="w-px h-5 bg-[#3c3c3c] mx-1" />

      {/* SQL Dropdown */}
      <div className="relative" ref={sqlMenuRef}>
        <div className="flex items-center">
          <button
            onClick={() => openSqlTab(activeConnectionId ?? undefined)}
            title="New SQL Script"
            className="flex items-center gap-1 px-2 py-1 rounded-l hover:bg-[#3e3e42] text-[#d4d4d4]"
          >
            <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
            <span>SQL</span>
          </button>
          <button
            onClick={() => setSqlMenuOpen((v) => !v)}
            className="px-1 py-1 rounded-r hover:bg-[#3e3e42] text-[#969696]"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>
        {sqlMenuOpen && (
          <div className="absolute left-0 top-full mt-1 w-56 bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
            <button
              onClick={() => {
                openSqlTab(activeConnectionId ?? undefined);
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4]"
            >
              <span className="flex items-center gap-2">
                <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
                Open SQL script
              </span>
            </button>
            <button
              onClick={() => {
                openSqlTab(
                  activeConnectionId ?? undefined,
                  "-- Last edited SQL script\nSELECT 1;",
                  `Last Script (${activeConn?.name ?? "SQL"})`
                );
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4]"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
              Last edited SQL script
            </button>
            <button
              onClick={() => {
                openSqlTab(activeConnectionId ?? undefined);
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4]"
            >
              <span className="flex items-center gap-2">
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                New SQL script
              </span>
              <span className="text-[10px] text-[#858585]">Default</span>
            </button>
            <button
              onClick={() => {
                openSqlTab(
                  activeConnectionId ?? undefined,
                  "-- SQL Console\nSELECT 1;",
                  `Console (${activeConn?.name ?? "SQL"})`
                );
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4]"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-400" />
              Open SQL console
            </button>
            <div className="my-1 border-t border-[#3c3c3c]" />
            <div className="px-3 py-1 text-[10px] text-[#858585] flex items-center justify-between">
              <span>Default command</span>
              <span className="text-[#cccccc]">New SQL script</span>
            </div>
          </div>
        )}
      </div>

      <div className="w-px h-5 bg-[#3c3c3c] mx-1" />

      {/* Transaction Controls */}
      <div className="relative flex items-center gap-0.5" ref={txMenuRef}>
        <button
          disabled={!isConnected}
          onClick={() => setTxMenuOpen((v) => !v)}
          title="Transaction Mode"
          className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[#3c3c3c] bg-[#252526] ${
            !isConnected ? "opacity-40" : "hover:bg-[#333337]"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              txMode === "auto"
                ? "bg-emerald-400"
                : txMode === "manual"
                ? "bg-amber-400"
                : "bg-sky-400"
            }`}
          />
          <span className="capitalize">
            {txMode === "auto"
              ? "Auto-Commit"
              : txMode === "manual"
              ? "Manual"
              : "Smart"}
          </span>
          <ChevronDown className="w-3 h-3 text-[#969696]" />
        </button>

        {txMenuOpen && activeConnectionId && (
          <div className="absolute left-0 top-full mt-1 w-52 bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
            {(["auto", "manual", "smart"] as TransactionMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => {
                  setTransactionMode(activeConnectionId, mode);
                  setTxMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-[#094771]"
              >
                <span>
                  {mode === "auto"
                    ? "Auto-Commit"
                    : mode === "manual"
                    ? "Manual Commit (None)"
                    : "Smart commit mode"}
                </span>
                {txMode === mode && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </button>
            ))}
          </div>
        )}

        <button
          disabled={!isConnected || txMode === "auto"}
          onClick={handleCommit}
          title="Commit Transaction"
          className="p-1.5 rounded hover:bg-[#3e3e42] disabled:opacity-35 text-emerald-400"
        >
          <Check className="w-3.5 h-3.5" />
        </button>

        {/* Rollback Split Dropdown */}
        <div className="relative flex items-center" ref={rollbackMenuRef}>
          <button
            disabled={!isConnected || txMode === "auto"}
            onClick={handleRollback}
            title="Rollback Transaction"
            className="p-1.5 rounded-l hover:bg-[#3e3e42] disabled:opacity-35 text-amber-400"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setRollbackMenuOpen((v) => !v)}
            title="Rollback / Transaction Log"
            className="px-0.5 py-1.5 rounded-r hover:bg-[#3e3e42] text-[#969696]"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {rollbackMenuOpen && (
            <div className="absolute left-0 top-full mt-1 w-44 bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
              <button
                disabled={!isConnected || txMode === "auto"}
                onClick={() => {
                  handleRollback();
                  setRollbackMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] disabled:opacity-40 text-[#d4d4d4]"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                Rollback
              </button>
              <button
                onClick={() => {
                  setModal("transactionLog", true);
                  setRollbackMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4]"
              >
                <ScrollText className="w-3.5 h-3.5 text-purple-400" />
                Transaction log
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Read-only Toggle */}
      <button
        disabled={!activeConnectionId}
        onClick={() => activeConnectionId && toggleReadOnly(activeConnectionId)}
        title={isReadOnly ? "Read-only mode enabled" : "Read-write mode"}
        className={`p-1.5 rounded transition-colors disabled:opacity-40 ${
          isReadOnly
            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
            : "hover:bg-[#3e3e42] text-[#969696]"
        }`}
      >
        {isReadOnly ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      <div className="w-px h-5 bg-[#3c3c3c] mx-1" />

      {/* Driver Manager & Transaction Log */}
      <button
        onClick={() => setModal("driverManager", true)}
        title="Driver Manager (Download & Update Drivers)"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <HardDriveDownload className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden xl:inline">Drivers</span>
      </button>

      <button
        onClick={() => setModal("transactionLog", true)}
        title="Query Manager / Transaction Log"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <ScrollText className="w-3.5 h-3.5 text-purple-400" />
        <span className="hidden xl:inline">Log</span>
      </button>

      <div className="w-px h-5 bg-[#3c3c3c] mx-1" />

      {/* Files Quick Actions: Bookmarks, Dashboards, Diagrams, Scripts */}
      <button
        onClick={() => setStatusMessage("Bookmarks")}
        title="Bookmarks"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <Bookmark className="w-3.5 h-3.5 text-amber-400" />
        <span className="hidden xl:inline">Bookmarks</span>
      </button>

      <button
        onClick={() => setStatusMessage("Dashboards")}
        title="Dashboards"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <LayoutDashboard className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden xl:inline">Dashboards</span>
      </button>

      <button
        onClick={() => setStatusMessage("Diagrams")}
        title="Diagrams"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <Network className="w-3.5 h-3.5 text-emerald-400" />
        <span className="hidden xl:inline">Diagrams</span>
      </button>

      <button
        onClick={() => openSqlTab(activeConnectionId ?? undefined)}
        title="New SQL Script"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <FileCode2 className="w-3.5 h-3.5 text-purple-400" />
        <span className="hidden xl:inline">Scripts</span>
      </button>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Active Connection & Database/Schema Selector (DBeaver style) */}
      <div className="flex items-center gap-1">
        <span className="text-[11px] text-[#969696] hidden md:inline">Active:</span>
        <select
          value={baseActiveId ?? ""}
          onChange={(e) => setActiveConnectionId(e.target.value || null)}
          className="h-6 max-w-[180px] bg-[#1e1e1e] border border-[#3c3c3c] rounded px-2 text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
        >
          {connections.length === 0 ? (
            <option value="">No connections</option>
          ) : (
            connections.map((c) => (
              <option key={c.id} value={c.id}>
                {connectedIds.includes(c.id) ? "● " : "○ "}
                {c.name} ({c.engine})
              </option>
            ))
          )}
        </select>

        {activeConnectionId && activeDbSchemaLabel && (
          <button
            type="button"
            onClick={() => setChooseDbModalOpen(true)}
            title="Choose Database/Schema"
            className="h-6 flex items-center gap-1 px-2 rounded bg-[#1e1e1e] hover:bg-[#333337] border border-[#3c3c3c] text-[11px] text-[#d4d4d4] font-mono max-w-[170px] transition-colors"
          >
            {activeSchemaName ? (
              <Layers className="w-3 h-3 text-amber-400 shrink-0" />
            ) : (
              <Database className="w-3 h-3 text-sky-400 shrink-0" />
            )}
            <span className="truncate">{activeDbSchemaLabel}</span>
            <ChevronDown className="w-3 h-3 text-[#969696] shrink-0" />
          </button>
        )}
      </div>

      {chooseDbModalOpen && activeConnectionId && (
        <ChooseDatabaseSchemaModal
          connectionId={activeConnectionId}
          currentSchema={activeSchemaName}
          onSelect={(nextConnId, nextSchema) => {
            if (activeTab?.type === "sql") {
              setSqlTabContext(activeTab.id, nextConnId, nextSchema);
            } else {
              setActiveConnectionId(nextConnId);
            }
          }}
          onClose={() => setChooseDbModalOpen(false)}
        />
      )}

      <div className="w-px h-5 bg-[#3c3c3c] mx-1" />

      {/* Global Search */}
      <button
        onClick={() => setModal("globalSearch", true)}
        title="Global Search (DB Metadata / Full-Text / Files)"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <Search className="w-3.5 h-3.5 text-[#cccccc]" />
        <span className="hidden lg:inline">Search</span>
      </button>

      {/* Appearance & Theme */}
      <button
        onClick={() => setModal("themePicker", true)}
        title="Appearance & Theme"
        className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4]"
      >
        <Palette className="w-3.5 h-3.5 text-[#cccccc]" />
        <span className="hidden xl:inline">Theme</span>
      </button>

      {/* About */}
      <button
        onClick={() => setModal("about", true)}
        title="About FerroDB"
        className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors"
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {/* Split Pane Controls */}
      <div className="flex items-center gap-0.5">
        <button
          onClick={() => splitPane("horizontal")}
          title="Split Editor Side-by-Side (Horizontal)"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors"
        >
          <Columns2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => splitPane("vertical")}
          title="Split Editor Top/Bottom (Vertical)"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors"
        >
          <Rows2 className="w-3.5 h-3.5" />
        </button>
        {isSplit && (
          <button
            onClick={collapseSplits}
            title="Merge All Split Panes into Single Pane"
            className="p-1.5 rounded bg-[#094771] hover:bg-[#1177bb] text-white transition-colors"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
}
