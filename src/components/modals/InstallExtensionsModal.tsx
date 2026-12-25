import { useEffect, useMemo, useState } from "react";
import { X, Puzzle, Loader2, AlertCircle, Search } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { ExtensionInfo } from "../../types";

export function InstallExtensionsModal() {
  const {
    installExtensionsConnectionId,
    closeInstallExtensionsModal,
    schemas,
    refreshSchema,
    setStatusMessage,
  } = useAppStore();

  const connectionId = installExtensionsConnectionId;
  const schemaMeta = connectionId ? schemas[connectionId] : undefined;

  const availableSchemas = useMemo(() => {
    const names = schemaMeta?.schemas?.map((s) => s.name) ?? [];
    if (names.length === 0) return ["public"];
    return names;
  }, [schemaMeta]);

  const [selectedSchema, setSelectedSchema] = useState<string>(
    availableSchemas[0] || "public"
  );
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!availableSchemas.includes(selectedSchema)) {
      setSelectedSchema(availableSchemas[0] || "public");
    }
  }, [availableSchemas, selectedSchema]);

  useEffect(() => {
    if (!connectionId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listExtensions(connectionId)
      .then((list) => {
        if (!cancelled) {
          setExtensions(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connectionId]);

  const installable = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extensions
      .filter((e) => !e.installed)
      .filter(
        (e) =>
          !q ||
          e.name.toLowerCase().includes(q) ||
          (e.description?.toLowerCase().includes(q) ?? false)
      );
  }, [extensions, search]);

  if (!connectionId) return null;

  const handleInstall = async (nameOverride?: string) => {
    const targetName = nameOverride ?? selectedName;
    if (!targetName) return;
    setInstalling(true);
    setError(null);
    try {
      await api.installExtension(connectionId, targetName, selectedSchema);
      await refreshSchema(connectionId);
      setStatusMessage(
        `Installed extension "${targetName}" in schema "${selectedSchema}"`
      );
      closeInstallExtensionsModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={closeInstallExtensionsModal}
    >
      <div
        className="w-[640px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Puzzle className="w-4 h-4 text-purple-400" />
            <span className="font-semibold text-sm text-white">
              Install extensions
            </span>
          </div>
          <button
            onClick={closeInstallExtensionsModal}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          {/* Database */}
          <div className="grid grid-cols-[90px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-2">Database:</label>
            <input
              type="text"
              readOnly
              value={schemaMeta?.databaseName ?? ""}
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none"
            />
          </div>

          {/* Schema */}
          <div className="grid grid-cols-[90px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-2">Schema:</label>
            <select
              value={selectedSchema}
              onChange={(e) => setSelectedSchema(e.target.value)}
              className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
            >
              {availableSchemas.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Extension Table */}
          <div className="grid grid-cols-[90px_1fr] items-start gap-2">
            <label className="text-[#cccccc] text-right pr-2 pt-1.5">
              Extension
            </label>
            <div className="flex flex-col gap-2 min-w-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#858585] absolute left-2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter available extensions..."
                  className="w-full h-7 pl-7 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] placeholder-[#7a7a7a] focus:outline-none focus:border-[#007acc]"
                />
              </div>

              <div className="h-56 overflow-y-auto bg-[#1e1e1e] border border-[#3c3c3c] rounded">
                {loading ? (
                  <div className="h-full flex items-center justify-center gap-2 text-[#858585]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading extensions...</span>
                  </div>
                ) : installable.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[#858585]">
                    No available extensions found.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium w-[170px] border-r border-[#3c3c3c]">
                          Name
                        </th>
                        <th className="px-2.5 py-1.5 font-medium w-[75px] border-r border-[#3c3c3c]">
                          Version
                        </th>
                        <th className="px-2.5 py-1.5 font-medium">
                          Description
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {installable.map((ext) => {
                        const isSelected = selectedName === ext.name;
                        return (
                          <tr
                            key={ext.name}
                            onClick={() => setSelectedName(ext.name)}
                            onDoubleClick={() => {
                              setSelectedName(ext.name);
                              void handleInstall(ext.name);
                            }}
                            className={`cursor-pointer border-b border-[#2a2a2a] ${
                              isSelected
                                ? "bg-[#094771] text-white"
                                : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                            }`}
                          >
                            <td className="px-2.5 py-1 font-mono truncate max-w-[170px]">
                              {ext.name}
                            </td>
                            <td className="px-2.5 py-1 text-[#a0a0a0] truncate max-w-[75px]">
                              {ext.defaultVersion || ext.installedVersion || "-"}
                            </td>
                            <td
                              className="px-2.5 py-1 text-[#b0b0b0] truncate max-w-[260px]"
                              title={ext.description ?? ""}
                            >
                              {ext.description ?? ""}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-all">{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="h-12 px-4 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={closeInstallExtensionsModal}
            className="px-4 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs text-[#d4d4d4]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!selectedName || installing}
            onClick={() => void handleInstall()}
            className="flex items-center gap-1.5 px-5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white font-medium"
          >
            {installing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
