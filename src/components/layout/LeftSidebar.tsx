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
  Layers,
  HardDrive,
  Server,
  Settings,
  Users,
  Box,
  Radio,
  Rss,
  Sigma,
  Braces,
  FileSpreadsheet,
} from "lucide-react";
import { useAppStore, makeDbConnectionId, getBaseConnectionId } from "../../store/useAppStore";
import type {
  ConnectionConfig,
  ColumnInfo,
  SchemaMetadata,
  SchemaObjectGroup,
} from "../../types";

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
  | { kind: "connection"; conn: ConnectionConfig; x: number; y: number }
  | { kind: "extensions"; conn: ConnectionConfig; x: number; y: number }
  | { kind: "roles"; conn: ConnectionConfig; x: number; y: number }
  | { kind: "tablespaces"; conn: ConnectionConfig; x: number; y: number }
  | { kind: "eventTriggers"; conn: ConnectionConfig; x: number; y: number };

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
    openEditConnectionModal,
    openInstallExtensionsModal,
    openCreateRoleModal,
    openCreateTablespaceModal,
    openCreateEventTriggerModal,
    setActiveConnectionId,
    connect,
    disconnect,
    switchDatabase,
    deleteConnection,
    refreshSchema,
    loadTableMetadata,
    openTableTab,
    openExtensionsTab,
    openDatabaseTab,
    openRoleTab,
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
      const ok = await connect(conn.id);
      if (ok) {
        setExpanded((prev) => ({
          ...prev,
          [key]: true,
          [`${conn.id}:databases`]: true,
          [`${conn.id}:tables`]: true,
          [`${conn.id}:schemas`]: true,
          [`${conn.id}:schema:public`]: true,
        }));
      }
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

  const renderTableItem = (
    conn: ConnectionConfig,
    tbl: string,
    extraIndent = 0
  ) => {
    const tKey = `table:${conn.id}:${tbl}`;
    const tOpen = Boolean(expanded[tKey]);
    const meta = tableMetadataCache[`${conn.id}::${tbl}`];
    const rowPad = extraIndent > 0 ? "pl-12" : "pl-8";
    const childIndent = extraIndent > 0 ? 3 : 2;
    const leafPad = extraIndent > 0 ? "pl-16" : "pl-14";

    return (
      <div key={tbl}>
        <div
          onClick={() => openTableTab(conn.id, tbl)}
          className={`flex items-center gap-1.5 ${rowPad} pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]`}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleTable(conn.id, tbl);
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
          <div className={extraIndent > 0 ? "pl-3" : "pl-5"}>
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
                  indent={childIndent}
                >
                  {meta.columns.map((col) => {
                    const badge = getColumnBadge(col);
                    return (
                      <div
                        key={col.name}
                        className={`flex items-center gap-1.5 ${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e]`}
                      >
                        <span
                          className={`px-1 rounded text-[9px] font-mono font-semibold ${badge.color}`}
                        >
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

                <TreeBranch
                  label="Keys"
                  count={meta.keys.length}
                  icon={<KeyRound className="w-3 h-3 text-amber-400" />}
                  isOpen={Boolean(expanded[`${tKey}:keys`])}
                  onToggle={() => toggle(`${tKey}:keys`)}
                  indent={childIndent}
                >
                  {meta.keys.map((k) => (
                    <div
                      key={k.name}
                      className={`${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] truncate`}
                    >
                      {k.name} ({k.columns.join(", ")})
                    </div>
                  ))}
                </TreeBranch>

                <TreeBranch
                  label="Foreign Keys"
                  count={meta.foreignKeys.length}
                  icon={<Link2 className="w-3 h-3 text-purple-400" />}
                  isOpen={Boolean(expanded[`${tKey}:fks`])}
                  onToggle={() => toggle(`${tKey}:fks`)}
                  indent={childIndent}
                >
                  {meta.foreignKeys.map((fk) => (
                    <div
                      key={fk.name}
                      className={`${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] truncate`}
                    >
                      {fk.name} → {fk.referencedTable}
                    </div>
                  ))}
                </TreeBranch>

                <TreeBranch
                  label="Indexes"
                  count={meta.indexes.length}
                  icon={<GitBranch className="w-3 h-3 text-cyan-400" />}
                  isOpen={Boolean(expanded[`${tKey}:idx`])}
                  onToggle={() => toggle(`${tKey}:idx`)}
                  indent={childIndent}
                >
                  {meta.indexes.map((idx) => (
                    <div
                      key={idx.name}
                      onClick={() =>
                        openTableTab(conn.id, tbl, undefined, {
                          subTab: "properties",
                          propSection: "indexes",
                          highlightedIndexName: idx.name,
                        })
                      }
                      title={`View index ${idx.name} on ${tbl}`}
                      className={`${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate`}
                    >
                      {idx.name}
                    </div>
                  ))}
                </TreeBranch>

                <TreeBranch
                  label="References"
                  count={meta.references.length}
                  icon={<Link2 className="w-3 h-3 text-teal-400" />}
                  isOpen={Boolean(expanded[`${tKey}:refs`])}
                  onToggle={() => toggle(`${tKey}:refs`)}
                  indent={childIndent}
                >
                  {meta.references.map((r) => (
                    <div
                      key={r.name}
                      className={`${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] truncate`}
                    >
                      {r.name}
                    </div>
                  ))}
                </TreeBranch>

                <TreeBranch
                  label="Triggers"
                  count={meta.triggers.length}
                  icon={<Zap className="w-3 h-3 text-orange-400" />}
                  isOpen={Boolean(expanded[`${tKey}:trigs`])}
                  onToggle={() => toggle(`${tKey}:trigs`)}
                  indent={childIndent}
                >
                  {meta.triggers.map((tr, idx) => (
                    <div
                      key={`${tr.name}:${tr.event ?? ""}:${idx}`}
                      onClick={() =>
                        openTableTab(conn.id, tbl, undefined, {
                          subTab: "properties",
                          propSection: "triggers",
                          highlightedTriggerName: tr.name,
                        })
                      }
                      title={`View trigger ${tr.name} on ${tbl}`}
                      className={`${leafPad} pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate`}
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
  };

  const renderSchemaGroup = (
    conn: ConnectionConfig,
    sg: SchemaObjectGroup
  ) => {
    const sKey = `${conn.id}:schema:${sg.name}`;
    const isSchemaOpen = Boolean(expanded[sKey]);
    return (
      <div key={sg.name}>
        <button
          onClick={() => toggle(sKey)}
          className="w-full flex items-center gap-1.5 pl-8 pr-2 py-0.5 hover:bg-[#2a2d2e] text-[#d4d4d4]"
        >
          {isSchemaOpen ? (
            <ChevronDown className="w-3 h-3 text-[#858585] shrink-0" />
          ) : (
            <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
          )}
          <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span
            className={`truncate ${
              sg.name === "public" ? "font-semibold text-white" : ""
            }`}
          >
            {sg.name}
          </span>
        </button>

        {isSchemaOpen && (
          <div>
            {/* Tables */}
            <TreeBranch
              label="Tables"
              count={sg.tables.length}
              icon={<Table2 className="w-3.5 h-3.5 text-sky-400" />}
              isOpen={Boolean(expanded[`${sKey}:tables`])}
              onToggle={() => toggle(`${sKey}:tables`)}
              indent={2}
            >
              {sg.tables.map((tbl) => renderTableItem(conn, tbl, 1))}
            </TreeBranch>

            {/* Foreign Tables */}
            <TreeBranch
              label="Foreign Tables"
              count={sg.foreignTables.length}
              icon={<Link2 className="w-3.5 h-3.5 text-sky-300" />}
              isOpen={Boolean(expanded[`${sKey}:foreignTables`])}
              onToggle={() => toggle(`${sKey}:foreignTables`)}
              indent={2}
            >
              {sg.foreignTables.map((ft) => (
                <div
                  key={ft}
                  onClick={() => openTableTab(conn.id, ft)}
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                >
                  {ft}
                </div>
              ))}
            </TreeBranch>

            {/* Views */}
            <TreeBranch
              label="Views"
              count={sg.views.length}
              icon={<Eye className="w-3.5 h-3.5 text-indigo-400" />}
              isOpen={Boolean(expanded[`${sKey}:views`])}
              onToggle={() => toggle(`${sKey}:views`)}
              indent={2}
            >
              {sg.views.map((v) => (
                <div
                  key={v}
                  onClick={() => openTableTab(conn.id, v)}
                  className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                >
                  <Eye className="w-3 h-3 text-indigo-300 shrink-0" />
                  <span className="truncate">{v}</span>
                </div>
              ))}
            </TreeBranch>

            {/* Materialized Views */}
            <TreeBranch
              label="Materialized Views"
              count={sg.materializedViews.length}
              icon={<Eye className="w-3.5 h-3.5 text-cyan-400" />}
              isOpen={Boolean(expanded[`${sKey}:matviews`])}
              onToggle={() => toggle(`${sKey}:matviews`)}
              indent={2}
            >
              {sg.materializedViews.map((mv) => (
                <div
                  key={mv}
                  onClick={() => openTableTab(conn.id, mv)}
                  className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 hover:bg-[#2a2d2e] cursor-pointer text-[#d4d4d4]"
                >
                  <Eye className="w-3 h-3 text-cyan-300 shrink-0" />
                  <span className="truncate">{mv}</span>
                </div>
              ))}
            </TreeBranch>

            {/* Indexes */}
            <TreeBranch
              label="Indexes"
              count={sg.indexes.length}
              icon={<GitBranch className="w-3.5 h-3.5 text-cyan-400" />}
              isOpen={Boolean(expanded[`${sKey}:indexes`])}
              onToggle={() => toggle(`${sKey}:indexes`)}
              indent={2}
            >
              {sg.indexes.map((idx) => (
                <div
                  key={`${idx.tableName}:${idx.name}`}
                  onClick={() =>
                    openTableTab(conn.id, idx.tableName, undefined, {
                      subTab: "properties",
                      propSection: "indexes",
                      highlightedIndexName: idx.name,
                    })
                  }
                  title={`View index ${idx.name} on ${idx.tableName}`}
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                >
                  {idx.name}
                </div>
              ))}
            </TreeBranch>

            {/* Functions */}
            <TreeBranch
              label="Functions"
              count={sg.functions.length}
              icon={<Braces className="w-3.5 h-3.5 text-amber-400" />}
              isOpen={Boolean(expanded[`${sKey}:functions`])}
              onToggle={() => toggle(`${sKey}:functions`)}
              indent={2}
            >
              {sg.functions.map((fn) => (
                <div
                  key={fn}
                  onClick={() =>
                    openSqlTab(
                      conn.id,
                      `SELECT pg_get_functiondef(p.oid)\nFROM pg_proc p\nJOIN pg_namespace n ON n.oid = p.pronamespace\nWHERE n.nspname = '${sg.name.replace(/'/g, "''")}' AND p.proname = '${fn.replace(/'/g, "''")}';`,
                      `${fn}.sql`
                    )
                  }
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                >
                  {fn}
                </div>
              ))}
            </TreeBranch>

            {/* Sequences */}
            <TreeBranch
              label="Sequences"
              count={sg.sequences.length}
              icon={<Hash className="w-3.5 h-3.5 text-teal-400" />}
              isOpen={Boolean(expanded[`${sKey}:sequences`])}
              onToggle={() => toggle(`${sKey}:sequences`)}
              indent={2}
            >
              {sg.sequences.map((seq) => (
                <div
                  key={seq.name}
                  onClick={() =>
                    openSqlTab(
                      conn.id,
                      `SELECT * FROM "${sg.name.replace(/"/g, '""')}"."${seq.name.replace(/"/g, '""')}";\n\n-- Sequence metadata\nSELECT * FROM pg_sequences WHERE schemaname = '${sg.name.replace(/'/g, "''")}' AND sequencename = '${seq.name.replace(/'/g, "''")}';`,
                      `${seq.name}.sql`
                    )
                  }
                  title={`Inspect sequence ${seq.name}`}
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
                >
                  {seq.name}
                </div>
              ))}
            </TreeBranch>

            {/* Data types */}
            <TreeBranch
              label="Data types"
              count={sg.dataTypes.length}
              icon={<Type className="w-3.5 h-3.5 text-pink-400" />}
              isOpen={Boolean(expanded[`${sKey}:datatypes`])}
              onToggle={() => toggle(`${sKey}:datatypes`)}
              indent={2}
            >
              {sg.dataTypes.map((dt) => (
                <div
                  key={dt.name}
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                >
                  {dt.name}
                </div>
              ))}
            </TreeBranch>

            {/* Aggregate functions */}
            <TreeBranch
              label="Aggregate functions"
              count={sg.aggregateFunctions.length}
              icon={<Sigma className="w-3.5 h-3.5 text-violet-400" />}
              isOpen={Boolean(expanded[`${sKey}:aggregates`])}
              onToggle={() => toggle(`${sKey}:aggregates`)}
              indent={2}
            >
              {sg.aggregateFunctions.map((agg) => (
                <div
                  key={agg}
                  className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
                >
                  {agg}
                </div>
              ))}
            </TreeBranch>
          </div>
        )}
      </div>
    );
  };

  const renderPostgresTree = (conn: ConnectionConfig, schema: SchemaMetadata) => {
    const installedExtensions = schema.extensions.filter((e) => e.installed);
    const eventTriggers = schema.eventTriggers ?? [];
    const publications = schema.publications ?? [];
    const subscriptions = schema.subscriptions ?? [];
    const tablespaces = schema.tablespaces ?? [];
    const foreignDataWrappers = schema.foreignDataWrappers ?? [];
    const foreignServers = schema.foreignServers ?? [];
    const settings = schema.settings ?? [];
    const roles = schema.roles ?? [];

    return (
      <>
        {/* Schemas */}
        <TreeBranch
          label="Schemas"
          count={schema.schemas?.length ?? 0}
          icon={<Layers className="w-3.5 h-3.5 text-sky-400" />}
          isOpen={Boolean(expanded[`${conn.id}:schemas`] ?? true)}
          onToggle={() => toggle(`${conn.id}:schemas`)}
        >
          {(schema.schemas ?? []).map((sg) => renderSchemaGroup(conn, sg))}
        </TreeBranch>

        {/* Event Triggers */}
        <TreeBranch
          label="Event Triggers"
          count={eventTriggers.length}
          icon={<Zap className="w-3.5 h-3.5 text-orange-400" />}
          isOpen={Boolean(expanded[`${conn.id}:eventTriggers`])}
          onToggle={() => toggle(`${conn.id}:eventTriggers`)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({
              kind: "eventTriggers",
              conn,
              x: e.clientX,
              y: e.clientY,
            });
            setActiveSubmenu(null);
          }}
        >
          {eventTriggers.map((et) => (
            <div
              key={et}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
            >
              {et}
            </div>
          ))}
        </TreeBranch>

        {/* Publications */}
        <TreeBranch
          label="Publications"
          count={publications.length}
          icon={<Radio className="w-3.5 h-3.5 text-sky-400" />}
          isOpen={Boolean(expanded[`${conn.id}:publications`])}
          onToggle={() => toggle(`${conn.id}:publications`)}
        >
          {publications.map((pub) => (
            <div
              key={pub}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
            >
              {pub}
            </div>
          ))}
        </TreeBranch>

        {/* Subscriptions */}
        <TreeBranch
          label="Subscriptions"
          count={subscriptions.length}
          icon={<Rss className="w-3.5 h-3.5 text-emerald-400" />}
          isOpen={Boolean(expanded[`${conn.id}:subscriptions`])}
          onToggle={() => toggle(`${conn.id}:subscriptions`)}
        >
          {subscriptions.map((sub) => (
            <div
              key={sub}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
            >
              {sub}
            </div>
          ))}
        </TreeBranch>

        {/* Extensions (expandable installed list + right-click / '+' to install) */}
        <div>
          <div
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({
                kind: "extensions",
                conn,
                x: e.clientX,
                y: e.clientY,
              });
              setActiveSubmenu(null);
            }}
            className="group flex items-center gap-1.5 pl-5 pr-2 py-0.5 hover:bg-[#2a2d2e] text-[#cccccc] cursor-pointer"
            onClick={() => toggle(`${conn.id}:extensions`)}
          >
            {expanded[`${conn.id}:extensions`] ? (
              <ChevronDown className="w-3 h-3 text-[#858585] shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
            )}
            <Puzzle className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span className="truncate flex-1">Extensions</span>
            <button
              type="button"
              title="Install Extension..."
              onClick={(e) => {
                e.stopPropagation();
                openInstallExtensionsModal(conn.id);
              }}
              className="p-0.5 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <Plus className="w-3 h-3" />
            </button>
            <span className="text-[10px] text-[#7a7a7a]">
              {installedExtensions.length}
            </span>
          </div>
          {expanded[`${conn.id}:extensions`] && (
            <div>
              {installedExtensions.map((ext) => (
                <div
                  key={ext.name}
                  onClick={() => openDatabaseTab(conn.id, "extensions")}
                  title={`${ext.name} ${ext.installedVersion ?? ""}${ext.description ? ` — ${ext.description}` : ""}`}
                  className="flex items-center gap-1.5 pl-10 pr-2 py-0.5 text-[11px] text-[#d4d4d4] hover:bg-[#2a2d2e] cursor-pointer"
                >
                  <Box className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate">{ext.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Storage -> Tablespaces */}
        <TreeBranch
          label="Storage"
          count={tablespaces.length}
          icon={<HardDrive className="w-3.5 h-3.5 text-amber-400" />}
          isOpen={Boolean(expanded[`${conn.id}:storage`])}
          onToggle={() => toggle(`${conn.id}:storage`)}
        >
          <TreeBranch
            label="Tablespaces"
            count={tablespaces.length}
            icon={<Folder className="w-3.5 h-3.5 text-sky-400" />}
            isOpen={Boolean(expanded[`${conn.id}:tablespaces`] ?? true)}
            onToggle={() => toggle(`${conn.id}:tablespaces`)}
            indent={2}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({
                kind: "tablespaces",
                conn,
                x: e.clientX,
                y: e.clientY,
              });
              setActiveSubmenu(null);
            }}
          >
            {tablespaces.map((ts) => (
              <div
                key={ts}
                onClick={() =>
                  openSqlTab(
                    conn.id,
                    `SELECT spcname, pg_tablespace_location(oid) AS location, pg_size_pretty(pg_tablespace_size(oid)) AS size\nFROM pg_tablespace\nWHERE spcname = '${ts.replace(/'/g, "''")}';`,
                    `${ts}.sql`
                  )
                }
                className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 text-[11px] text-[#d4d4d4] hover:bg-[#2a2d2e] cursor-pointer"
              >
                <Table2 className="w-3 h-3 text-sky-300 shrink-0" />
                <span className="truncate">{ts}</span>
              </div>
            ))}
          </TreeBranch>
        </TreeBranch>

        {/* System Info */}
        <TreeBranch
          label="System Info"
          count={
            foreignDataWrappers.length + foreignServers.length + settings.length
          }
          icon={<Server className="w-3.5 h-3.5 text-teal-400" />}
          isOpen={Boolean(expanded[`${conn.id}:sysinfo`])}
          onToggle={() => toggle(`${conn.id}:sysinfo`)}
        >
          <TreeBranch
            label="Foreign data wrappers"
            count={foreignDataWrappers.length}
            icon={<Folder className="w-3.5 h-3.5 text-[#969696]" />}
            isOpen={Boolean(expanded[`${conn.id}:fdw`])}
            onToggle={() => toggle(`${conn.id}:fdw`)}
            indent={2}
          >
            {foreignDataWrappers.map((fdw) => (
              <div
                key={fdw}
                className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
              >
                {fdw}
              </div>
            ))}
          </TreeBranch>

          <TreeBranch
            label="Foreign servers"
            count={foreignServers.length}
            icon={<Folder className="w-3.5 h-3.5 text-[#969696]" />}
            isOpen={Boolean(expanded[`${conn.id}:fservers`])}
            onToggle={() => toggle(`${conn.id}:fservers`)}
            indent={2}
          >
            {foreignServers.map((fs) => (
              <div
                key={fs}
                className="pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] truncate"
              >
                {fs}
              </div>
            ))}
          </TreeBranch>

          <TreeBranch
            label="Settings"
            count={settings.length}
            icon={<Settings className="w-3.5 h-3.5 text-[#969696]" />}
            isOpen={Boolean(expanded[`${conn.id}:settings`])}
            onToggle={() => toggle(`${conn.id}:settings`)}
            indent={2}
          >
            {settings.map((st) => (
              <div
                key={st.name}
                onClick={() =>
                  openSqlTab(
                    conn.id,
                    `SELECT name, setting, unit, category, short_desc\nFROM pg_settings\nWHERE name = '${st.name.replace(/'/g, "''")}';`,
                    `setting_${st.name}.sql`
                  )
                }
                title={`${st.name} = ${st.value}`}
                className="flex items-center gap-1.5 pl-14 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer"
              >
                <span className="truncate">{st.name}</span>
                <span className="ml-auto text-[10px] text-[#7a7a7a] truncate max-w-[70px]">
                  {st.value}
                </span>
              </div>
            ))}
          </TreeBranch>
        </TreeBranch>

        {/* Roles */}
        <TreeBranch
          label="Roles"
          count={roles.length}
          icon={<Users className="w-3.5 h-3.5 text-emerald-400" />}
          isOpen={Boolean(expanded[`${conn.id}:roles`])}
          onToggle={() => toggle(`${conn.id}:roles`)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setContextMenu({
              kind: "roles",
              conn,
              x: e.clientX,
              y: e.clientY,
            });
            setActiveSubmenu(null);
          }}
        >
          {roles.map((role) => (
            <div
              key={role.name}
              onClick={() => openRoleTab(conn.id, role.name)}
              title={`${role.name}${role.isSuperuser ? " (superuser)" : ""}${role.canLogin ? " (login)" : ""}`}
              className="flex items-center gap-1.5 pl-10 pr-2 py-0.5 text-[11px] text-[#d4d4d4] hover:bg-[#2a2d2e] cursor-pointer"
            >
              <Users className="w-3 h-3 text-emerald-300 shrink-0" />
              <span className="truncate">{role.name}</span>
              {role.isSuperuser && (
                <span className="ml-auto text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">
                  SU
                </span>
              )}
            </div>
          ))}
        </TreeBranch>
      </>
    );
  };

  const renderFlatTree = (conn: ConnectionConfig, schema: SchemaMetadata) => {
    const supportsExtensions =
      conn.engine === "postgres" || conn.engine === "mysql";
    return (
      <>
        <TreeBranch
          label="Tables"
          count={schema.tables.length}
          icon={<Table2 className="w-3.5 h-3.5 text-sky-400" />}
          isOpen={Boolean(expanded[`${conn.id}:tables`])}
          onToggle={() => toggle(`${conn.id}:tables`)}
        >
          {schema.tables.map((tbl) => renderTableItem(conn, tbl, 0))}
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
                openTableTab(conn.id, idx.tableName, undefined, {
                  subTab: "properties",
                  propSection: "indexes",
                  highlightedIndexName: idx.name,
                })
              }
              title={`View index ${idx.name} on ${idx.tableName}`}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
            >
              {idx.name}
            </div>
          ))}
        </TreeBranch>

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
              onClick={() => {
                const sql =
                  conn.engine === "sqlite"
                    ? `SELECT * FROM sqlite_sequence WHERE name = '${seq.name.replace(/'/g, "''")}';`
                    : `SELECT * FROM \`${seq.name.replace(/`/g, "``")}\`;`;
                openSqlTab(conn.id, sql, `${seq.name}.sql`);
              }}
              title={`Inspect sequence ${seq.name}`}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
            >
              {seq.name}
            </div>
          ))}
        </TreeBranch>

        <TreeBranch
          label="Table Triggers"
          count={schema.triggers.length}
          icon={<Zap className="w-3.5 h-3.5 text-orange-400" />}
          isOpen={Boolean(expanded[`${conn.id}:triggers`])}
          onToggle={() => toggle(`${conn.id}:triggers`)}
        >
          {schema.triggers.map((tr, idx) => (
            <div
              key={`${tr.tableName}:${tr.name}:${tr.event ?? ""}:${idx}`}
              onClick={() =>
                openTableTab(conn.id, tr.tableName, undefined, {
                  subTab: "properties",
                  propSection: "triggers",
                  highlightedTriggerName: tr.name,
                })
              }
              title={`View trigger ${tr.name} on ${tr.tableName}`}
              className="pl-10 pr-2 py-0.5 text-[11px] text-[#cccccc] hover:bg-[#2a2d2e] cursor-pointer truncate"
            >
              {tr.name}
            </div>
          ))}
        </TreeBranch>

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
      </>
    );
  };

  const renderConnectionNode = (conn: ConnectionConfig, isRoot: boolean) => {
    const connKey = `conn:${conn.id}`;
    const isOpen = Boolean(expanded[connKey]);
    const isConnected = connectedIds.includes(conn.id);
    const isConnecting = connectingIds.includes(conn.id);
    const isActive = activeConnectionId
      ? getBaseConnectionId(activeConnectionId) === conn.id
      : false;
    const schema = schemas[conn.id];
    const hasPostgresSchemas =
      (conn.engine === "postgres" || conn.engine === "redshift") &&
      schema &&
      Array.isArray(schema.schemas) &&
      schema.schemas.length > 0;

    return (
      <div key={conn.id}>
        <div
          onClick={(e) => {
            e.stopPropagation();
            setSelectedFolder(null);
            setActiveConnectionId(conn.id);
          }}
          onDoubleClick={() => void handleToggleConnection(conn)}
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
          className={`group flex items-center gap-1.5 ${
            isRoot ? "pl-2" : "pl-5"
          } pr-2 py-1 cursor-pointer ${
            isActive
              ? "bg-[#094771]/70 text-white"
              : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
          }`}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleConnection(conn);
            }}
            className={`p-0.5 ${isRoot ? "" : "-ml-1"} hover:bg-white/10 rounded`}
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
        </div>

        {isOpen && isConnected && schema && (
          <div className={isRoot ? "pl-2" : "pl-4"}>
            {conn.advanced?.showAllDatabases &&
            conn.engine !== "sqlite" &&
            Array.isArray(schema.databases) &&
            schema.databases.length > 0 ? (
              <TreeBranch
                label="Databases"
                count={schema.databases.length}
                icon={<Database className="w-3.5 h-3.5 text-sky-400" />}
                isOpen={Boolean(expanded[`${conn.id}:databases`] ?? true)}
                onToggle={() => toggle(`${conn.id}:databases`)}
              >
                {schema.databases.map((dbName) => {
                  const dbConnId = makeDbConnectionId(conn.id, dbName);
                  const dbSchema = schemas[dbConnId];
                  const isDbConnected = connectedIds.includes(dbConnId) && Boolean(dbSchema);
                  const isDbConnecting = connectingIds.includes(dbConnId);
                  const isActiveDb = activeConnectionId === dbConnId;
                  const dbKey = `${conn.id}:db:${dbName}`;
                  const dbOpen =
                    isDbConnected &&
                    Boolean(expanded[dbKey] ?? (dbName === schema.databaseName));
                  const handleSelectDb = async () => {
                    if (isDbConnected) {
                      setActiveConnectionId(dbConnId);
                      toggle(dbKey);
                    } else {
                      const ok = await switchDatabase(conn.id, dbName);
                      if (ok) {
                        setExpanded((prev) => ({
                          ...prev,
                          [dbKey]: true,
                          [`${dbConnId}:schemas`]: true,
                          [`${dbConnId}:tables`]: true,
                          [`${dbConnId}:schema:public`]: true,
                        }));
                      }
                    }
                  };
                  const scopedConn: ConnectionConfig = {
                    ...conn,
                    id: dbConnId,
                    database: dbName,
                  };
                  return (
                    <div key={dbName}>
                      <div
                        onClick={() => void handleSelectDb()}
                        title={
                          isDbConnected
                            ? `${dbName} (connected)`
                            : `Click to connect to database "${dbName}"`
                        }
                        className={`flex items-center gap-1.5 pl-7 pr-2 py-0.5 cursor-pointer ${
                          isActiveDb
                            ? "text-white font-medium bg-[#37373d]/60 hover:bg-[#2a2d2e]"
                            : isDbConnected
                              ? "text-white hover:bg-[#2a2d2e]"
                              : "text-[#b0b0b0] hover:bg-[#2a2d2e] hover:text-white"
                        }`}
                      >
                        {dbOpen ? (
                          <ChevronDown className="w-3 h-3 text-[#858585] shrink-0" />
                        ) : (
                          <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
                        )}
                        <div className="relative shrink-0">
                          <Database
                            className={`w-3.5 h-3.5 ${
                              isDbConnected
                                ? getEngineColor(conn.engine)
                                : "text-[#7a7a7a]"
                            }`}
                          />
                          {isDbConnected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 absolute -right-0.5 -bottom-0.5 ring-1 ring-[#252526]" />
                          )}
                        </div>
                        <span className="truncate flex-1">
                          {dbName}
                          {isDbConnecting ? " (connecting...)" : ""}
                        </span>
                      </div>
                      {dbOpen && dbSchema && (
                        <div className="pl-3">
                          {hasPostgresSchemas
                            ? renderPostgresTree(scopedConn, dbSchema)
                            : renderFlatTree(scopedConn, dbSchema)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </TreeBranch>
            ) : hasPostgresSchemas ? (
              renderPostgresTree(conn, schema)
            ) : (
              renderFlatTree(conn, schema)
            )}
          </div>
        )}
      </div>
    );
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
              const isEmptyArea =
                e.target === e.currentTarget ||
                Boolean((e.target as HTMLElement).closest("[data-empty-area]"));
              if (!isEmptyArea) {
                setContextMenu(null);
                setActiveSubmenu(null);
                return;
              }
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
                    items.map((conn) => renderConnectionNode(conn, false))}
                </div>
              );
            })}

            {/* Root-level connections (not in any folder) */}
            {rootConnections.map((conn) => renderConnectionNode(conn, true))}

            {!isCreatingFolder &&
              Object.keys(folderGroups).length === 0 &&
              rootConnections.length === 0 && (
                <div
                  data-empty-area="true"
                  className="px-3 py-6 text-center text-[11px] text-[#858585]"
                >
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
            top: Math.min(contextMenu.y, window.innerHeight - 280),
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
                  <button
                    type="button"
                    onClick={() => {
                      const id = contextMenu.conn.id;
                      setContextMenu(null);
                      openDatabaseTab(id, "extensions");
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                  >
                    <Database className="w-3.5 h-3.5 text-sky-400" />
                    <span>Database Properties</span>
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
                  const target = contextMenu.conn;
                  setContextMenu(null);
                  openEditConnectionModal(target);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-sky-400" />
                <span>Edit Connection</span>
              </button>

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

          {contextMenu.kind === "extensions" && (
            <>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openInstallExtensionsModal(id);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <Plus className="w-3.5 h-3.5 text-purple-400" />
                <span>Install Extension...</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openDatabaseTab(id, "extensions");
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <Puzzle className="w-3.5 h-3.5 text-sky-400" />
                <span>Manage Extensions</span>
              </button>
              <div className="my-1 border-t border-[#3c3c3c]" />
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
                <span>Refresh</span>
              </button>
            </>
          )}

          {contextMenu.kind === "roles" && (
            <>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openCreateRoleModal(id);
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Create New Role</span>
                </span>
                <span className="text-[10px] text-[#858585]">⌘N</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openDatabaseTab(id, "roles");
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  <span>View Roles</span>
                </span>
                <span className="text-[10px] text-[#858585]">F4</span>
              </button>
            </>
          )}

          {contextMenu.kind === "tablespaces" && (
            <>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openCreateTablespaceModal(id);
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>Create New Tablespace</span>
                </span>
                <span className="text-[10px] text-[#858585]">⌘N</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openDatabaseTab(id, "storage");
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                  <span>View Tablespaces</span>
                </span>
                <span className="text-[10px] text-[#858585]">F4</span>
              </button>
            </>
          )}

          {contextMenu.kind === "eventTriggers" && (
            <>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openCreateEventTriggerModal(id);
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5 text-orange-400" />
                  <span>Create New Event Trigger</span>
                </span>
                <span className="text-[10px] text-[#858585]">⌘N</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = contextMenu.conn.id;
                  setContextMenu(null);
                  openDatabaseTab(id, "eventTriggers");
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
              >
                <span className="flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-sky-400" />
                  <span>View Event Triggers</span>
                </span>
                <span className="text-[10px] text-[#858585]">F4</span>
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
  onContextMenu,
  children,
}: {
  label: string;
  count: number;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  indent?: number;
  onContextMenu?: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  const padClass =
    indent === 3 ? "pl-12" : indent === 2 ? "pl-9" : "pl-5";
  return (
    <div>
      <button
        onClick={onToggle}
        onContextMenu={onContextMenu}
        className={`w-full flex items-center gap-1.5 ${padClass} pr-2 py-0.5 hover:bg-[#2a2d2e] text-[#cccccc]`}
      >
        {isOpen ? (
          <ChevronDown className="w-3 h-3 text-[#858585] shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
        )}
        {icon}
        <span className="truncate">{label}</span>
        <span className="ml-auto text-[10px] text-[#7a7a7a]">{count}</span>
      </button>
      {isOpen && children}
    </div>
  );
}
