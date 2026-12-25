import { useEffect, useMemo, useState } from "react";
import { X, Eye, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreateViewModalProps {
  connectionId: string | null;
  defaultSchema?: string | null;
  editingViewName?: string | null;
  onClose: () => void;
}

export function CreateViewModal({
  connectionId,
  defaultSchema,
  editingViewName,
  onClose,
}: CreateViewModalProps) {
  const { connections, refreshSchema, setStatusMessage } = useAppStore();

  const conn = connections.find((c) => c.id === connectionId);
  const isPg = conn?.engine === "postgres" || conn?.engine === "redshift";
  const isMysql = conn?.engine === "mysql";
  const isEdit = Boolean(editingViewName);

  const initialName = editingViewName
    ? editingViewName.includes(".")
      ? editingViewName.split(".").slice(1).join(".")
      : editingViewName
    : "";
  const initialSchema =
    defaultSchema ||
    (editingViewName?.includes(".") ? editingViewName.split(".")[0] : isPg ? "public" : "");

  const [schema, setSchema] = useState(initialSchema);
  const [name, setName] = useState(initialName);
  const [query, setQuery] = useState("SELECT * FROM ");
  const [replace, setReplace] = useState(true);
  const [loadingDef, setLoadingDef] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connectionId || !editingViewName) return;
    let cancelled = false;
    setLoadingDef(true);
    setError(null);
    api
      .getViewDefinition(connectionId, editingViewName, initialSchema || null)
      .then((def) => {
        if (!cancelled) {
          setQuery(def);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDef(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connectionId, editingViewName, initialSchema]);

  const previewSql = useMemo(() => {
    const viewName = name.trim() || "my_view";
    const cleanQuery = query.trim().replace(/;+$/, "") || "SELECT 1";
    if (isPg) {
      const qual = schema.trim()
        ? `"${schema.trim()}"."${viewName}"`
        : `"${viewName}"`;
      const kw = replace ? "CREATE OR REPLACE VIEW" : "CREATE VIEW";
      return `${kw} ${qual} AS\n${cleanQuery};`;
    }
    if (isMysql) {
      const kw = replace ? "CREATE OR REPLACE VIEW" : "CREATE VIEW";
      return `${kw} \`${viewName}\` AS\n${cleanQuery};`;
    }
    if (replace) {
      return `DROP VIEW IF EXISTS "${viewName}";\nCREATE VIEW "${viewName}" AS\n${cleanQuery};`;
    }
    return `CREATE VIEW "${viewName}" AS\n${cleanQuery};`;
  }, [isPg, isMysql, schema, name, query, replace]);

  if (!connectionId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !query.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      await api.createView(connectionId, {
        schema: isPg ? schema.trim() || null : null,
        name: name.trim(),
        query: query.trim(),
        replace,
      });
      await refreshSchema(connectionId);
      setStatusMessage(
        `${isEdit ? "Updated" : "Created"} view "${name.trim()}"`
      );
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
        className="w-[620px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-indigo-400" />
            <span className="font-semibold text-sm text-white">
              {isEdit ? `Edit View: ${editingViewName}` : "Create New View"}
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
        <div className="p-4 space-y-3 text-xs overflow-y-auto">
          {isPg && (
            <div className="grid grid-cols-[100px_1fr] items-center gap-2">
              <label className="text-[#cccccc] text-right pr-1">Schema:</label>
              <input
                type="text"
                value={schema}
                onChange={(e) => setSchema(e.target.value)}
                disabled={isEdit}
                placeholder="public"
                className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] disabled:opacity-60 focus:outline-none focus:border-[#007acc]"
              />
            </div>
          )}

          <div className="grid grid-cols-[100px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus={!isEdit}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isEdit}
              placeholder="v_active_orders"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] disabled:opacity-60 focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[100px_1fr] items-start gap-2">
            <label className="text-[#cccccc] text-right pr-1 pt-1">
              SELECT Query:
            </label>
            {loadingDef ? (
              <div className="h-28 flex items-center justify-center gap-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#969696]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading view definition...</span>
              </div>
            ) : (
              <textarea
                rows={6}
                autoFocus={isEdit}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                spellCheck={false}
                placeholder="SELECT id, name FROM orders WHERE status = 'paid'"
                className="p-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] font-mono text-[11px] focus:outline-none focus:border-[#007acc]"
              />
            )}
          </div>

          <div className="grid grid-cols-[100px_1fr] items-center gap-2">
            <span />
            <label className="flex items-center gap-2 text-[#cccccc] cursor-pointer">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
                className="accent-[#007acc]"
              />
              <span>
                {isPg || isMysql
                  ? "CREATE OR REPLACE VIEW"
                  : "Drop existing view before creating"}
              </span>
            </label>
          </div>

          {/* Live SQL Preview */}
          <div className="space-y-1">
            <div className="text-[11px] text-[#969696]">SQL Preview:</div>
            <pre className="p-2.5 bg-[#1b1b1c] border border-[#333333] rounded text-[11px] font-mono text-[#9cdcfe] whitespace-pre-wrap overflow-x-auto max-h-32">
              {previewSql}
            </pre>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-2.5 bg-red-950/50 border border-red-700/60 rounded text-red-300 text-[11px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span className="break-all">{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#d4d4d4]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || loadingDef || !name.trim() || !query.trim()}
            className="px-3 py-1.5 rounded text-xs bg-[#007acc] hover:bg-[#006bb3] disabled:opacity-50 text-white flex items-center gap-1.5"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isEdit ? "Save View" : "Create View"}
          </button>
        </div>
      </form>
    </div>
  );
}
