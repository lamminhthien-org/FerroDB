import { useState, useEffect, useMemo } from "react";
import {
  X,
  Database,
  Search,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { ConnectionConfig, DbEngine, DriverInfo } from "../../types";

interface DbTile {
  engine: DbEngine;
  title: string;
  driverId: string;
  defaultPort?: number;
  categories: string[];
  score: number;
  accent: string;
  description: string;
}

const DB_TILES: DbTile[] = [
  {
    engine: "postgres",
    title: "PostgreSQL",
    driverId: "postgres",
    defaultPort: 5432,
    categories: ["All", "Popular", "SQL"],
    score: 100,
    accent: "text-sky-400 border-sky-500/40 bg-sky-500/10",
    description: "Advanced open-source relational database",
  },
  {
    engine: "mysql",
    title: "MySQL",
    driverId: "mysql",
    defaultPort: 3306,
    categories: ["All", "Popular", "SQL"],
    score: 95,
    accent: "text-amber-400 border-amber-500/40 bg-amber-500/10",
    description: "Popular open-source SQL database",
  },
  {
    engine: "sqlite",
    title: "SQLite",
    driverId: "sqlite",
    categories: ["All", "Popular", "SQL", "Embedded"],
    score: 92,
    accent: "text-emerald-400 border-emerald-500/40 bg-emerald-500/10",
    description: "Self-contained file-based SQL database",
  },
  {
    engine: "redshift",
    title: "Amazon Redshift",
    driverId: "redshift",
    defaultPort: 5439,
    categories: ["All", "SQL", "Analytical"],
    score: 85,
    accent: "text-rose-400 border-rose-500/40 bg-rose-500/10",
    description: "Cloud data warehouse (PostgreSQL wire-compatible)",
  },
  {
    engine: "mongodb",
    title: "MongoDB",
    driverId: "mongodb",
    defaultPort: 27017,
    categories: ["All", "Popular", "NoSQL"],
    score: 94,
    accent: "text-green-400 border-green-500/40 bg-green-500/10",
    description: "Document database with Rustls TLS & SQL-script query support",
  },
  {
    engine: "documentdb",
    title: "Amazon DocumentDB",
    driverId: "documentdb",
    defaultPort: 27017,
    categories: ["All", "Popular", "NoSQL", "Cloud"],
    score: 90,
    accent: "text-purple-400 border-purple-500/40 bg-purple-500/10",
    description: "AWS DocumentDB (MongoDB-compatible) with built-in AWS CA SSL & SQL queries",
  },
];

const CATEGORIES = ["All", "Popular", "SQL", "NoSQL", "Cloud", "Analytical", "Embedded"];

export function NewConnectionWizard() {
  const {
    folders,
    newConnectionDefaultFolder,
    editingConnection,
    connectedIds,
    setModal,
    loadConnections,
    connect,
    disconnect,
  } = useAppStore();
  const isEditing = Boolean(editingConnection);
  const [step, setStep] = useState<1 | 2 | 3>(isEditing ? 3 : 1);

  // Step 1
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"score" | "title">("score");
  const [selectedEngine, setSelectedEngine] = useState<DbEngine>(
    editingConnection?.engine ?? "postgres"
  );

  // Step 2
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState(
    editingConnection?.driverId ?? "postgres"
  );

  // Step 3
  const [settingsTab, setSettingsTab] = useState<
    "main" | "advanced" | "properties"
  >("main");
  const [connectBy, setConnectBy] = useState<"host" | "url">("host");
  const [customUrl, setCustomUrl] = useState("");
  const [name, setName] = useState(editingConnection?.name ?? "New PostgreSQL");
  const [folder, setFolder] = useState(
    editingConnection?.folder ?? (newConnectionDefaultFolder || "")
  );
  const [host, setHost] = useState(editingConnection?.host ?? "localhost");
  const [port, setPort] = useState(
    editingConnection?.port != null ? String(editingConnection.port) : "5432"
  );
  const [database, setDatabase] = useState(
    editingConnection?.database ?? "postgres"
  );
  const [username, setUsername] = useState(
    editingConnection?.username ?? "postgres"
  );
  const [password, setPassword] = useState("");
  const [savePassword, setSavePassword] = useState(
    editingConnection?.savePassword ?? true
  );
  const [sslMode, setSslMode] = useState(editingConnection?.sslMode ?? "prefer");
  const [readOnly, setReadOnly] = useState(Boolean(editingConnection?.readOnly));

  // Advanced
  const [sessionRole, setSessionRole] = useState(
    editingConnection?.advanced?.sessionRole ?? ""
  );
  const [localClient, setLocalClient] = useState(
    editingConnection?.advanced?.localClient ?? ""
  );
  const [showAllDatabases, setShowAllDatabases] = useState(
    editingConnection?.advanced?.showAllDatabases ?? true
  );
  const [showTemplateDatabases, setShowTemplateDatabases] = useState(
    editingConnection?.advanced?.showTemplateDatabases ?? false
  );
  const [usePreparedStatements, setUsePreparedStatements] = useState(
    editingConnection?.advanced?.usePreparedStatements ?? true
  );

  // Driver Properties
  const [propRows, setPropRows] = useState<{ key: string; value: string }[]>(() => {
    if (editingConnection?.driverProperties) {
      const entries = Object.entries(editingConnection.driverProperties).map(
        ([key, value]) => ({ key, value })
      );
      if (entries.length > 0) return entries;
    }
    return [{ key: "connectTimeout", value: "10" }];
  });

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .listDrivers()
      .then(setDrivers)
      .catch(() => {});
  }, []);

  const filteredTiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DB_TILES.filter(
      (t) =>
        t.categories.includes(category) &&
        (!q ||
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q))
    ).sort((a, b) =>
      sortBy === "score" ? b.score - a.score : a.title.localeCompare(b.title)
    );
  }, [category, search, sortBy]);

  const handleSelectEngine = (tile: DbTile) => {
    setSelectedEngine(tile.engine);
    setSelectedDriverId(tile.driverId);
    setName(`New ${tile.title}`);
    setPort(tile.defaultPort ? String(tile.defaultPort) : "");
    setDatabase(
      tile.engine === "sqlite"
        ? ""
        : tile.engine === "postgres"
        ? "postgres"
        : tile.engine === "mysql"
        ? "mysql"
        : tile.engine === "mongodb" || tile.engine === "documentdb"
        ? "admin"
        : "dev"
    );
    setUsername(
      tile.engine === "sqlite"
        ? ""
        : tile.engine === "mysql"
        ? "root"
        : tile.engine === "mongodb"
        ? ""
        : tile.engine === "documentdb"
        ? "docdbadmin"
        : "postgres"
    );
    setSslMode(
      tile.engine === "documentdb"
        ? "verify-ca"
        : tile.engine === "mongodb"
        ? "disable"
        : "prefer"
    );
    setTestResult(null);
  };

  const buildConfig = (): ConnectionConfig => {
    const driverProperties: Record<string, string> = {};
    for (const row of propRows) {
      if (row.key.trim()) driverProperties[row.key.trim()] = row.value;
    }
    if (
      connectBy === "url" &&
      customUrl.trim() &&
      (selectedEngine === "mongodb" || selectedEngine === "documentdb")
    ) {
      driverProperties["uri"] = customUrl.trim();
    }
    return {
      id: editingConnection?.id ?? `conn_${Date.now()}`,
      name: name.trim() || `New ${selectedEngine}`,
      folder: folder.trim(),
      engine: selectedEngine,
      driverId: selectedDriverId,
      host: selectedEngine === "sqlite" ? undefined : host.trim() || "localhost",
      port:
        selectedEngine === "sqlite"
          ? undefined
          : port
          ? Number(port)
          : undefined,
      database: database.trim(),
      username: selectedEngine === "sqlite" ? undefined : username.trim(),
      password:
        selectedEngine === "sqlite"
          ? undefined
          : password || undefined,
      savePassword,
      hasPassword: editingConnection?.hasPassword,
      sslMode: selectedEngine === "sqlite" ? undefined : sslMode,
      readOnly,
      advanced: {
        sessionRole: sessionRole || undefined,
        localClient: localClient || undefined,
        showAllDatabases,
        showTemplateDatabases,
        usePreparedStatements,
      },
      driverProperties,
    };
  };

  const handleBrowseSqlite = async () => {
    try {
      const selected = await openDialog({
        multiple: false,
        filters: [
          { name: "SQLite Database", extensions: ["db", "sqlite", "sqlite3"] },
          { name: "All Files", extensions: ["*"] },
        ],
      });
      if (typeof selected === "string") {
        setDatabase(selected);
        if (!name || name === "New SQLite") {
          const base = selected.split(/[\\/]/).pop() || "SQLite DB";
          setName(base);
        }
      }
    } catch {
      // ignore dialog cancel/error
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const msg = await api.testConnection(buildConfig());
      setTestResult({ ok: true, message: msg || "Connection successful" });
    } catch (err) {
      setTestResult({ ok: false, message: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const wasConnected =
        editingConnection != null && connectedIds.includes(editingConnection.id);
      const saved = await api.saveConnection(buildConfig());
      await loadConnections();
      setModal("newConnection", false);
      if (isEditing) {
        if (wasConnected) {
          await disconnect(saved.id).catch(() => {});
          connect(saved.id).catch(() => {});
        }
      } else {
        connect(saved.id).catch(() => {});
      }
    } catch (err) {
      setTestResult({ ok: false, message: `Save failed: ${String(err)}` });
    } finally {
      setSaving(false);
    }
  };

  const matchingDrivers = drivers.filter((d) => d.engine === selectedEngine);

  const liveUrlPreview = useMemo(() => {
    if (selectedEngine === "sqlite") {
      return `jdbc:sqlite:${database.trim() || "/path/to/database.db"}`;
    }
    if (selectedEngine === "mongodb" || selectedEngine === "documentdb") {
      const h = host.trim() || "localhost";
      const p = port.trim() ? `:${port.trim()}` : ":27017";
      const db = database.trim() ? `/${database.trim()}` : "/admin";
      const params: string[] = [];
      if (sslMode && sslMode !== "disable") params.push("tls=true");
      if (selectedEngine === "documentdb") params.push("retryWrites=false");
      const qs = params.length > 0 ? `?${params.join("&")}` : "";
      return `mongodb://${h}${p}${db}${qs}`;
    }
    const scheme =
      selectedEngine === "postgres"
        ? "jdbc:postgresql"
        : selectedEngine === "mysql"
        ? "jdbc:mysql"
        : "jdbc:redshift";
    const h = host.trim() || "localhost";
    const p = port.trim() ? `:${port.trim()}` : "";
    const db = database.trim() ? `/${database.trim()}` : "";
    return `${scheme}://${h}${p}${db}`;
  }, [selectedEngine, host, port, database, sslMode]);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-[760px] max-w-full h-[540px] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-11 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#3794ff]" />
            <span className="font-semibold text-sm text-white">
              {isEditing ? "Edit Connection" : "Connect to a Database"}
            </span>
            <span className="text-xs text-[#969696]">
              {isEditing
                ? `— ${editingConnection?.name}`
                : `— Step ${step} of 3 (${
                    step === 1
                      ? "Select Database"
                      : step === 2
                      ? "Select Driver"
                      : "Connection Settings"
                  })`}
            </span>
          </div>
          <button
            onClick={() => setModal("newConnection", false)}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {step === 1 && (
            <>
              {/* Category Sidebar */}
              <div className="w-40 bg-[#1e1e1e] border-r border-[#3c3c3c] p-2 space-y-0.5 shrink-0">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategory(cat)}
                    className={`w-full text-left px-2.5 py-1.5 rounded text-xs ${
                      category === cat
                        ? "bg-[#094771] text-white font-medium"
                        : "text-[#cccccc] hover:bg-[#2a2d2e]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Main Tile Grid */}
              <div className="flex-1 flex flex-col p-3 min-w-0">
                <div className="flex items-center gap-2 mb-3">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#858585] absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search databases..."
                      className="w-full h-7 pl-8 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#969696] shrink-0">
                    <span>Sort by:</span>
                    <div className="flex items-center rounded bg-[#1e1e1e] border border-[#3c3c3c] p-0.5">
                      <button
                        type="button"
                        onClick={() => setSortBy("title")}
                        className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                          sortBy === "title"
                            ? "bg-[#094771] text-white font-medium"
                            : "text-[#cccccc] hover:text-white"
                        }`}
                      >
                        Title
                      </button>
                      <button
                        type="button"
                        onClick={() => setSortBy("score")}
                        className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                          sortBy === "score"
                            ? "bg-[#094771] text-white font-medium"
                            : "text-[#cccccc] hover:text-white"
                        }`}
                      >
                        Score
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 overflow-y-auto">
                  {filteredTiles.map((tile) => {
                    const active = selectedEngine === tile.engine;
                    return (
                      <button
                        key={tile.engine}
                        onClick={() => handleSelectEngine(tile)}
                        onDoubleClick={() => {
                          handleSelectEngine(tile);
                          setStep(2);
                        }}
                        className={`p-3 rounded-md border text-left transition-all ${
                          active
                            ? "border-[#007acc] bg-[#094771]/40 ring-1 ring-[#007acc]"
                            : "border-[#3c3c3c] bg-[#1e1e1e] hover:border-[#555555]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-9 h-9 rounded flex items-center justify-center border ${tile.accent}`}
                          >
                            <Database className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="font-semibold text-sm text-white">
                              {tile.title}
                            </div>
                            <div className="text-[11px] text-[#969696]">
                              {tile.categories.filter((c) => c !== "All").join(" · ")}
                            </div>
                          </div>
                        </div>
                        <p className="mt-2 text-[11px] text-[#a0a0a0]">
                          {tile.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="flex-1 p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="text-xs text-[#cccccc]">
                Select the driver for{" "}
                <span className="font-semibold text-white uppercase">
                  {selectedEngine}
                </span>
                :
              </div>
              <div className="space-y-2">
                {(matchingDrivers.length > 0
                  ? matchingDrivers
                  : [
                      {
                        id: selectedEngine,
                        name: `${selectedEngine.toUpperCase()} Native Driver`,
                        engine: selectedEngine,
                        category: "SQL",
                        description: "Built-in native Rust driver",
                        crateName:
                          selectedEngine === "sqlite"
                            ? "rusqlite"
                            : selectedEngine === "mysql"
                            ? "sqlx-mysql"
                            : "sqlx-postgres",
                        version: "built-in",
                        status: "built_in" as const,
                        builtInNative: true,
                      },
                    ]
                ).map((drv) => (
                  <div
                    key={drv.id}
                    onClick={() => setSelectedDriverId(drv.id)}
                    className={`p-3 rounded border cursor-pointer flex items-center justify-between ${
                      selectedDriverId === drv.id
                        ? "border-[#007acc] bg-[#094771]/40"
                        : "border-[#3c3c3c] bg-[#1e1e1e] hover:border-[#555555]"
                    }`}
                  >
                    <div>
                      <div className="font-medium text-white text-sm">
                        {drv.name}
                      </div>
                      <div className="text-[11px] text-[#969696] mt-0.5">
                        {drv.description}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        {drv.crateName} {drv.version}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="flex-1 flex flex-col min-w-0">
              {/* Subtabs */}
              <div className="flex items-center border-b border-[#3c3c3c] px-4 bg-[#2d2d30] shrink-0">
                {(
                  [
                    ["main", "Main"],
                    ["advanced", "Advanced"],
                    ["properties", "Driver Properties"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setSettingsTab(id)}
                    className={`px-3 py-2 text-xs border-b-2 ${
                      settingsTab === id
                        ? "border-[#007acc] text-white font-medium"
                        : "border-transparent text-[#969696] hover:text-[#d4d4d4]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {settingsTab === "main" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Connection Name">
                        <input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                        />
                      </Field>
                      <Field label="Folder">
                        <select
                          value={folder}
                          onChange={(e) => setFolder(e.target.value)}
                          className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                        >
                          <option value="">(None / Root)</option>
                          {folders.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>

                    {selectedEngine === "sqlite" ? (
                      <Field label="Database File Path">
                        <div className="flex gap-2">
                          <input
                            value={database}
                            onChange={(e) => setDatabase(e.target.value)}
                            placeholder="/path/to/database.db"
                            className="flex-1 h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                          />
                          <button
                            onClick={handleBrowseSqlite}
                            className="flex items-center gap-1 px-2.5 h-7 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            Browse
                          </button>
                        </div>
                      </Field>
                    ) : (
                      <>
                        {/* Connect by: Host | URL + Live URL Preview */}
                        <div className="flex items-center justify-between gap-3 pt-0.5">
                          <div className="flex items-center gap-3 text-xs text-[#cccccc]">
                            <span className="text-[11px] text-[#a0a0a0]">Connect by:</span>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="radio"
                                name="connectBy"
                                checked={connectBy === "host"}
                                onChange={() => setConnectBy("host")}
                              />
                              Host
                            </label>
                            <label className="flex items-center gap-1 cursor-pointer">
                              <input
                                type="radio"
                                name="connectBy"
                                checked={connectBy === "url"}
                                onChange={() => {
                                  setCustomUrl(liveUrlPreview);
                                  setConnectBy("url");
                                }}
                              />
                              URL
                            </label>
                          </div>
                        </div>

                        <Field label="URL">
                          <input
                            value={connectBy === "url" ? customUrl : liveUrlPreview}
                            onChange={(e) => setCustomUrl(e.target.value)}
                            readOnly={connectBy === "host"}
                            className={`w-full h-7 px-2 border border-[#3c3c3c] rounded text-xs font-mono ${
                              connectBy === "host"
                                ? "bg-[#1a1a1a] text-[#969696]"
                                : "bg-[#1e1e1e] text-[#d4d4d4]"
                            }`}
                          />
                        </Field>

                        {connectBy === "host" && (
                          <>
                            <div className="grid grid-cols-3 gap-3">
                              <div className="col-span-2">
                                <Field label="Host">
                                  <input
                                    value={host}
                                    onChange={(e) => setHost(e.target.value)}
                                    className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                                  />
                                </Field>
                              </div>
                              <Field label="Port">
                                <input
                                  value={port}
                                  onChange={(e) => setPort(e.target.value)}
                                  className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                                />
                              </Field>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Database">
                                <input
                                  value={database}
                                  onChange={(e) => setDatabase(e.target.value)}
                                  className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                                />
                              </Field>
                              <Field label="SSL Mode">
                                <select
                                  value={sslMode}
                                  onChange={(e) => setSslMode(e.target.value)}
                                  className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                                >
                                  <option value="disable">disable</option>
                                  <option value="prefer">prefer</option>
                                  <option value="require">require</option>
                                  {(selectedEngine === "mongodb" ||
                                    selectedEngine === "documentdb") && (
                                    <>
                                      <option value="verify-ca">
                                        verify-ca (Built-in AWS CA)
                                      </option>
                                      <option value="verify-full">
                                        verify-full (Built-in AWS CA)
                                      </option>
                                      <option value="allow-invalid">
                                        allow-invalid (Self-signed / Tunnel)
                                      </option>
                                    </>
                                  )}
                                </select>
                              </Field>
                            </div>
                            {selectedEngine === "documentdb" && (
                              <div className="text-[11px] text-purple-300/90 bg-purple-500/10 border border-purple-500/30 rounded px-2.5 py-1.5">
                                AWS DocumentDB built-in global CA bundle &amp;{" "}
                                <code className="text-purple-200">retryWrites=false</code>{" "}
                                are enabled automatically.
                              </div>
                            )}
                          </>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Username">
                            <input
                              value={username}
                              onChange={(e) => setUsername(e.target.value)}
                              className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                            />
                          </Field>
                          <Field label="Password">
                            <input
                              type="password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                            />
                          </Field>
                        </div>
                      </>
                    )}

                    <div className="flex items-center gap-5 pt-1">
                      <label className="flex items-center gap-1.5 text-xs text-[#cccccc]">
                        <input
                          type="checkbox"
                          checked={savePassword}
                          onChange={(e) => setSavePassword(e.target.checked)}
                        />
                        Save password in OS Keychain
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-[#cccccc]">
                        <input
                          type="checkbox"
                          checked={readOnly}
                          onChange={(e) => setReadOnly(e.target.checked)}
                        />
                        Read-only connection
                      </label>
                    </div>
                  </>
                )}

                {settingsTab === "advanced" && (
                  <div className="space-y-3">
                    <Field label="Session Role">
                      <input
                        value={sessionRole}
                        onChange={(e) => setSessionRole(e.target.value)}
                        placeholder="Optional role name"
                        className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                      />
                    </Field>
                    <Field label="Local Client">
                      <input
                        value={localClient}
                        onChange={(e) => setLocalClient(e.target.value)}
                        placeholder="Default native client"
                        className="w-full h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                      />
                    </Field>
                    <div className="space-y-2 pt-1">
                      <label className="flex items-center gap-2 text-xs text-[#cccccc]">
                        <input
                          type="checkbox"
                          checked={showAllDatabases}
                          onChange={(e) => setShowAllDatabases(e.target.checked)}
                        />
                        Show all databases
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[#cccccc]">
                        <input
                          type="checkbox"
                          checked={showTemplateDatabases}
                          onChange={(e) =>
                            setShowTemplateDatabases(e.target.checked)
                          }
                        />
                        Show template databases
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[#cccccc]">
                        <input
                          type="checkbox"
                          checked={usePreparedStatements}
                          onChange={(e) =>
                            setUsePreparedStatements(e.target.checked)
                          }
                        />
                        Use prepared statements
                      </label>
                    </div>
                  </div>
                )}

                {settingsTab === "properties" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[#969696]">
                        Custom key/value driver properties
                      </span>
                      <button
                        onClick={() =>
                          setPropRows((r) => [...r, { key: "", value: "" }])
                        }
                        className="flex items-center gap-1 px-2 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] text-xs"
                      >
                        <Plus className="w-3 h-3" /> Add Property
                      </button>
                    </div>
                    {propRows.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          value={row.key}
                          onChange={(e) =>
                            setPropRows((rows) =>
                              rows.map((r, i) =>
                                i === idx ? { ...r, key: e.target.value } : r
                              )
                            )
                          }
                          placeholder="Property name"
                          className="flex-1 h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                        />
                        <input
                          value={row.value}
                          onChange={(e) =>
                            setPropRows((rows) =>
                              rows.map((r, i) =>
                                i === idx ? { ...r, value: e.target.value } : r
                              )
                            )
                          }
                          placeholder="Value"
                          className="flex-1 h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
                        />
                        <button
                          onClick={() =>
                            setPropRows((rows) =>
                              rows.filter((_, i) => i !== idx)
                            )
                          }
                          className="p-1.5 rounded hover:bg-rose-500/20 text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {testResult && (
                  <div
                    className={`p-2.5 rounded border text-xs flex items-center gap-2 ${
                      testResult.ok
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/40 text-rose-300"
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span className="break-all">{testResult.message}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-12 px-4 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div>
            {step === 3 && (
              <button
                disabled={testing}
                onClick={handleTest}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs text-[#d4d4d4]"
              >
                {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Test Connection
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setModal("newConnection", false)}
              className="px-3 py-1.5 rounded hover:bg-[#3e3e42] text-xs text-[#cccccc]"
            >
              Cancel
            </button>
            {step > 1 && !isEditing && (
              <button
                onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
                className="flex items-center gap-1 px-3 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] text-xs text-[#d4d4d4]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
            {step < 3 ? (
              <button
                onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
                className="flex items-center gap-1 px-3.5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-xs text-white font-medium"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                disabled={saving}
                onClick={handleSave}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-xs text-white font-medium"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEditing ? "Save Changes" : "Finish"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-[#a0a0a0]">{label}</span>
      {children}
    </label>
  );
}
