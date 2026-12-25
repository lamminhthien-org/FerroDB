import { useMemo, useState } from "react";
import { X, Braces, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreateFunctionModalProps {
  connectionId: string | null;
  defaultSchema?: string | null;
  onClose: () => void;
}

const PG_RETURN_TYPES = [
  "trigger",
  "event_trigger",
  "void",
  "integer",
  "bigint",
  "text",
  "boolean",
  "numeric",
  "jsonb",
  "record",
];

const PG_LANGUAGES = ["plpgsql", "sql"];

export function CreateFunctionModal({
  connectionId,
  defaultSchema,
  onClose,
}: CreateFunctionModalProps) {
  const { connections, refreshSchema, setStatusMessage } = useAppStore();

  const conn = connections.find((c) => c.id === connectionId);
  const isMysql = conn?.engine === "mysql";

  const [schema, setSchema] = useState(defaultSchema || (isMysql ? "" : "public"));
  const [name, setName] = useState("");
  const [parameters, setParameters] = useState("");
  const [returnType, setReturnType] = useState(isMysql ? "INT" : "trigger");
  const [language, setLanguage] = useState("plpgsql");
  const [replace, setReplace] = useState(true);
  const [body, setBody] = useState(
    isMysql
      ? "BEGIN\n  RETURN 1;\nEND"
      : "BEGIN\n  -- Trigger logic here\n  RETURN NEW;\nEND;"
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewSql = useMemo(() => {
    const fnName = name.trim() || "my_function";
    if (isMysql) {
      return `CREATE FUNCTION \`${fnName}\`(${parameters.trim()})\nRETURNS ${returnType.trim() || "INT"}\nDETERMINISTIC\n${body.trim() || "BEGIN\n  RETURN 1;\nEND"}`;
    }
    const qual = schema.trim() ? `"${schema.trim()}"."${fnName}"` : `"${fnName}"`;
    const kw = replace ? "CREATE OR REPLACE FUNCTION" : "CREATE FUNCTION";
    return `${kw} ${qual}(${parameters.trim()})\nRETURNS ${returnType.trim() || "void"}\nLANGUAGE ${language}\nAS $function$\n${body.trim()}\n$function$;`;
  }, [isMysql, schema, name, parameters, returnType, language, replace, body]);

  if (!connectionId) return null;

  const applyTemplate = (kind: "trigger" | "event_trigger" | "scalar") => {
    if (isMysql) {
      setParameters("a INT, b INT");
      setReturnType("INT");
      setBody("BEGIN\n  RETURN a + b;\nEND");
      return;
    }
    if (kind === "trigger") {
      setParameters("");
      setReturnType("trigger");
      setLanguage("plpgsql");
      setBody("BEGIN\n  -- Modify NEW or log changes\n  RETURN NEW;\nEND;");
    } else if (kind === "event_trigger") {
      setParameters("");
      setReturnType("event_trigger");
      setLanguage("plpgsql");
      setBody("BEGIN\n  RAISE NOTICE 'DDL event: %', tg_tag;\nEND;");
    } else {
      setParameters("a integer, b integer");
      setReturnType("integer");
      setLanguage("plpgsql");
      setBody("BEGIN\n  RETURN a + b;\nEND;");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !returnType.trim() || !body.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      await api.createFunction(connectionId, {
        schema: isMysql ? null : schema.trim() || null,
        name: name.trim(),
        parameters: parameters.trim(),
        returnType: returnType.trim(),
        language: isMysql ? "sql" : language,
        body: body.trim(),
        replace,
      });
      await refreshSchema(connectionId);
      setStatusMessage(`Created function "${name.trim()}"`);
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
            <Braces className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-sm text-white">
              Create New Function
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
          {/* Quick Templates */}
          {!isMysql && (
            <div className="flex items-center gap-2 pb-1 border-b border-[#333333]">
              <span className="text-[#969696] text-[11px]">Template:</span>
              <button
                type="button"
                onClick={() => applyTemplate("trigger")}
                className="px-2 py-0.5 rounded bg-[#333333] hover:bg-[#3e3e42] text-[#cccccc] text-[11px]"
              >
                Trigger Function
              </button>
              <button
                type="button"
                onClick={() => applyTemplate("event_trigger")}
                className="px-2 py-0.5 rounded bg-[#333333] hover:bg-[#3e3e42] text-[#cccccc] text-[11px]"
              >
                Event Trigger Function
              </button>
              <button
                type="button"
                onClick={() => applyTemplate("scalar")}
                className="px-2 py-0.5 rounded bg-[#333333] hover:bg-[#3e3e42] text-[#cccccc] text-[11px]"
              >
                Scalar Function
              </button>
            </div>
          )}

          {!isMysql && (
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-[#cccccc] text-right pr-1">Schema:</label>
              <input
                type="text"
                value={schema}
                onChange={(e) => setSchema(e.target.value)}
                placeholder="public"
                className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
              />
            </div>
          )}

          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="fn_my_trigger"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Parameters:</label>
            <input
              type="text"
              value={parameters}
              onChange={(e) => setParameters(e.target.value)}
              placeholder={isMysql ? "a INT, b INT" : "Leave empty for trigger, or e.g. p_id integer"}
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[110px_1fr_90px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Returns:</label>
            <div>
              <input
                type="text"
                list="pg-return-types"
                value={returnType}
                onChange={(e) => setReturnType(e.target.value)}
                className="w-full h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
              />
              {!isMysql && (
                <datalist id="pg-return-types">
                  {PG_RETURN_TYPES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              )}
            </div>

            {!isMysql && (
              <>
                <label className="text-[#cccccc] text-right pr-1">Language:</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                >
                  {PG_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="grid grid-cols-[110px_1fr] items-start gap-2">
            <label className="text-[#cccccc] text-right pr-1 pt-1">Body:</label>
            <textarea
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              spellCheck={false}
              className="p-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] font-mono text-[11px] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <span />
            <label className="flex items-center gap-2 text-[#cccccc] cursor-pointer">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
                className="accent-[#007acc]"
              />
              <span>{isMysql ? "Drop existing function if exists" : "CREATE OR REPLACE"}</span>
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
            disabled={submitting || !name.trim() || !returnType.trim() || !body.trim()}
            className="px-3 py-1.5 rounded text-xs bg-[#007acc] hover:bg-[#006bb3] disabled:opacity-50 text-white flex items-center gap-1.5"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create Function
          </button>
        </div>
      </form>
    </div>
  );
}
