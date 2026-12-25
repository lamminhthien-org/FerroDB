import { useState } from "react";
import { X, Zap, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";

interface CreateEventTriggerModalProps {
  connectionId: string | null;
  onClose: () => void;
}

const EVENT_TYPES = [
  "ddl_command_start",
  "ddl_command_end",
  "table_rewrite",
  "sql_drop",
] as const;

export function CreateEventTriggerModal({
  connectionId,
  onClose,
}: CreateEventTriggerModalProps) {
  const { refreshSchema, setStatusMessage } = useAppStore();

  const [name, setName] = useState("");
  const [event, setEvent] = useState<string>(EVENT_TYPES[0]);
  const [functionName, setFunctionName] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!connectionId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedFn = functionName.trim();
    if (!trimmedName || !trimmedFn) return;

    const tags = tagFilter
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSubmitting(true);
    setError(null);
    try {
      await api.createEventTrigger(connectionId, {
        name: trimmedName,
        event,
        functionName: trimmedFn,
        tags: tags.length > 0 ? tags : null,
      });
      await refreshSchema(connectionId);
      setStatusMessage(`Created event trigger "${trimmedName}"`);
      setName("");
      setFunctionName("");
      setTagFilter("");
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
        className="w-[480px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-orange-400" />
            <span className="font-semibold text-sm text-white">
              Create Event Trigger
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
        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my_event_trigger"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Event:</label>
            <select
              value={event}
              onChange={(e) => setEvent(e.target.value)}
              className="h-7 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
            >
              {EVENT_TYPES.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Function:</label>
            <input
              type="text"
              value={functionName}
              onChange={(e) => setFunctionName(e.target.value)}
              placeholder="public.my_event_trigger_fn"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[120px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">
              Tag Filter (optional):
            </label>
            <input
              type="text"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="CREATE TABLE, ALTER TABLE"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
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
            disabled={!name.trim() || !functionName.trim() || submitting}
            className="flex items-center gap-1.5 px-5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white font-medium"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            OK
          </button>
        </div>
      </form>
    </div>
  );
}
