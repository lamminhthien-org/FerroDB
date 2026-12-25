import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  Download,
  ArrowUpCircle,
  Trash2,
  Puzzle,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
} from "lucide-react";
import { api } from "../../api/tauri";
import type { DbEngine, EditorTab, ExtensionInfo } from "../../types";

interface ExtensionsTabProps {
  tab: EditorTab;
}

type FilterMode = "all" | "installed" | "available";

interface FeedbackState {
  type: "success" | "error";
  message: string;
}

export const ExtensionsTab: React.FC<ExtensionsTabProps> = ({ tab }) => {
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);
  const [engine, setEngine] = useState<DbEngine>("postgres");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [loading, setLoading] = useState(true);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const loadExtensions = useCallback(async () => {
    setLoading(true);
    try {
      const [extList, meta] = await Promise.all([
        api.listExtensions(tab.connectionId),
        api.getSchemaMetadata(tab.connectionId).catch(() => null),
      ]);
      setExtensions(extList);
      if (meta?.engine) {
        setEngine(meta.engine);
      } else if (
        extList.some(
          (e) =>
            e.status === "ACTIVE" ||
            e.status === "DISABLED" ||
            e.extensionType === "PLUGIN" ||
            e.extensionType === "COMPONENT"
        )
      ) {
        setEngine("mysql");
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, [tab.connectionId]);

  useEffect(() => {
    void loadExtensions();
  }, [loadExtensions]);

  const counts = useMemo(() => {
    const installed = extensions.filter((e) => e.installed).length;
    return {
      total: extensions.length,
      installed,
      available: extensions.length - installed,
    };
  }, [extensions]);

  const filteredExtensions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extensions.filter((ext) => {
      if (filter === "installed" && !ext.installed) return false;
      if (filter === "available" && ext.installed) return false;
      if (!q) return true;
      return (
        ext.name.toLowerCase().includes(q) ||
        (ext.description?.toLowerCase().includes(q) ?? false) ||
        (ext.schema?.toLowerCase().includes(q) ?? false) ||
        (ext.extensionType?.toLowerCase().includes(q) ?? false) ||
        (ext.library?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [extensions, filter, search]);

  const handleInstall = async (ext: ExtensionInfo) => {
    setBusyName(ext.name);
    setFeedback(null);
    try {
      const executedSql = await api.installExtension(tab.connectionId, ext.name);
      setFeedback({
        type: "success",
        message: executedSql || `Installed extension "${ext.name}".`,
      });
      await loadExtensions();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyName(null);
    }
  };

  const handleUpdate = async (ext: ExtensionInfo) => {
    setBusyName(ext.name);
    setFeedback(null);
    try {
      const executedSql = await api.updateExtension(tab.connectionId, ext.name);
      setFeedback({
        type: "success",
        message: executedSql || `Updated extension "${ext.name}".`,
      });
      await loadExtensions();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyName(null);
    }
  };

  const handleDrop = async (ext: ExtensionInfo) => {
    setBusyName(ext.name);
    setFeedback(null);
    try {
      const executedSql = await api.dropExtension(tab.connectionId, ext.name);
      setFeedback({
        type: "success",
        message:
          executedSql ||
          `${engine === "mysql" ? "Uninstalled" : "Dropped"} "${ext.name}".`,
      });
      await loadExtensions();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyName(null);
    }
  };

  const renderStatusBadge = (ext: ExtensionInfo) => {
    if (ext.status) {
      const upper = ext.status.toUpperCase();
      if (upper === "ACTIVE") {
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-[#253627] text-[#59a869] border border-[#59a869]/30">
            ACTIVE
          </span>
        );
      }
      if (upper === "DISABLED") {
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-[#3b3322] text-[#e5a54b] border border-[#e5a54b]/30">
            DISABLED
          </span>
        );
      }
    }

    if (ext.installed) {
      return (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-[#253627] text-[#59a869] border border-[#59a869]/30">
          Installed
        </span>
      );
    }

    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-[#2b2d30] text-[#9da0a8] border border-[#393b40]">
        Available
      </span>
    );
  };

  const isMysql = engine === "mysql";

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1f22] text-[#dfe1e5] overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#2b2d30] border-b border-[#393b40] shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#dfe1e5]">
            <Puzzle className="w-4 h-4 text-[#3574f0]" />
            <span>{isMysql ? "MySQL Plugins & Components" : "PostgreSQL Extensions"}</span>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6f737a] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter extensions..."
              className="pl-7 pr-6 py-1 w-56 text-xs bg-[#1e1f22] border border-[#393b40] rounded text-[#dfe1e5] placeholder-[#6f737a] focus:outline-none focus:border-[#3574f0]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#6f737a] hover:text-[#dfe1e5]"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center rounded bg-[#1e1f22] border border-[#393b40] p-0.5 text-xs">
            {(
              [
                { key: "all", label: "All" },
                { key: "installed", label: "Installed" },
                { key: "available", label: "Available" },
              ] as const
            ).map((pill) => {
              const active = filter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setFilter(pill.key)}
                  className={`px-2.5 py-0.5 rounded transition-colors ${
                    active
                      ? "bg-[#3574f0] text-white font-medium"
                      : "text-[#9da0a8] hover:text-[#dfe1e5]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary Counts & Refresh */}
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#9da0a8]">
            <span>
              Total: <strong className="text-[#dfe1e5]">{counts.total}</strong>
            </span>
            <span className="text-[#393b40]">|</span>
            <span>
              Installed:{" "}
              <strong className="text-[#59a869]">{counts.installed}</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => void loadExtensions()}
            disabled={loading}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#1e1f22] border border-[#393b40] text-[#dfe1e5] hover:border-[#3574f0] disabled:opacity-40 transition-colors"
            title="Refresh extensions list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-2 px-3 py-2 border-b text-xs shrink-0 ${
            feedback.type === "success"
              ? "bg-[#223325] border-[#59a869]/40 text-[#86d395]"
              : "bg-[#402529] border-[#f75464]/50 text-[#f75464]"
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <pre className="whitespace-pre-wrap font-mono break-words">
              {feedback.message}
            </pre>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 rounded hover:bg-white/10 shrink-0"
            aria-label="Dismiss feedback"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Dense Extensions Table */}
      <div className="flex-1 overflow-auto">
        {loading && extensions.length === 0 ? (
          <div className="flex items-center justify-center h-full gap-2 text-xs text-[#9da0a8]">
            <Loader2 className="w-4 h-4 animate-spin text-[#3574f0]" />
            Loading extensions...
          </div>
        ) : filteredExtensions.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-xs text-[#6f737a] gap-1">
            <Puzzle className="w-6 h-6 opacity-40" />
            <span>No matching extensions found.</span>
          </div>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[#2b2d30] text-[#9da0a8]">
              <tr>
                <th className="px-3 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Extension Name
                </th>
                <th className="px-2.5 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Status
                </th>
                <th className="px-2.5 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Installed Version
                </th>
                <th className="px-2.5 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Default / Latest
                </th>
                <th className="px-2.5 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Schema / Type
                </th>
                <th className="px-2.5 py-1.5 text-left font-semibold border-b border-r border-[#393b40] whitespace-nowrap">
                  Library / License
                </th>
                <th className="px-3 py-1.5 text-left font-semibold border-b border-r border-[#393b40]">
                  Description
                </th>
                <th className="px-3 py-1.5 text-right font-semibold border-b border-[#393b40] whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredExtensions.map((ext) => {
                const isBusy = busyName === ext.name;
                const schemaOrType = [ext.schema, ext.extensionType]
                  .filter(Boolean)
                  .join(" / ");
                const libOrLicense = [ext.library, ext.license]
                  .filter(Boolean)
                  .join(" • ");

                return (
                  <tr
                    key={ext.name}
                    className="odd:bg-[#1e1f22] even:bg-[#232529] hover:bg-[#2e436e]/35 transition-colors"
                  >
                    <td className="px-3 py-1.5 font-mono font-medium text-[#dfe1e5] border-b border-r border-[#393b40]/70 whitespace-nowrap">
                      {ext.name}
                    </td>
                    <td className="px-2.5 py-1.5 border-b border-r border-[#393b40]/70 whitespace-nowrap">
                      {renderStatusBadge(ext)}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[#dfe1e5] border-b border-r border-[#393b40]/70 whitespace-nowrap">
                      {ext.installedVersion ?? (
                        <span className="text-[#6f737a]">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[#9da0a8] border-b border-r border-[#393b40]/70 whitespace-nowrap">
                      {ext.defaultVersion ?? (
                        <span className="text-[#6f737a]">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-[#9da0a8] border-b border-r border-[#393b40]/70 whitespace-nowrap">
                      {schemaOrType || <span className="text-[#6f737a]">—</span>}
                    </td>
                    <td className="px-2.5 py-1.5 text-[#9da0a8] border-b border-r border-[#393b40]/70 whitespace-nowrap max-w-[200px] truncate" title={libOrLicense}>
                      {libOrLicense || <span className="text-[#6f737a]">—</span>}
                    </td>
                    <td
                      className="px-3 py-1.5 text-[#bcbec4] border-b border-r border-[#393b40]/70 max-w-[340px] truncate"
                      title={ext.description ?? ""}
                    >
                      {ext.description ?? (
                        <span className="text-[#6f737a]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 border-b border-[#393b40]/70 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!ext.installed ? (
                          <button
                            type="button"
                            onClick={() => void handleInstall(ext)}
                            disabled={busyName !== null}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3574f0] hover:bg-[#4682f6] text-white font-medium disabled:opacity-40 transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            Install
                          </button>
                        ) : isMysql ? (
                          <button
                            type="button"
                            onClick={() => void handleDrop(ext)}
                            disabled={busyName !== null}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2b2d30] border border-[#f75464]/50 text-[#f75464] hover:bg-[#402529] disabled:opacity-40 transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            Uninstall
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleUpdate(ext)}
                              disabled={busyName !== null}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2b2d30] border border-[#3574f0]/60 text-[#6b9bfa] hover:bg-[#2e436e]/50 disabled:opacity-40 transition-colors"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowUpCircle className="w-3 h-3" />
                              )}
                              Update
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDrop(ext)}
                              disabled={busyName !== null}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2b2d30] border border-[#f75464]/50 text-[#f75464] hover:bg-[#402529] disabled:opacity-40 transition-colors"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                              Drop
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default ExtensionsTab;
