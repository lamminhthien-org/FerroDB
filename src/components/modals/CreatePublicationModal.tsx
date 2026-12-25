import { useMemo, useState } from "react";
import { X, Radio, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreatePublicationModalProps {
  connectionId: string | null;
  onClose: () => void;
}

export function CreatePublicationModal({
  connectionId,
  onClose,
}: CreatePublicationModalProps) {
  const { schemas, refreshSchema, setStatusMessage } = useAppStore();

  const [name, setName] = useState("");
  const [allTables, setAllTables] = useState(true);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [manualTables, setManualTables] = useState("");
  const [publishInsert, setPublishInsert] = useState(true);
  const [publishUpdate, setPublishUpdate] = useState(true);
  const [publishDelete, setPublishDelete] = useState(true);
  const [publishTruncate, setPublishTruncate] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableTables = useMemo(() => {
    if (!connectionId) return [];
    const schema = schemas[connectionId];
    if (!schema) return [];
    const list: string[] = [];
    if (schema.schemas && schema.schemas.length > 0) {
      for (const sg of schema.schemas) {
        for (const t of sg.tables) {
          list.push(`${sg.name}.${t}`);
        }
      }
    } else {
      for (const t of schema.tables) {
        list.push(t);
      }
    }
    return list;
  }, [connectionId, schemas]);

  const effectiveTables = useMemo(() => {
    const manual = manualTables
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    return Array.from(new Set([...selectedTables, ...manual]));
  }, [selectedTables, manualTables]);

  const previewSql = useMemo(() => {
    const pubName = name.trim() || "my_publication";
    const ops: string[] = [];
    if (publishInsert) ops.push("insert");
    if (publishUpdate) ops.push("update");
    if (publishDelete) ops.push("delete");
    if (publishTruncate) ops.push("truncate");

    let target = "";
    if (allTables) {
      target = " FOR ALL TABLES";
    } else if (effectiveTables.length > 0) {
      target = ` FOR TABLE ${effectiveTables.join(", ")}`;
    }
    return `CREATE PUBLICATION "${pubName.replace(/"/g, '""')}"${target} WITH (publish = '${ops.join(", ")}');`;
  }, [
    name,
    allTables,
    effectiveTables,
    publishInsert,
    publishUpdate,
    publishDelete,
    publishTruncate,
  ]);

  if (!connectionId) return null;

  const toggleTable = (tbl: string) => {
    setSelectedTables((prev) =>
      prev.includes(tbl) ? prev.filter((x) => x !== tbl) : [...prev, tbl]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    setSubmitting(true);
    setError(null);
    try {
      await api.createPublication(connectionId, {
        name: trimmedName,
        allTables,
        tables: allTables ? null : effectiveTables,
        publishInsert,
        publishUpdate,
        publishDelete,
        publishTruncate,
      });
      await refreshSchema(connectionId);
      setStatusMessage(`Created publication "${trimmedName}"`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-[540px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-sky-400" />
            <span className="font-semibold text-sm text-white">
              Create Publication
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs max-h-[75vh] overflow-auto">
          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my_publication"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[120px_1fr] items-start gap-2">
            <label className="text-[#cccccc] text-right pr-1 pt-1">
              Scope:
            </label>
            <div className="space-y-2">
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                  <input
                    type="radio"
                    checked={allTables}
                    onChange={() => setAllTables(true)}
                  />
                  <span>For All Tables</span>
                </label>
                <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                  <input
                    type="radio"
                    checked={!allTables}
                    onChange={() => setAllTables(false)}
                  />
                  <span>Specific Tables</span>
                </label>
              </div>

              {!allTables && (
                <div className="space-y-2">
                  {availableTables.length > 0 && (
                    <div className="max-h-32 overflow-auto bg-[#1e1e1e] border border-[#3c3c3c] rounded p-2 space-y-1">
                      {availableTables.map((tbl) => (
                        <label
                          key={tbl}
                          className="flex items-center gap-2 text-[#d4d4d4] cursor-pointer hover:text-white"
                        >
                          <input
                            type="checkbox"
                            checked={selectedTables.includes(tbl)}
                            onChange={() => toggleTable(tbl)}
                          />
                          <span className="font-mono text-[11px]">{tbl}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={manualTables}
                    onChange={(e) => setManualTables(e.target.value)}
                    placeholder="Additional tables (comma-separated, e.g. public.users, public.orders)"
                    className="w-full h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">
              Operations:
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishInsert}
                  onChange={(e) => setPublishInsert(e.target.checked)}
                />
                <span>INSERT</span>
              </label>
              <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishUpdate}
                  onChange={(e) => setPublishUpdate(e.target.checked)}
                />
                <span>UPDATE</span>
              </label>
              <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishDelete}
                  onChange={(e) => setPublishDelete(e.target.checked)}
                />
                <span>DELETE</span>
              </label>
              <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishTruncate}
                  onChange={(e) => setPublishTruncate(e.target.checked)}
                />
                <span>TRUNCATE</span>
              </label>
            </div>
          </div>

          <div className="space-y-1 pt-1">
            <div className="text-[11px] text-[#969696]">SQL Preview</div>
            <pre className="p-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[11px] font-mono text-[#ce9178] whitespace-pre-wrap break-all">
              {previewSql}
            </pre>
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
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#333337] hover:bg-[#3e3e42] border border-[#454545] text-xs text-[#d4d4d4]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="flex items-center gap-1.5 px-5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white font-medium"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create
          </button>
        </div>
      </form>
    </div>
  );
}
