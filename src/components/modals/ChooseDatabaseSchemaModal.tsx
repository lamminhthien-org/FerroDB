import React, { useEffect, useMemo, useState } from "react";
import {
  Database,
  Layers,
  Loader2,
  Search,
  Server,
  X,
  Check,
  AlertCircle,
} from "lucide-react";
import {
  getBaseConnectionId,
  getScopedDatabaseName,
  makeDbConnectionId,
  useAppStore,
} from "../../store/useAppStore";

interface ChooseDatabaseSchemaModalProps {
  connectionId: string;
  currentSchema?: string;
  onSelect: (nextConnectionId: string, nextSchema?: string) => void;
  onClose: () => void;
}

export const ChooseDatabaseSchemaModal: React.FC<
  ChooseDatabaseSchemaModalProps
> = ({ connectionId, currentSchema, onSelect, onClose }) => {
  const connections = useAppStore((s) => s.connections);
  const connectedIds = useAppStore((s) => s.connectedIds);
  const schemasMap = useAppStore((s) => s.schemas);
  const connect = useAppStore((s) => s.connect);
  const switchDatabase = useAppStore((s) => s.switchDatabase);

  const baseId = getBaseConnectionId(connectionId);
  const conn = connections.find((c) => c.id === baseId) ?? null;

  const initialDb =
    getScopedDatabaseName(connectionId) ??
    schemasMap[connectionId]?.databaseName ??
    schemasMap[baseId]?.databaseName ??
    conn?.database ??
    "";

  const [selectedDb, setSelectedDb] = useState<string>(initialDb);
  const [selectedSchema, setSelectedSchema] = useState<string>(
    currentSchema ?? ""
  );
  const [dbFilter, setDbFilter] = useState("");
  const [schemaFilter, setSchemaFilter] = useState("");
  const [loadingDb, setLoadingDb] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Ensure the base connection is connected so we have the database list
  useEffect(() => {
    let active = true;
    const isAnyConnected =
      connectedIds.includes(connectionId) || connectedIds.includes(baseId);
    if (!isAnyConnected && baseId) {
      setLoadingDb(initialDb || baseId);
      setError(null);
      connect(baseId)
        .then((ok) => {
          if (!active) return;
          if (!ok) {
            setError("Failed to connect to database server.");
          }
        })
        .finally(() => {
          if (active) setLoadingDb(null);
        });
    }
    return () => {
      active = false;
    };
  }, [baseId, connectionId, connectedIds, connect, initialDb]);

  // Collect known databases for this connection
  const databases = useMemo(() => {
    const set = new Set<string>();
    const scopedMeta = selectedDb
      ? schemasMap[makeDbConnectionId(baseId, selectedDb)]
      : undefined;
    const activeMeta = schemasMap[connectionId];
    const baseMeta = schemasMap[baseId];

    for (const meta of [activeMeta, baseMeta, scopedMeta]) {
      if (meta?.databaseName) set.add(meta.databaseName);
      if (meta?.databases) {
        for (const d of meta.databases) {
          if (d) set.add(d);
        }
      }
    }
    if (conn?.database) set.add(conn.database);
    if (initialDb) set.add(initialDb);

    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [schemasMap, baseId, connectionId, selectedDb, conn?.database, initialDb]);

  // Keep selectedDb synced if initialDb was empty before connect
  useEffect(() => {
    if (!selectedDb && databases.length > 0) {
      setSelectedDb(databases[0]);
    }
  }, [selectedDb, databases]);

  const selectedDbConnId = selectedDb
    ? makeDbConnectionId(baseId, selectedDb)
    : connectionId;

  const selectedDbMeta =
    schemasMap[selectedDbConnId] ??
    (schemasMap[baseId]?.databaseName === selectedDb
      ? schemasMap[baseId]
      : undefined) ??
    (schemasMap[connectionId]?.databaseName === selectedDb
      ? schemasMap[connectionId]
      : undefined);

  const availableSchemas = useMemo(() => {
    return selectedDbMeta?.schemas ?? [];
  }, [selectedDbMeta]);

  // When selectedDb changes and its schema list loads, default selectedSchema to "public" or first schema
  useEffect(() => {
    if (availableSchemas.length === 0) {
      setSelectedSchema("");
      return;
    }
    setSelectedSchema((prev) => {
      if (prev && availableSchemas.some((s) => s.name === prev)) return prev;
      const pub = availableSchemas.find((s) => s.name === "public");
      return pub ? pub.name : availableSchemas[0].name;
    });
  }, [availableSchemas]);

  const filteredDatabases = useMemo(() => {
    const q = dbFilter.trim().toLowerCase();
    if (!q) return databases;
    return databases.filter((db) => db.toLowerCase().includes(q));
  }, [databases, dbFilter]);

  const filteredSchemas = useMemo(() => {
    const q = schemaFilter.trim().toLowerCase();
    if (!q) return availableSchemas;
    return availableSchemas.filter((sc) => sc.name.toLowerCase().includes(q));
  }, [availableSchemas, schemaFilter]);

  const handleSelectDatabase = async (dbName: string) => {
    setSelectedDb(dbName);
    setError(null);
    const dbConnId = makeDbConnectionId(baseId, dbName);
    if (schemasMap[dbConnId]) {
      return;
    }
    setLoadingDb(dbName);
    try {
      const ok = await switchDatabase(baseId, dbName);
      if (!ok) {
        setError(`Could not connect to database "${dbName}".`);
      }
    } finally {
      setLoadingDb(null);
    }
  };

  const handleConfirm = async (overrideDb?: string, overrideSchema?: string) => {
    const dbName = overrideDb ?? selectedDb;
    if (!dbName) {
      onClose();
      return;
    }
    const dbConnId = makeDbConnectionId(baseId, dbName);
    let targetConnId = dbConnId;

    // Ensure target database connection is active in backend before applying
    if (!connectedIds.includes(dbConnId)) {
      if (
        connectedIds.includes(baseId) &&
        schemasMap[baseId]?.databaseName === dbName
      ) {
        targetConnId = baseId;
      } else {
        setLoadingDb(dbName);
        setError(null);
        const ok = await switchDatabase(baseId, dbName);
        setLoadingDb(null);
        if (!ok) {
          setError(`Could not switch to database "${dbName}".`);
          return;
        }
      }
    }

    const finalSchema =
      overrideSchema !== undefined
        ? overrideSchema || undefined
        : selectedSchema || undefined;
    onSelect(targetConnId, finalSchema);
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const hostLabel = conn?.host
    ? `${conn.host}${conn.port ? `:${conn.port}` : ""}`
    : conn?.database ?? "";

  const previewLabel = selectedSchema
    ? `${selectedSchema}@${selectedDb}`
    : selectedDb || "None";

  const supportsSchemas =
    conn?.engine === "postgres" ||
    conn?.engine === "redshift" ||
    availableSchemas.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose Database/Schema"
        className="w-[740px] max-w-[94vw] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden text-xs text-[#d4d4d4]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#2d2d30] border-b border-[#3c3c3c]">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 text-[#3794ff] shrink-0" />
            <span className="font-semibold text-sm text-white">
              Choose Database/Schema
            </span>
            {conn && (
              <span className="flex items-center gap-1 text-[11px] text-[#969696] truncate ml-1">
                <span>—</span>
                <Server className="w-3 h-3 shrink-0" />
                <span className="text-[#cccccc] font-medium truncate">
                  {conn.name}
                </span>
                {hostLabel && (
                  <span className="text-[#858585] truncate">({hostLabel})</span>
                )}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error banner */}
        {error && (
          <div className="flex items-center gap-2 px-4 py-2 bg-[#402529] border-b border-[#f75464]/40 text-[#f75464]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
        )}

        {/* Two-pane body (DBeaver style: Databases on left, Schemas on right) */}
        <div className="grid grid-cols-2 divide-x divide-[#3c3c3c] h-[360px]">
          {/* Left Pane: Databases */}
          <div className="flex flex-col min-h-0">
            <div className="grid grid-cols-[1fr_90px] px-3 py-1.5 bg-[#2d2d30] border-b border-[#3c3c3c] text-[11px] font-medium text-[#9da0a8]">
              <span>Name</span>
              <span>Status</span>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {filteredDatabases.length === 0 ? (
                <div className="px-3 py-6 text-center text-[#858585]">
                  No databases found
                </div>
              ) : (
                filteredDatabases.map((dbName) => {
                  const isSelected = dbName === selectedDb;
                  const isCurrent = dbName === initialDb;
                  const isDbConnected =
                    connectedIds.includes(makeDbConnectionId(baseId, dbName)) ||
                    (connectedIds.includes(baseId) &&
                      schemasMap[baseId]?.databaseName === dbName);

                  return (
                    <button
                      key={dbName}
                      type="button"
                      onClick={() => void handleSelectDatabase(dbName)}
                      onDoubleClick={() => {
                        if (!supportsSchemas) {
                          void handleConfirm(dbName, "");
                        }
                      }}
                      className={`w-full grid grid-cols-[1fr_90px] items-center px-3 py-1.5 text-left transition-colors ${
                        isSelected
                          ? "bg-[#094771] text-white"
                          : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Database
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? "text-sky-300" : "text-sky-400"
                          }`}
                        />
                        <span
                          className={`truncate ${
                            isCurrent ? "font-semibold" : ""
                          }`}
                        >
                          {dbName}
                        </span>
                      </span>
                      <span
                        className={`text-[10px] truncate ${
                          isSelected
                            ? "text-sky-200"
                            : isDbConnected
                            ? "text-emerald-400"
                            : "text-[#858585]"
                        }`}
                      >
                        {isCurrent
                          ? "Active"
                          : isDbConnected
                          ? "Connected"
                          : ""}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            {/* Bottom filter bar for Databases */}
            <div className="flex items-center gap-2 px-3 py-2 bg-[#2d2d30] border-t border-[#3c3c3c]">
              <span
                className="text-[11px] font-medium text-[#cccccc] truncate max-w-[110px]"
                title={selectedDb}
              >
                {selectedDb || "—"}
              </span>
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-[#858585] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dbFilter}
                  onChange={(e) => setDbFilter(e.target.value)}
                  placeholder="Filter databases..."
                  className="w-full h-6 pl-6 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
                />
              </div>
            </div>
          </div>

          {/* Right Pane: Schemas */}
          <div className="flex flex-col min-h-0">
            <div className="grid grid-cols-[1fr_130px] px-3 py-1.5 bg-[#2d2d30] border-b border-[#3c3c3c] text-[11px] font-medium text-[#9da0a8]">
              <span>Name</span>
              <span>Comment</span>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {loadingDb ? (
                <div className="flex items-center justify-center h-full gap-2 text-[#9da0a8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#3794ff]" />
                  <span>Loading schemas for {loadingDb}...</span>
                </div>
              ) : !supportsSchemas ? (
                <div className="px-4 py-8 text-center text-[#858585]">
                  This database engine does not use separate schemas.
                </div>
              ) : filteredSchemas.length === 0 ? (
                <div className="px-3 py-6 text-center text-[#858585]">
                  No schemas found
                </div>
              ) : (
                filteredSchemas.map((sc) => {
                  const isSelected = sc.name === selectedSchema;
                  const isCurrent =
                    selectedDb === initialDb && sc.name === currentSchema;
                  const tableCount = sc.tables?.length ?? 0;
                  const viewCount = sc.views?.length ?? 0;
                  const comment =
                    sc.name === "public"
                      ? `standard public schema (${tableCount}t)`
                      : `${tableCount} table${tableCount === 1 ? "" : "s"}${
                          viewCount > 0 ? `, ${viewCount}v` : ""
                        }`;

                  return (
                    <button
                      key={sc.name}
                      type="button"
                      onClick={() => setSelectedSchema(sc.name)}
                      onDoubleClick={() =>
                        void handleConfirm(selectedDb, sc.name)
                      }
                      className={`w-full grid grid-cols-[1fr_130px] items-center px-3 py-1.5 text-left transition-colors ${
                        isSelected
                          ? "bg-[#094771] text-white"
                          : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Layers
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? "text-amber-300" : "text-amber-400"
                          }`}
                        />
                        <span
                          className={`truncate ${
                            isCurrent || sc.name === "public"
                              ? "font-semibold"
                              : ""
                          }`}
                        >
                          {sc.name}
                        </span>
                      </span>
                      <span
                        className={`text-[10px] truncate ${
                          isSelected ? "text-sky-200" : "text-[#858585]"
                        }`}
                      >
                        {comment}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            {/* Bottom filter bar for Schemas */}
            <div className="flex items-center gap-2 px-3 py-2 bg-[#2d2d30] border-t border-[#3c3c3c]">
              <span
                className="text-[11px] font-medium text-[#cccccc] truncate max-w-[110px]"
                title={selectedSchema}
              >
                {selectedSchema || "—"}
              </span>
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-[#858585] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={schemaFilter}
                  onChange={(e) => setSchemaFilter(e.target.value)}
                  placeholder="Filter schemas..."
                  disabled={!supportsSchemas}
                  className="w-full h-6 pl-6 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc] disabled:opacity-40"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#2d2d30] border-t border-[#3c3c3c]">
          <div className="flex items-center gap-1.5 text-[11px] text-[#9da0a8] min-w-0">
            <span>Target:</span>
            <code className="px-1.5 py-0.5 rounded bg-[#1e1e1e] border border-[#3c3c3c] text-[#dfe1e5] font-mono truncate">
              {previewLabel}
            </code>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-[#d4d4d4] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedDb || Boolean(loadingDb)}
              onClick={() => void handleConfirm()}
              className="flex items-center gap-1 px-3 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white font-medium disabled:opacity-40 transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
