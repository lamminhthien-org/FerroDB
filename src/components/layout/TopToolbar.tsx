import { useState, useRef, useEffect } from "react";
import {
  Plug,
  Unplug,
  Plus,
  FileCode2,
  FolderOpen,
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
  MoreHorizontal,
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
    openSqlFileFromDisk,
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [chooseDbModalOpen, setChooseDbModalOpen] = useState(false);
  const sqlMenuRef = useRef<HTMLDivElement>(null);
  const txMenuRef = useRef<HTMLDivElement>(null);
  const rollbackMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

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
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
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
    <header className="h-9 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center px-2 gap-1 text-xs shrink-0 min-w-0">
      {/* New Connection */}
      <button
        onClick={() => setModal("newConnection", true)}
        title="New Database Connection"
        className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4] transition-colors shrink-0 whitespace-nowrap"
      >
        <div className="relative shrink-0">
          <Database className="w-3.5 h-3.5 text-[#3794ff]" />
          <Plus className="w-2.5 h-2.5 text-emerald-400 absolute -right-1 -bottom-1 stroke-[3]" />
        </div>
        <span className="hidden 2xl:inline ml-0.5">New</span>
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
        className={`flex items-center gap-1 px-1.5 py-1 rounded transition-colors shrink-0 whitespace-nowrap ${
          !activeConnectionId
            ? "opacity-40"
            : isConnected
            ? "hover:bg-[#3e3e42] text-emerald-400"
            : "hover:bg-[#3e3e42] text-[#d4d4d4]"
        }`}
      >
        {isConnected ? (
          <Unplug className="w-3.5 h-3.5 text-rose-400 shrink-0" />
        ) : (
          <Plug className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        )}
        <span className="hidden 2xl:inline">
          {isConnecting ? "Connecting..." : isConnected ? "Disconnect" : "Connect"}
        </span>
      </button>

      {isConnected && activeConnectionId && (
        <button
          onClick={() => refreshSchema(activeConnectionId)}
          title="Refresh Active Schema"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="w-px h-5 bg-[#3c3c3c] mx-0.5 shrink-0" />

      {/* SQL Dropdown */}
      <div className="relative shrink-0" ref={sqlMenuRef}>
        <div className="flex items-center">
          <button
            onClick={() => openSqlTab(activeConnectionId ?? undefined)}
            title="New SQL Script"
            className="flex items-center gap-1 px-1.5 py-1 rounded-l hover:bg-[#3e3e42] text-[#d4d4d4] whitespace-nowrap"
          >
            <FileCode2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden lg:inline">SQL</span>
          </button>
          <button
            onClick={() => setSqlMenuOpen((v) => !v)}
            title="SQL Script Options"
            className="px-1 py-1 rounded-r hover:bg-[#3e3e42] text-[#969696] shrink-0"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>
        {sqlMenuOpen && (
          <div className="absolute left-0 top-full mt-1 w-56 bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
            <button
              onClick={() => {
                void openSqlFileFromDisk(activeConnectionId ?? undefined);
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                Open SQL file...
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
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Last edited SQL script
            </button>
            <button
              onClick={() => {
                openSqlTab(activeConnectionId ?? undefined);
                setSqlMenuOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <span className="flex items-center gap-2">
                <Plus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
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
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Open SQL console
            </button>
            <div className="my-1 border-t border-[#3c3c3c]" />
            <div className="px-3 py-1 text-[10px] text-[#858585] flex items-center justify-between whitespace-nowrap">
              <span>Default command</span>
              <span className="text-[#cccccc]">New SQL script</span>
            </div>
          </div>
        )}
      </div>

      {/* Open SQL File */}
      <button
        onClick={() => void openSqlFileFromDisk(activeConnectionId ?? undefined)}
        title="Open SQL File (Cmd/Ctrl+O)"
        className="hidden sm:flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4] transition-colors shrink-0 whitespace-nowrap"
      >
        <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="hidden 2xl:inline">Open SQL</span>
      </button>

      <div className="w-px h-5 bg-[#3c3c3c] mx-0.5 shrink-0" />

      {/* Transaction Controls */}
      <div className="relative flex items-center gap-0.5 shrink-0" ref={txMenuRef}>
        <button
          disabled={!isConnected}
          onClick={() => setTxMenuOpen((v) => !v)}
          title="Transaction Mode"
          className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[#3c3c3c] bg-[#252526] shrink-0 whitespace-nowrap ${
            !isConnected ? "opacity-40" : "hover:bg-[#333337]"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              txMode === "auto"
                ? "bg-emerald-400"
                : txMode === "manual"
                ? "bg-amber-400"
                : "bg-sky-400"
            }`}
          />
          <span className="whitespace-nowrap">
            {txMode === "auto" ? (
              <>
                <span className="hidden lg:inline">Auto-Commit</span>
                <span className="lg:hidden">Auto</span>
              </>
            ) : txMode === "manual" ? (
              "Manual"
            ) : (
              "Smart"
            )}
          </span>
          <ChevronDown className="w-3 h-3 text-[#969696] shrink-0" />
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
                className="w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-[#094771] whitespace-nowrap"
              >
                <span>
                  {mode === "auto"
                    ? "Auto-Commit"
                    : mode === "manual"
                    ? "Manual Commit (None)"
                    : "Smart commit mode"}
                </span>
                {txMode === mode && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </button>
            ))}
          </div>
        )}

        <button
          disabled={!isConnected || txMode === "auto"}
          onClick={handleCommit}
          title="Commit Transaction"
          className="p-1.5 rounded hover:bg-[#3e3e42] disabled:opacity-35 text-emerald-400 shrink-0"
        >
          <Check className="w-3.5 h-3.5" />
        </button>

        {/* Rollback Split Dropdown */}
        <div className="relative flex items-center shrink-0" ref={rollbackMenuRef}>
          <button
            disabled={!isConnected || txMode === "auto"}
            onClick={handleRollback}
            title="Rollback Transaction"
            className="p-1.5 rounded-l hover:bg-[#3e3e42] disabled:opacity-35 text-amber-400 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setRollbackMenuOpen((v) => !v)}
            title="Rollback / Transaction Log"
            className="px-0.5 py-1.5 rounded-r hover:bg-[#3e3e42] text-[#969696] shrink-0"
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
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] disabled:opacity-40 text-[#d4d4d4] whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                Rollback
              </button>
              <button
                onClick={() => {
                  setModal("transactionLog", true);
                  setRollbackMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
              >
                <ScrollText className="w-3.5 h-3.5 text-purple-400 shrink-0" />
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
        className={`p-1.5 rounded transition-colors disabled:opacity-40 shrink-0 ${
          isReadOnly
            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
            : "hover:bg-[#3e3e42] text-[#969696]"
        }`}
      >
        {isReadOnly ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      {/* Secondary Tools (inline on xl+, collapsed into More menu below xl) */}
      <div className="hidden xl:flex items-center gap-1 shrink-0">
        <div className="w-px h-5 bg-[#3c3c3c] mx-0.5 shrink-0" />

        <button
          onClick={() => setModal("driverManager", true)}
          title="Driver Manager (Download & Update Drivers)"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <HardDriveDownload className="w-3.5 h-3.5 text-sky-400" />
        </button>

        <button
          onClick={() => setModal("transactionLog", true)}
          title="Query Manager / Transaction Log"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <ScrollText className="w-3.5 h-3.5 text-purple-400" />
        </button>

        <div className="w-px h-5 bg-[#3c3c3c] mx-0.5 shrink-0" />

        <button
          onClick={() => setStatusMessage("Bookmarks")}
          title="Bookmarks"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <Bookmark className="w-3.5 h-3.5 text-amber-400" />
        </button>

        <button
          onClick={() => setStatusMessage("Dashboards")}
          title="Dashboards"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <LayoutDashboard className="w-3.5 h-3.5 text-sky-400" />
        </button>

        <button
          onClick={() => setStatusMessage("Diagrams")}
          title="Diagrams"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <Network className="w-3.5 h-3.5 text-emerald-400" />
        </button>

        <button
          onClick={() => openSqlTab(activeConnectionId ?? undefined)}
          title="New SQL Script"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0"
        >
          <FileCode2 className="w-3.5 h-3.5 text-purple-400" />
        </button>
      </div>

      {/* Active Connection & Database/Schema Selector (DBeaver style, shrinks gracefully) */}
      <div className="flex items-center gap-1 min-w-0 flex-1 justify-end">
        <span className="text-[11px] text-[#969696] hidden xl:inline shrink-0 whitespace-nowrap">
          Active:
        </span>
        <select
          value={baseActiveId ?? ""}
          onChange={(e) => setActiveConnectionId(e.target.value || null)}
          title={activeConn ? `${activeConn.name} (${activeConn.engine})` : "Active Connection"}
          className="h-6 min-w-[76px] w-full max-w-[175px] bg-[#1e1e1e] border border-[#3c3c3c] rounded px-1.5 text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc] truncate"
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
            title={`Choose Database/Schema (${activeDbSchemaLabel})`}
            className="h-6 flex items-center gap-1 px-2 rounded bg-[#1e1e1e] hover:bg-[#333337] border border-[#3c3c3c] text-[11px] text-[#d4d4d4] font-mono min-w-0 max-w-[165px] shrink transition-colors whitespace-nowrap"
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

      <div className="w-px h-5 bg-[#3c3c3c] mx-0.5 shrink-0" />

      {/* Global Search */}
      <button
        onClick={() => setModal("globalSearch", true)}
        title="Global Search (DB Metadata / Full-Text / Files)"
        className="flex items-center gap-1 px-1.5 py-1 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0 whitespace-nowrap"
      >
        <Search className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
        <span className="hidden 2xl:inline">Search</span>
      </button>

      {/* Appearance & Theme */}
      <button
        onClick={() => setModal("themePicker", true)}
        title="Appearance & Theme"
        className="hidden md:flex items-center gap-1 p-1.5 rounded hover:bg-[#3e3e42] text-[#d4d4d4] shrink-0 whitespace-nowrap"
      >
        <Palette className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
      </button>

      {/* About */}
      <button
        onClick={() => setModal("about", true)}
        title="About FerroLensDB"
        className="hidden lg:flex p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors shrink-0"
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {/* Split Pane Controls */}
      <div className="hidden md:flex items-center gap-0.5 shrink-0">
        <button
          onClick={() => splitPane("horizontal")}
          title="Split Editor Side-by-Side (Horizontal)"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors shrink-0"
        >
          <Columns2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => splitPane("vertical")}
          title="Split Editor Top/Bottom (Vertical)"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors shrink-0"
        >
          <Rows2 className="w-3.5 h-3.5" />
        </button>
        {isSplit && (
          <button
            onClick={collapseSplits}
            title="Merge All Split Panes into Single Pane"
            className="p-1.5 rounded bg-[#094771] hover:bg-[#1177bb] text-white transition-colors shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Overflow Menu for collapsed actions on < xl screens */}
      <div className="relative xl:hidden shrink-0" ref={moreMenuRef}>
        <button
          onClick={() => setMoreMenuOpen((v) => !v)}
          title="More Tools & Actions"
          className="p-1.5 rounded hover:bg-[#3e3e42] text-[#cccccc] transition-colors shrink-0"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
        {moreMenuOpen && (
          <div className="absolute right-0 top-full mt-1 w-52 bg-[#252526] border border-[#454545] rounded shadow-xl py-1 z-50">
            <button
              onClick={() => {
                void openSqlFileFromDisk(activeConnectionId ?? undefined);
                setMoreMenuOpen(false);
              }}
              className="sm:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              Open SQL File...
            </button>
            <button
              onClick={() => {
                setModal("driverManager", true);
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <HardDriveDownload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Driver Manager
            </button>
            <button
              onClick={() => {
                setModal("transactionLog", true);
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <ScrollText className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              Transaction Log
            </button>
            <div className="my-1 border-t border-[#3c3c3c]" />
            <button
              onClick={() => {
                setStatusMessage("Bookmarks");
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              Bookmarks
            </button>
            <button
              onClick={() => {
                setStatusMessage("Dashboards");
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Dashboards
            </button>
            <button
              onClick={() => {
                setStatusMessage("Diagrams");
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Network className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Diagrams
            </button>
            <button
              onClick={() => {
                openSqlTab(activeConnectionId ?? undefined);
                setMoreMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              New SQL Script
            </button>
            <div className="md:hidden my-1 border-t border-[#3c3c3c]" />
            <button
              onClick={() => {
                setModal("themePicker", true);
                setMoreMenuOpen(false);
              }}
              className="md:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
              Appearance &amp; Theme
            </button>
            <button
              onClick={() => {
                splitPane("horizontal");
                setMoreMenuOpen(false);
              }}
              className="md:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Columns2 className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
              Split Side-by-Side
            </button>
            <button
              onClick={() => {
                splitPane("vertical");
                setMoreMenuOpen(false);
              }}
              className="md:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Rows2 className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
              Split Top/Bottom
            </button>
            {isSplit && (
              <button
                onClick={() => {
                  collapseSplits();
                  setMoreMenuOpen(false);
                }}
                className="md:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                Merge Split Panes
              </button>
            )}
            <button
              onClick={() => {
                setModal("about", true);
                setMoreMenuOpen(false);
              }}
              className="lg:hidden w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-[#094771] text-[#d4d4d4] whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5 text-[#cccccc] shrink-0" />
              About FerroLensDB
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
