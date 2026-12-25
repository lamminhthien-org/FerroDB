import { useMemo, useState } from "react";
import { X, Zap, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreateTriggerModalProps {
  connectionId: string | null;
  defaultSchema?: string | null;
  defaultTableName?: string | null;
  onClose: () => void;
}

const TIMINGS = ["BEFORE", "AFTER", "INSTEAD OF"] as const;
const PG_EVENTS = ["INSERT", "UPDATE", "DELETE", "TRUNCATE"] as const;
const BASIC_EVENTS = ["INSERT", "UPDATE", "DELETE"] as const;

export function CreateTriggerModal({
  connectionId,
  defaultSchema,
  defaultTableName,
  onClose,
}: CreateTriggerModalProps) {
  const {
    connections,
    schemas,
    refreshSchema,
    loadTableMetadata,
    openCreateFunctionModal,
    setStatusMessage,
  } = useAppStore();

  const conn = connections.find((c) => c.id === connectionId);
  const schemaData = connectionId ? schemas[connectionId] : undefined;
  const isPg = conn?.engine === "postgres" || conn?.engine === "redshift";
  const isMysql = conn?.engine === "mysql";

  const availableTables = schemaData?.tables ?? [];
  const availableFunctions = useMemo(() => {
    if (!schemaData?.schemas) return [];
    const list: string[] = [];
    for (const sg of schemaData.schemas) {
      for (const fn of sg.functions) {
        list.push(`${sg.name}.${fn}`);
      }
    }
    return list;
  }, [schemaData]);

  const [schema, setSchema] = useState(defaultSchema || (isPg ? "public" : ""));
  const [tableName, setTableName] = useState(
    defaultTableName || availableTables[0] || ""
  );
  const [name, setName] = useState("");
  const [timing, setTiming] = useState<string>("AFTER");
  const [events, setEvents] = useState<string[]>(["INSERT"]);
  const [forEach, setForEach] = useState<string>("ROW");
  const [functionName, setFunctionName] = useState(availableFunctions[0] || "");
  const [body, setBody] = useState("BEGIN\n  -- Trigger statements here\nEND");
  const [whenCondition, setWhenCondition] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleEvent = (ev: string) => {
    if (!isPg) {
      setEvents([ev]);
      return;
    }
    setEvents((prev) =>
      prev.includes(ev)
        ? prev.length > 1
          ? prev.filter((e) => e !== ev)
          : prev
        : [...prev, ev]
    );
  };

  const previewSql = useMemo(() => {
    const trName = name.trim() || "my_trigger";
    const tbl = tableName.trim() || "my_table";
    const evSql = events.join(" OR ") || "INSERT";
    if (isPg) {
      const qualTbl = tbl.includes(".")
        ? tbl
        : schema.trim()
        ? `"${schema.trim()}"."${tbl}"`
        : `"${tbl}"`;
      const fn = functionName.trim() || "public.my_trigger_fn";
      const fnCall = fn.endsWith("()") ? fn : `${fn}()`;
      const whenLine = whenCondition.trim()
        ? `\nWHEN (${whenCondition.trim()})`
        : "";
      return `CREATE TRIGGER "${trName}"\n${timing} ${evSql} ON ${qualTbl}\nFOR EACH ${forEach}${whenLine}\nEXECUTE FUNCTION ${fnCall};`;
    }
    if (isMysql) {
      return `CREATE TRIGGER \`${trName}\`\n${timing} ${events[0] || "INSERT"} ON \`${tbl}\`\nFOR EACH ROW\n${body.trim()}`;
    }
    const whenLine = whenCondition.trim() ? `\nWHEN ${whenCondition.trim()}` : "";
    return `CREATE TRIGGER "${trName}"\n${timing} ${events[0] || "INSERT"} ON "${tbl}"\nFOR EACH ROW${whenLine}\n${body.trim()};`;
  }, [isPg, isMysql, name, tableName, schema, timing, events, forEach, functionName, whenCondition, body]);

  if (!connectionId) return null;

  const canSubmit =
    Boolean(name.trim()) &&
    Boolean(tableName.trim()) &&
    events.length > 0 &&
    (isPg ? Boolean(functionName.trim()) : Boolean(body.trim()));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await api.createTrigger(connectionId, {
        schema: isPg ? schema.trim() || null : null,
        tableName: tableName.trim(),
        name: name.trim(),
        timing,
        events,
        forEach,
        functionName: isPg ? functionName.trim() : null,
        body: isPg ? null : body.trim(),
        whenCondition: whenCondition.trim() || null,
      });
      await refreshSchema(connectionId);
      await loadTableMetadata(connectionId, tableName.trim(), true);
      setStatusMessage(`Created trigger "${name.trim()}" on ${tableName.trim()}`);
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
        className="w-[600px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-orange-400" />
            <span className="font-semibold text-sm text-white">
              Create New Trigger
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
          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="trg_my_table_audit"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Table:</label>
            {availableTables.length > 0 ? (
              <select
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
              >
                {availableTables.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="orders"
                className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
              />
            )}
          </div>

          <div className="grid grid-cols-[110px_1fr_90px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Timing:</label>
            <select
              value={timing}
              onChange={(e) => setTiming(e.target.value)}
              className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
            >
              {(isMysql ? TIMINGS.slice(0, 2) : TIMINGS).map((tm) => (
                <option key={tm} value={tm}>
                  {tm}
                </option>
              ))}
            </select>

            {isPg && (
              <>
                <label className="text-[#cccccc] text-right pr-1">For Each:</label>
                <select
                  value={forEach}
                  onChange={(e) => setForEach(e.target.value)}
                  className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                >
                  <option value="ROW">ROW</option>
                  <option value="STATEMENT">STATEMENT</option>
                </select>
              </>
            )}
          </div>

          <div className="grid grid-cols-[110px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Events:</label>
            <div className="flex items-center gap-3 flex-wrap">
              {(isPg ? PG_EVENTS : BASIC_EVENTS).map((ev) => (
                <label
                  key={ev}
                  className="flex items-center gap-1.5 text-[#cccccc] cursor-pointer"
                >
                  <input
                    type={isPg ? "checkbox" : "radio"}
                    name="trigger-event"
                    checked={events.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="accent-[#007acc]"
                  />
                  <span>{ev}</span>
                </label>
              ))}
            </div>
          </div>

          {isPg ? (
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-[#cccccc] text-right pr-1">Function:</label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <input
                    type="text"
                    list="pg-trigger-functions"
                    value={functionName}
                    onChange={(e) => setFunctionName(e.target.value)}
                    placeholder="public.fn_orders_audit"
                    className="w-full h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
                  />
                  <datalist id="pg-trigger-functions">
                    {availableFunctions.map((fn) => (
                      <option key={fn} value={fn} />
                    ))}
                  </datalist>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openCreateFunctionModal(connectionId, schema || "public");
                  }}
                  className="h-7 px-2 rounded bg-[#333333] hover:bg-[#3e3e42] text-amber-300 text-[11px] shrink-0"
                  title="Create a new trigger function first"
                >
                  + New Function
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-[110px_1fr] items-start gap-2">
              <label className="text-[#cccccc] text-right pr-1 pt-1">Body:</label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                spellCheck={false}
                className="p-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] font-mono text-[11px] focus:outline-none focus:border-[#007acc]"
              />
            </div>
          )}

          {!isMysql && (
            <div className="grid grid-cols-[110px_1fr] items-center gap-2">
              <label className="text-[#cccccc] text-right pr-1">
                WHEN (opt):
              </label>
              <input
                type="text"
                value={whenCondition}
                onChange={(e) => setWhenCondition(e.target.value)}
                placeholder="e.g. OLD.status IS DISTINCT FROM NEW.status"
                className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
              />
            </div>
          )}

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
            disabled={submitting || !canSubmit}
            className="px-3 py-1.5 rounded text-xs bg-[#007acc] hover:bg-[#006bb3] disabled:opacity-50 text-white flex items-center gap-1.5"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create Trigger
          </button>
        </div>
      </form>
    </div>
  );
}
