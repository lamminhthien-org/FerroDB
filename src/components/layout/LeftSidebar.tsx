import { useState, useMemo, useEffect, useRef } from "react";
import {
  ChevronRight,
  ChevronDown,
  Database,
  Folder,
  FolderOpen,
  FolderPlus,
  Table2,
  Eye,
  KeyRound,
  Link2,
  ListTree,
  Zap,
  Hash,
  Type,
  Puzzle,
  Search,
  Plus,
  RefreshCw,
  Trash2,
  Pencil,
  Plug,
  Unplug,
  FolderInput,
  FileCode2,
  Loader2,
  GitBranch,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import type { ConnectionConfig, ColumnInfo } from "../../types";

function getColumnBadge(col: ColumnInfo): { label: string; color: string } {
  const dt = col.dataType.toLowerCase();
  if (
    dt.includes("int") ||
    dt.includes("num") ||
    dt.includes("dec") ||
    dt.includes("real") ||
    dt.includes("float") ||
    dt.includes("double") ||
    dt.includes("serial")
  ) {
    return { label: "123", color: "text-sky-400 bg-sky-500/15" };
  }
  return { label: "A-Z", color: "text-emerald-400 bg-emerald-500/15" };
}

function getEngineColor(engine: string) {
  switch (engine) {
    case "postgres":
      return "text-sky-400";
    case "mysql":
      return "text-amber-400";
    case "sqlite":
      return "text-emerald-400";
    case "redshift":
      return "text-rose-400";
    default:
      return "text-[#969696]";
  }
}

type ContextMenuState =
  | { kind: "empty"; x: number; y: number }
  | { kind: "folder"; folderName: string; x: number; y: number }
  | { kind: "connection"; conn: ConnectionConfig; x: number; y: number };

export function LeftSidebar() {
  const {
    connections,
    folders,
    activeConnectionId,
    connectedIds,
    connectingIds,
    schemas,
    tableMetadataCache,
    loadConnections,
    createFolder,
    renameFolder,
    deleteFolder,
    moveConnectionToFolder,
    openNewConnectionModal,
    setActiveConnectionId,
    connect,
    disconnect,
    deleteConnection,
    refreshSchema,
    loadTableMetadata,
    openTableTab,
    openExtensionsTab,
    openSqlTab,
  } = useAppStore();

  const [activeTopTab, setActiveTopTab] = useState<"connections" | "projects">(
    "connections"
  );
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<"create" | "move" | null>(
    null
  );
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const newFolderInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!contextMenu) {
      setActiveSubmenu(null);
      return;
    }
    const handleClose = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("click", handleClose);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("click", handleClose);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (isCreatingFolder) {
      newFolderInputRef.current?.focus();
    }
  }, [isCreatingFolder]);

  useEffect(() => {
    if (renamingFolder) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingFolder]);

  const toggle = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const { folderGroups, rootConnections } = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? connections.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.engine.toLowerCase().includes(q) ||
            c.database.toLowerCase().includes(q)
        )
      : connections;

    const groups: Record<string, ConnectionConfig[]> = {};
    for (const f of folders) {
      groups[f] = [];
    }
    const root: ConnectionConfig[] = [];

    for (const conn of filtered) {
      const folder = conn.folder?.trim() || "";
      if (folder) {
        if (!groups[folder]) groups[folder] = [];
        groups[folder].push(conn);
      } else {
        root.push(conn);
      }
    }
    return { folderGroups: groups, rootConnections: root };
  }, [connections, folders, filter]);

  const startCreateFolder = () => {
    setContextMenu(null);
    setRenamingFolder(null);
    setNewFolderName("");
    setIsCreatingFolder(true);
  };

  const commitCreateFolder = () => {
    const trimmed = newFolderName.trim();
    if (trimmed) {
      const ok = createFolder(trimmed);
      if (ok) {
        setExpanded((prev) => ({ ...prev, [`folder:${trimmed}`]: true }));
        setSelectedFolder(trimmed);
      }
    }
    setIsCreatingFolder(false);
    setNewFolderName("");
  };

  const startRenameFolder = (folderName: string) => {
    setContextMenu(null);
    setIsCreatingFolder(false);
    setRenamingFolder(folderName);
    setRenameValue(folderName);
  };

  const commitRenameFolder = async () => {
    if (!renamingFolder) return;
    const oldName = renamingFolder;
    const trimmed = renameValue.trim();
    setRenamingFolder(null);
    setRenameValue("");
    if (trimmed && trimmed !== oldName) {
      const ok = await renameFolder(oldName, trimmed);
      if (ok) {
        setExpanded((prev) => {
          const next = { ...prev };
          if (next[`folder:${oldName}`] !== undefined) {
            next[`folder:${trimmed}`] = next[`folder:${oldName}`];
            delete next[`folder:${oldName}`];
          }
          return next;
        });
        if (selectedFolder === oldName) {
          setSelectedFolder(trimmed);
        }
      }
    }
  };

  const handleToggleConnection = async (conn: ConnectionConfig) => {
    const key = `conn:${conn.id}`;
    const isExpanded = Boolean(expanded[key]);
    setActiveConnectionId(conn.id);
    if (!isExpanded && !connectedIds.includes(conn.id)) {
      await connect(conn.id);
      setExpanded((prev) => ({
        ...prev,
        [key]: true,
        [`${conn.id}:tables`]: true,
      }));
    } else {
      toggle(key);
    }
  };

  const handleToggleTable = async (connectionId: string, tableName: string) => {
    const key = `table:${connectionId}:${tableName}`;
    const next = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: next }));
    if (next) {
      await loadTableMetadata(connectionId, tableName);
    }
  };

  return (
    <aside className="w-72 bg-[#252526] border-r border-[#3c3c3c] flex flex-col shrink-0 min-h-0">
      {/* Top Tabs: Connections / Projects */}
      <div className="h-8 flex items-center justify-between border-b border-[#3c3c3c] px-1 bg-[#2d2d30] shrink-0">
        <div className="flex items-center h-full">
          <button
            onClick={() => setActiveTopTab("connections")}
            className={`px-2.5 h-full text-xs border-b-2 transition-colors ${
              activeTopTab === "connections"
                ? "border-[#007acc] text-white font-medium"
                : "border-transparent text-[#969696] hover:text-[#d4d4d4]"
            }`}
          >
            Connections
          </button>
          <button
            onClick={() => setActiveTopTab("projects")}
            className={`px-2.5 h-full text-xs border-b-2 transition-colors ${
              activeTopTab === "projects"
                ? "border-[#007acc] text-white font-medium"
                : "border-transparent text-[#969696] hover:text-[#d4d4d4]"
            }`}
          >
            Projects
          </button>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={startCreateFolder}
            title="New Folder"
            className="p-1 rounded hover:bg-[#3e3e42] text-[#cccccc]"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => openNewConnectionModal(selectedFolder ?? "")}
            title="New Connection"
            className="p-1 rounded hover:bg-[#3e3e42] text-[#cccccc]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {activeTopTab === "connections" ? (
        <>
          {/* Filter Box */}
          <div className="p-1.5 border-b border-[#333333] shrink-0">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-[#858585] absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter connections..."
                className="w-full h-6 pl-7 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] placeholder-[#7a7a7a] focus:outline-none focus:border-[#007acc]"
              />
            </div>
          </div>

          {/* Database Tree */}
          <div
            className="flex-1 overflow-y-auto py-1 text-xs min-h-0"
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ kind: "empty", x: e.clientX, y: e.clientY });
              setActiveSubmenu(null);
            }}
            onClick={() => setSelectedFolder(null)}
          >
            {isCreatingFolder && (
              <div
                className="flex items-center gap-1.5 px-2 py-1 bg-[#2a2d2e]"
                onClick={(e) => e.stopPropagation()}
              >
                <ChevronRight className="w-3.5 h-3.5 text-[#858585] shrink-0" />
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <input
                  ref={newFolderInputRef}
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitCreateFolder();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setIsCreatingFolder(false);
                      setNewFolderName("");
                    }
                  }}
                  onBlur={commitCreateFolder}
                  placeholder="Folder name..."
                  className="flex-1 min-w-0 h-5 px-1.5 bg-[#1e1e1e] border border-[#007acc] rounded text-xs text-white focus:outline-none"
                />
              </div>
            )}

            {Object.entries(folderGroups).map(([folderName, items]) => {
              const folderKey = `folder:${folderName}`;
              const isFolderOpen = Boolean(expanded[folderKey] ?? true);
              const isSelected = selectedFolder === folderName;
              const isRenaming = renamingFolder === folderName;
              return (
                <div key={folderName}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFolder(folderName);
                      if (!isRenaming) toggle(folderKey);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "F2" && !isRenaming) {
                        e.preventDefault();
                        startRenameFolder(folderName);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedFolder(folderName);
                      setContextMenu({
                        kind: "folder",
                        folderName,
                        x: e.clientX,
                        y: e.clientY,
                      });
                      setActiveSubmenu(null);
                    }}
                    className={`w-full flex items-center gap-1.5 px-2 py-1 cursor-pointer font-medium ${
                      isSelected
                        ? "bg-[#094771]/60 text-white"
                        : "hover:bg-[#2a2d2e] text-[#cccccc]"
                    }`}
                  >
                    {isFolderOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#858585] shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#858585] shrink-0" />
                    )}
                    {isFolderOpen ? (
                      <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameValue}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void commitRenameFolder();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setRenamingFolder(null);
                            setRenameValue("");
                          }
                        }}
                        onBlur={() => void commitRenameFolder()}
                        className="flex-1 min-w-0 h-5 px-1.5 bg-[#1e1e1e] border border-[#007acc] rounded text-xs text-white font-normal focus:outline-none"
                      />
                    ) : (
                      <span className="truncate">{folderName}</span>
                    )}
                    <span className="ml-auto text-[10px] text-[#7a7a7a] shrink-0">
                      {items.length}
                    </span>
                  </div>

                  {isFolderOpen &&
                    items.map((conn) => {
                      const connKey = `conn:${conn.id}`;
                      const isOpen = Boolean(expanded[connKey]);
                      const isConnected = connectedIds.includes(conn.id);
                      const isConnecting = connectingIds.includes(conn.id);
                      const isActive = activeConnectionId === conn.id;
                      const schema = schemas[conn.id];
                      const supportsExtensions =
                        conn.engine === "postgres" || conn.engine === "mysql";

                      return (
                        <div key={conn.id}>
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedFolder(null);
                              setActiveConnectionId(conn.id);
                            }}
                            onDoubleClick={() => handleToggleConnection(conn)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setActiveConnectionId(conn.id);
                              setContextMenu({
                                kind: "connection",
                                conn,
                                x: e.clientX,
                                y: e.clientY,
                              });
                              setActiveSubmenu(null);
                            }}
                            className={`group flex items-center gap-1.5 pl-5 pr-2 py-1 cursor-pointer ${
                              isActive
                                ? "bg-[#094771]/70 text-white"
                                : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                            }`}
                          >
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleConnection(conn);
                              }}
                              className="p-0.5 -ml-1 hover:bg-white/10 rounded"
                            >
                              {isConnecting ? (
                                <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                              ) : isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#858585]" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#858585]" />
                              )}
                            </button>
                            <div className="relative">
                              <Database
                                className={`w-3.5 h-3.5 ${getEngineColor(conn.engine)}`}
                              />
                              {isConnected && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute -right-0.5 -bottom-0.5 ring-1 ring-[#252526]" />
                              )}
                            </div>
                            <span className="truncate flex-1">{conn.name}</span>
                            <div className="hidden group-hover:flex items-center gap-0.5">
                              {isConnected && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    refreshSchema(conn.id);
                                  }}
                                  title="Refresh Schema"
                                  className="p-0.5 rounded hover:bg-white/10"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isConnected) disconnect(conn.id);
                                  else connect(conn.id);
                                }}
                                title={isConnected ? "Disconnect" : "Connect"}
                                className="p-0.5 rounded hover:bg-white/10 text-[10px] px-1"
                              >
                                {isConnected ? "Off" : "On"}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteConnection(conn.id);
                                }}
                                title="Delete Connection"
                                className="p-0.5 rounded hover:bg-rose-500/30 text-rose-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {/* Connected Schema Tree */}
                          {isOpen && isConnected && schema && (
                            <div className="pl-4">
                              {/* Tables */}
                              <TreeBranch
                                label="Tables"
                                count={schema.tables.length}
                                icon={<Table2 className="w-3.5 h-3.5 text-sky-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:tables`])}
                                onToggle={() => toggle(`${conn.id}:tables`)}
                              >
                                {schema.tables.map((tbl) => {
                                  const tKey = `table:${conn.id}:${tbl}`;
                                  const tOpen = Boolean(expanded[tKey]);
                                  const meta =
                                    tableMetadataCache[`${conn.id}::${tbl}`];
                                  return (
                                    <div key={tbl}>
                                      <div
                                        onClick={() => openTableTab(conn.id, tbl)}
                                        className="flex items-center gap-1.5 pl-8 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                                      >
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleToggleTable(conn.id, tbl);
                                          }}
                                          className="p-0.5 -ml-1 hover:bg-white/10 rounded"
                                        >
                                          {tOpen ? (
                                            <ChevronDown className="w-3 h-3 text-[#858585]" />
                                          ) : (
                                            <ChevronRight className="w-3 h-3 text-[#858585]" />
                                          )}
                                        </button>
                                        <Table2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                                        <span className="truncate">{tbl}</span>
                                      </div>

                                      {tOpen && (
                                        <div className="pl-5">
                                          {!meta ? (
                                            <div className="pl-8 py-1 text-[11px] text-[#858585] flex items-center gap-1.5">
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                              Loading...
                                            </div>
                                          ) : (
                                            <>
                                              <TreeBranch
                                                label="Columns"
                                                count={meta.columns.length}
                                                icon={
                                                  <ListTree className="w-3 h-3 text-emerald-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:cols`] ?? true
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:cols`)
                                                }
                                                indent={2}
                                              >
                                                {meta.columns.map((col) => {
                                                  const badge =
                                                    getColumnBadge(col);
                                                  return (
                                                    <div
                                                      key={col.name}
                                                      className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e]"
                                                    >
                                                      <span
                                                        className={`px-1 rounded text-[9px] font-mono font-semibold ${badge.color}`}
                                                      >
                                                        {badge.label}
                                                      </span>
                                                      <span className="truncate">
                                                        {col.name}
                                                      </span>
                                                      {col.isPrimaryKey && (
                                                        <KeyRound className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                                      )}
                                                      <span className="ml-auto text-[10px] text-[#7a7a7a] truncate max-w-[70px]">
                                                        {col.dataType}
                                                      </span>
                                                    </div>
                                                  );
                                                })}
                                              </TreeBranch>

                                              <TreeBranch
                                                label="Keys"
                                                count={meta.keys.length}
                                                icon={
                                                  <KeyRound className="w-3 h-3 text-amber-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:keys`]
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:keys`)
                                                }
                                                indent={2}
                                              >
                                                {meta.keys.map((k) => (
                                                  <div
                                                    key={k.name}
                                                    className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                                  >
                                                    {k.name} ({k.columns.join(", ")})
                                                  </div>
                                                ))}
                                              </TreeBranch>

                                              <TreeBranch
                                                label="Foreign Keys"
                                                count={meta.foreignKeys.length}
                                                icon={
                                                  <Link2 className="w-3 h-3 text-purple-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:fks`]
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:fks`)
                                                }
                                                indent={2}
                                              >
                                                {meta.foreignKeys.map((fk) => (
                                                  <div
                                                    key={fk.name}
                                                    className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                                  >
                                                    {fk.name} → {fk.referencedTable}
                                                  </div>
                                                ))}
                                              </TreeBranch>

                                              <TreeBranch
                                                label="Indexes"
                                                count={meta.indexes.length}
                                                icon={
                                                  <GitBranch className="w-3 h-3 text-cyan-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:idx`]
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:idx`)
                                                }
                                                indent={2}
                                              >
                                                {meta.indexes.map((idx) => (
                                                  <div
                                                    key={idx.name}
                                                    onClick={() =>
                                                      openTableTab(
                                                        conn.id,
                                                        tbl,
                                                        undefined,
                                                        {
                                                          subTab: "properties",
                                                          propSection: "indexes",
                                                          highlightedIndexName:
                                                            idx.name,
                                                        }
                                                      )
                                                    }
                                                    title={`View index ${idx.name} on ${tbl}`}
                                                    className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                                                  >
                                                    {idx.name}
                                                  </div>
                                                ))}
                                              </TreeBranch>

                                              <TreeBranch
                                                label="References"
                                                count={meta.references.length}
                                                icon={
                                                  <Link2 className="w-3 h-3 text-teal-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:refs`]
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:refs`)
                                                }
                                                indent={2}
                                              >
                                                {meta.references.map((r) => (
                                                  <div
                                                    key={r.name}
                                                    className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                                  >
                                                    {r.name}
                                                  </div>
                                                ))}
                                              </TreeBranch>

                                              <TreeBranch
                                                label="Triggers"
                                                count={meta.triggers.length}
                                                icon={
                                                  <Zap className="w-3 h-3 text-orange-400" />
                                                }
                                                isOpen={Boolean(
                                                  expanded[`${tKey}:trigs`]
                                                )}
                                                onToggle={() =>
                                                  toggle(`${tKey}:trigs`)
                                                }
                                                indent={2}
                                              >
                                                {meta.triggers.map((tr) => (
                                                  <div
                                                    key={tr.name}
                                                    className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                                  >
                                                    {tr.name}
                                                  </div>
                                                ))}
                                              </TreeBranch>
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </TreeBranch>

                              {/* Views */}
                              <TreeBranch
                                label="Views"
                                count={schema.views.length}
                                icon={<Eye className="w-3.5 h-3.5 text-indigo-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:views`])}
                                onToggle={() => toggle(`${conn.id}:views`)}
                              >
                                {schema.views.map((v) => (
                                  <div
                                    key={v}
                                    onClick={() => openTableTab(conn.id, v)}
                                    className="flex items-center gap-1.5 pl-10 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                                  >
                                    <Eye className="w-3 h-3 text-indigo-300" />
                                    <span className="truncate">{v}</span>
                                  </div>
                                ))}
                              </TreeBranch>

                              {/* Indexes */}
                              <TreeBranch
                                label="Indexes"
                                count={schema.indexes.length}
                                icon={<GitBranch className="w-3.5 h-3.5 text-cyan-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:indexes`])}
                                onToggle={() => toggle(`${conn.id}:indexes`)}
                              >
                                {schema.indexes.map((idx) => (
                                  <div
                                    key={`${idx.tableName}:${idx.name}`}
                                    onClick={() =>
                                      openTableTab(
                                        conn.id,
                                        idx.tableName,
                                        undefined,
                                        {
                                          subTab: "properties",
                                          propSection: "indexes",
                                          highlightedIndexName: idx.name,
                                        }
                                      )
                                    }
                                    title={`View index ${idx.name} on ${idx.tableName}`}
                                    className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                                  >
                                    {idx.name}
                                  </div>
                                ))}
                              </TreeBranch>

                              {/* Sequences */}
                              <TreeBranch
                                label="Sequences"
                                count={schema.sequences.length}
                                icon={<Hash className="w-3.5 h-3.5 text-teal-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:sequences`])}
                                onToggle={() => toggle(`${conn.id}:sequences`)}
                              >
                                {schema.sequences.map((seq) => (
                                  <div
                                    key={seq.name}
                                    className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                  >
                                    {seq.name}
                                  </div>
                                ))}
                              </TreeBranch>

                              {/* Table Triggers */}
                              <TreeBranch
                                label="Table Triggers"
                                count={schema.triggers.length}
                                icon={<Zap className="w-3.5 h-3.5 text-orange-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:triggers`])}
                                onToggle={() => toggle(`${conn.id}:triggers`)}
                              >
                                {schema.triggers.map((tr) => (
                                  <div
                                    key={`${tr.tableName}:${tr.name}`}
                                    className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                  >
                                    {tr.name}
                                  </div>
                                ))}
                              </TreeBranch>

                              {/* Data Types */}
                              <TreeBranch
                                label="Data Types"
                                count={schema.dataTypes.length}
                                icon={<Type className="w-3.5 h-3.5 text-pink-400" />}
                                isOpen={Boolean(expanded[`${conn.id}:datatypes`])}
                                onToggle={() => toggle(`${conn.id}:datatypes`)}
                              >
                                {schema.dataTypes.map((dt) => (
                                  <div
                                    key={dt.name}
                                    className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                                  >
                                    {dt.name}
                                  </div>
                                ))}
                              </TreeBranch>

                              {/* Prominent Extensions Node for PostgreSQL & MySQL */}
                              {supportsExtensions && (
                                <button
                                  onClick={() => openExtensionsTab(conn.id)}
                                  className="w-full flex items-center gap-1.5 pl-6 pr-2 py-1 mt-0.5 rounded-sm bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 font-medium border-l-2 border-purple-400"
                                >
                                  <Puzzle className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                  <span>Extensions</span>
                                  <span className="ml-auto text-[10px] px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-200">
                                    {schema.extensions.length}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })}

            {/* Root-level connections (not in any folder) */}
            {rootConnections.map((conn) => {
              const connKey = `conn:${conn.id}`;
              const isOpen = Boolean(expanded[connKey]);
              const isConnected = connectedIds.includes(conn.id);
              const isConnecting = connectingIds.includes(conn.id);
              const isActive = activeConnectionId === conn.id;
              const schema = schemas[conn.id];
              const supportsExtensions =
                conn.engine === "postgres" || conn.engine === "mysql";

              return (
                <div key={conn.id}>
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFolder(null);
                      setActiveConnectionId(conn.id);
                    }}
                    onDoubleClick={() => handleToggleConnection(conn)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveConnectionId(conn.id);
                      setContextMenu({
                        kind: "connection",
                        conn,
                        x: e.clientX,
                        y: e.clientY,
                      });
                      setActiveSubmenu(null);
                    }}
                    className={`group flex items-center gap-1.5 pl-2 pr-2 py-1 cursor-pointer ${
                      isActive
                        ? "bg-[#094771]/70 text-white"
                        : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                    }`}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleConnection(conn);
                      }}
                      className="p-0.5 hover:bg-white/10 rounded"
                    >
                      {isConnecting ? (
                        <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                      ) : isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#858585]" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#858585]" />
                      )}
                    </button>
                    <div className="relative">
                      <Database
                        className={`w-3.5 h-3.5 ${getEngineColor(conn.engine)}`}
                      />
                      {isConnected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute -right-0.5 -bottom-0.5 ring-1 ring-[#252526]" />
                      )}
                    </div>
                    <span className="truncate flex-1">{conn.name}</span>
                    <div className="hidden group-hover:flex items-center gap-0.5">
                      {isConnected && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            refreshSchema(conn.id);
                          }}
                          title="Refresh Schema"
                          className="p-0.5 rounded hover:bg-white/10"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isConnected) disconnect(conn.id);
                          else connect(conn.id);
                        }}
                        title={isConnected ? "Disconnect" : "Connect"}
                        className="p-0.5 rounded hover:bg-white/10 text-[10px] px-1"
                      >
                        {isConnected ? "Off" : "On"}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteConnection(conn.id);
                        }}
                        title="Delete Connection"
                        className="p-0.5 rounded hover:bg-rose-500/30 text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {isOpen && isConnected && schema && (
                    <div className="pl-2">
                      <TreeBranch
                        label="Tables"
                        count={schema.tables.length}
                        icon={<Table2 className="w-3.5 h-3.5 text-sky-400" />}
                        isOpen={Boolean(expanded[`${conn.id}:tables`])}
                        onToggle={() => toggle(`${conn.id}:tables`)}
                      >
                        {schema.tables.map((tbl) => {
                          const tKey = `table:${conn.id}:${tbl}`;
                          const tOpen = Boolean(expanded[tKey]);
                          const meta = tableMetadataCache[`${conn.id}::${tbl}`];
                          return (
                            <div key={tbl}>
                              <div
                                onClick={() => openTableTab(conn.id, tbl)}
                                className="flex items-center gap-1.5 pl-8 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                              >
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleTable(conn.id, tbl);
                                  }}
                                  className="p-0.5 -ml-1 hover:bg-white/10 rounded"
                                >
                                  {tOpen ? (
                                    <ChevronDown className="w-3 h-3 text-[#858585]" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3 text-[#858585]" />
                                  )}
                                </button>
                                <Table2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                                <span className="truncate">{tbl}</span>
                              </div>
                              {tOpen && (
                                <div className="pl-5">
                                  {!meta ? (
                                    <div className="pl-8 py-1 text-[11px] text-[#858585] flex items-center gap-1.5">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Loading...
                                    </div>
                                  ) : (
                                    <>
                                      <TreeBranch
                                        label="Columns"
                                        count={meta.columns.length}
                                        icon={<ListTree className="w-3 h-3 text-emerald-400" />}
                                        isOpen={Boolean(expanded[`${tKey}:cols`] ?? true)}
                                        onToggle={() => toggle(`${tKey}:cols`)}
                                        indent={2}
                                      >
                                        {meta.columns.map((col) => {
                                          const badge = getColumnBadge(col);
                                          return (
                                            <div
                                              key={col.name}
                                              className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e]"
                                            >
                                              <span className={`px-1 rounded text-[9px] font-mono font-semibold ${badge.color}`}>
                                                {badge.label}
                                              </span>
                                              <span className="truncate">{col.name}</span>
                                              {col.isPrimaryKey && (
                                                <KeyRound className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                              )}
                                              <span className="ml-auto text-[10px] text-[#7a7a7a] truncate max-w-[70px]">
                                                {col.dataType}
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </TreeBranch>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </TreeBranch>

                      <TreeBranch
                        label="Views"
                        count={schema.views.length}
                        icon={<Eye className="w-3.5 h-3.5 text-indigo-400" />}
                        isOpen={Boolean(expanded[`${conn.id}:views`])}
                        onToggle={() => toggle(`${conn.id}:views`)}
                      >
                        {schema.views.map((v) => (
                          <div
                            key={v}
                            onClick={() => openTableTab(conn.id, v)}
                            className="flex items-center gap-1.5 pl-10 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                          >
                            <Eye className="w-3 h-3 text-indigo-300" />
                            <span className="truncate">{v}</span>
                          </div>
                        ))}
                      </TreeBranch>

                      {supportsExtensions && (
                        <button
                          onClick={() => openExtensionsTab(conn.id)}
                          className="w-full flex items-center gap-1.5 pl-6 pr-2 py-1 mt-0.5 rounded-sm bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 font-medium border-l-2 border-purple-400"
                        >
                          <Puzzle className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                          <span>Extensions</span>
                          <span className="ml-auto text-[10px] px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-200">
                            {schema.extensions.length}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {!isCreatingFolder &&
              Object.keys(folderGroups).length === 0 &&
              rootConnections.length === 0 && (
                <div className="px-3 py-6 text-center text-[11px] text-[#858585]">
                  No connections or folders yet.
                  <br />
                  Right-click here to create one.
                </div>
              )}
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-2 text-xs text-[#cccccc]">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#094771]/50 text-white">
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            <span>General</span>
          </div>
          <p className="mt-2 px-2 text-[11px] text-[#858585]">
            Default workspace project containing all local &amp; online database
            connections and scripts.
          </p>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{
            position: "fixed",
            left: Math.min(contextMenu.x, window.innerWidth - 220),
            top: Math.min(contextMenu.y, window.innerHeight - 240),
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="z-50 w-48 py-1 rounded-md bg-[#252526] border border-[#454545] shadow-2xl text-xs text-[#d4d4d4] select-none"
        >
          {(contextMenu.kind === "empty" || contextMenu.kind === "folder") && (
            <>
              {/* Create Submenu */}
              <div
                className="relative"
                onMouseEnter={() => setActiveSubmenu("create")}
                onMouseLeave={() => setActiveSubmenu(null)}
              >
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                >
                  <span className="flex items-center gap-2">
                    <Plus className="w-3.5 h-3.5 text-[#3794ff]" />
                    <span>Create</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#858585]" />
                </button>

                {activeSubmenu === "create" && (
                  <div className="absolute left-full top-0 ml-0.5 w-44 py-1 rounded-md bg-[#252526] border border-[#454545] shadow-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        const targetFolder =
                          contextMenu.kind === "folder"
                            ? contextMenu.folderName
                            : "";
                        setContextMenu(null);
                        openNewConnectionModal(targetFolder);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                    >
                      <Database className="w-3.5 h-3.5 text-sky-400" />
                      <span>Connection</span>
                    </button>
                    <button
                      type="button"
                      onClick={startCreateFolder}
                      className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                      <span>New Folder</span>
                    </button>
                  </div>
                )}
              </div>

              {contextMenu.kind === "folder" && (
                <>
                  <div className="my-1 border-t border-[#3c3c3c]" />
                  <button
                    type="button"
                    onClick={() => startRenameFolder(contextMenu.folderName)}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Pencil className="w-3.5 h-3.5 text-[#cccccc]" />
                      <span>Rename</span>
                    </span>
                    <span className="text-[10px] text-[#858585]">F2</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = contextMenu.folderName;
                      setContextMenu(null);
                      void deleteFolder(target);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-rose-600/80 hover:text-white text-rose-400 text-left"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete folder</span>
                  </button>
                </>
              )}

              <div className="my-1 border-t border-[#3c3c3c]" />
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  void loadConnections();
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-[#cccccc]" />
                  <span>Refresh</span>
                </span>
                <span className="text-[10px] text-[#858585]">F5</span>
              </button>
            </>
          )}

          {contextMenu.kind === "connection" && (
            <>
              {connectedIds.includes(contextMenu.conn.id) ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const id = contextMenu.conn.id;
                      setContextMenu(null);
                      void disconnect(id);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                  >
                    <Unplug className="w-3.5 h-3.5 text-rose-400" />
                    <span>Disconnect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = contextMenu.conn.id;
                      setContextMenu(null);
                      void refreshSchema(id);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#cccccc]" />
                    <span>Refresh Schema</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const id = contextMenu.conn.id;
                    setContextMenu(null);
                    void connect(id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                >
                  <Plug className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Connect</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openSqlTab(id);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <FileCode2 className="w-3.5 h-3.5 text-purple-400" />
                <span>New SQL Script</span>
              </button>

              <div className="my-1 border-t border-[#3c3c3c]" />

              {/* Move to Folder Submenu */}
              <div
                className="relative"
                onMouseEnter={() => setActiveSubmenu("move")}
                onMouseLeave={() => setActiveSubmenu(null)}
              >
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                >
                  <span className="flex items-center gap-2">
                    <FolderInput className="w-3.5 h-3.5 text-amber-400" />
                    <span>Move to Folder</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#858585]" />
                </button>

                {activeSubmenu === "move" && (
                  <div className="absolute left-full top-0 ml-0.5 w-44 py-1 rounded-md bg-[#252526] border border-[#454545] shadow-2xl max-h-52 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        const id = contextMenu.conn.id;
                        setContextMenu(null);
                        void moveConnectionToFolder(id, "");
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                    >
                      <span className="text-[#969696]">(None / Root)</span>
                    </button>
                    {folders.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          const id = contextMenu.conn.id;
                          setContextMenu(null);
                          void moveConnectionToFolder(id, f);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                      >
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{f}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="my-1 border-t border-[#3c3c3c]" />

              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  void deleteConnection(id);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-rose-600/80 hover:text-white text-rose-400 text-left"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Connection</span>
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}

function TreeBranch({
  label,
  count,
  icon,
  isOpen,
  onToggle,
  indent = 1,
  children,
}: {
  label: string;
  count: number;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  indent?: number;
  children: React.ReactNode;
}) {
  const padClass = indent === 2 ? "pl-9" : "pl-5";
  return (
    <div>
      <button
        onClick={onToggle}
        className={`w-full flex items-center gap-1.5 ${padClass} pr-2 py-0.5 hover:bg-[#2a2d2e] text-[#cccccc]`}
      >
        {isOpen ? (
          <ChevronDown className="w-3 h-3 text-[#858585]" />
        ) : (
          <ChevronRight className="w-3 h-3 text-[#858585]" />
        )}
        {icon}
        <span className="truncate">{label}</span>
        <span className="ml-auto text-[10px] text-[#7a7a7a]">{count}</span>
      </button>
      {isOpen && children}
    </div>
  );
}
