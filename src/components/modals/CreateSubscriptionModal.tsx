import { useEffect, useMemo, useState } from "react";
import { X, Rss, Loader2, AlertCircle } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { SubscriptionInfo } from "../../types";

interface CreateSubscriptionModalProps {
  connectionId: string | null;
  editingSubscription?: SubscriptionInfo | null;
  onClose: () => void;
}

export function CreateSubscriptionModal({
  connectionId,
  editingSubscription = null,
  onClose,
}: CreateSubscriptionModalProps) {
  const { refreshSchema, setStatusMessage } = useAppStore();
  const isEditing = Boolean(editingSubscription);

  const [name, setName] = useState(editingSubscription?.name ?? "");
  const [connectionInfo, setConnectionInfo] = useState(
    editingSubscription?.connectionInfo ??
      "host=localhost port=5432 dbname=postgres user=postgres password="
  );
  const [publicationsInput, setPublicationsInput] = useState(
    editingSubscription ? editingSubscription.publications.join(", ") : ""
  );
  const [enabled, setEnabled] = useState(editingSubscription?.enabled ?? true);
  const [copyData, setCopyData] = useState(true);
  const [createSlot, setCreateSlot] = useState(true);
  const [slotName, setSlotName] = useState(editingSubscription?.slotName ?? "");
  const [clearSlotName, setClearSlotName] = useState(false);
  const [refreshPublication, setRefreshPublication] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (editingSubscription) {
      setName(editingSubscription.name);
      setConnectionInfo(editingSubscription.connectionInfo ?? "");
      setPublicationsInput(editingSubscription.publications.join(", "));
      setEnabled(editingSubscription.enabled);
      setSlotName(editingSubscription.slotName ?? "");
      setClearSlotName(false);
      setRefreshPublication(false);
      setError(null);
    }
  }, [editingSubscription]);

  const publications = useMemo(
    () =>
      publicationsInput
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
    [publicationsInput]
  );

  const alterStatements = useMemo(() => {
    if (!editingSubscription) return [];
    const curName = editingSubscription.name;
    const qCur = `"${curName.replace(/"/g, '""')}"`;
    const stmts: string[] = [];

    if (!enabled && editingSubscription.enabled) {
      stmts.push(`ALTER SUBSCRIPTION ${qCur} DISABLE;`);
    }

    const trimmedConn = connectionInfo.trim();
    if (
      trimmedConn &&
      trimmedConn !== (editingSubscription.connectionInfo ?? "")
    ) {
      stmts.push(
        `ALTER SUBSCRIPTION ${qCur} CONNECTION '${trimmedConn.replace(/'/g, "''")}';`
      );
    }

    const prevPubs = editingSubscription.publications ?? [];
    const pubsChanged =
      publications.length !== prevPubs.length ||
      publications.some((p, i) => p !== prevPubs[i]);
    if (publications.length > 0 && pubsChanged) {
      const pubsSql = publications
        .map((p) => `"${p.replace(/"/g, '""')}"`)
        .join(", ");
      const shouldRefresh = refreshPublication && enabled;
      stmts.push(
        `ALTER SUBSCRIPTION ${qCur} SET PUBLICATION ${pubsSql} WITH (refresh = ${shouldRefresh});`
      );
    }

    if (clearSlotName) {
      if (editingSubscription.slotName) {
        stmts.push(`ALTER SUBSCRIPTION ${qCur} SET (slot_name = NONE);`);
      }
    } else if (
      slotName.trim() &&
      slotName.trim() !== (editingSubscription.slotName ?? "")
    ) {
      stmts.push(
        `ALTER SUBSCRIPTION ${qCur} SET (slot_name = '${slotName.trim().replace(/'/g, "''")}');`
      );
    }

    if (enabled && !editingSubscription.enabled) {
      stmts.push(`ALTER SUBSCRIPTION ${qCur} ENABLE;`);
    }

    const trimmedName = name.trim();
    if (trimmedName && trimmedName !== curName) {
      stmts.push(
        `ALTER SUBSCRIPTION ${qCur} RENAME TO "${trimmedName.replace(/"/g, '""')}";`
      );
    }

    return stmts;
  }, [
    editingSubscription,
    name,
    connectionInfo,
    publications,
    enabled,
    slotName,
    clearSlotName,
    refreshPublication,
  ]);

  const previewSql = useMemo(() => {
    if (isEditing) {
      return alterStatements.length > 0
        ? alterStatements.join("\n")
        : "-- No changes";
    }
    const subName = name.trim() || "my_subscription";
    const conn = connectionInfo.trim().replace(/'/g, "''");
    const pubs =
      publications.length > 0
        ? publications.map((p) => `"${p.replace(/"/g, '""')}"`).join(", ")
        : '"pub_main"';
    const opts = [
      `enabled = ${enabled}`,
      `copy_data = ${copyData}`,
      `create_slot = ${createSlot}`,
    ];
    if (slotName.trim()) {
      opts.push(`slot_name = '${slotName.trim().replace(/'/g, "''")}'`);
    }
    return `CREATE SUBSCRIPTION "${subName.replace(/"/g, '""')}"\n  CONNECTION '${conn}'\n  PUBLICATION ${pubs}\n  WITH (${opts.join(", ")});`;
  }, [
    isEditing,
    alterStatements,
    name,
    connectionInfo,
    publications,
    enabled,
    copyData,
    createSlot,
    slotName,
  ]);

  if (!connectionId) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedConn = connectionInfo.trim();
    if (!trimmedName || !trimmedConn || publications.length === 0) return;

    setSubmitting(true);
    setError(null);
    try {
      if (isEditing && editingSubscription) {
        if (alterStatements.length === 0) {
          onClose();
          return;
        }
        await api.updateSubscription(connectionId, {
          name: editingSubscription.name,
          newName:
            trimmedName !== editingSubscription.name ? trimmedName : null,
          connectionInfo: trimmedConn,
          publications,
          enabled,
          slotName: clearSlotName ? null : slotName.trim() || null,
          clearSlotName,
          refreshPublication: refreshPublication && enabled,
        });
        await refreshSchema(connectionId);
        setStatusMessage(`Updated subscription "${trimmedName}"`);
        onClose();
      } else {
        await api.createSubscription(connectionId, {
          name: trimmedName,
          connectionInfo: trimmedConn,
          publications,
          enabled,
          copyData,
          createSlot,
          slotName: slotName.trim() || null,
        });
        await refreshSchema(connectionId);
        setStatusMessage(`Created subscription "${trimmedName}"`);
        onClose();
      }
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
        className="w-[560px] max-w-full bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Rss className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm text-white">
              {isEditing ? "Edit Subscription" : "Create Subscription"}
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
          <div className="grid grid-cols-[130px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Name:</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my_subscription"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[130px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">
              Connection String:
            </label>
            <input
              type="text"
              value={connectionInfo}
              onChange={(e) => setConnectionInfo(e.target.value)}
              placeholder="host=localhost port=5432 dbname=mydb user=rep password=secret"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded font-mono text-[11px] text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[130px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">
              Publications:
            </label>
            <input
              type="text"
              value={publicationsInput}
              onChange={(e) => setPublicationsInput(e.target.value)}
              placeholder="pub_main, pub_analytics"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[130px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">
              Slot Name (optional):
            </label>
            <input
              type="text"
              value={slotName}
              disabled={isEditing && clearSlotName}
              onChange={(e) => setSlotName(e.target.value)}
              placeholder="Leave blank for default"
              className="h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] placeholder-[#6e6e6e] disabled:opacity-50 focus:outline-none focus:border-[#007acc]"
            />
          </div>

          <div className="grid grid-cols-[130px_1fr] items-center gap-2">
            <label className="text-[#cccccc] text-right pr-1">Options:</label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <span>Enabled</span>
              </label>
              {isEditing ? (
                <>
                  <label
                    className={`flex items-center gap-1.5 cursor-pointer ${
                      enabled ? "text-[#d4d4d4]" : "text-[#7a7a7a]"
                    }`}
                    title="Refresh publication tables on update (requires subscription to be enabled)"
                  >
                    <input
                      type="checkbox"
                      checked={refreshPublication && enabled}
                      disabled={!enabled}
                      onChange={(e) => setRefreshPublication(e.target.checked)}
                    />
                    <span>Refresh Publication</span>
                  </label>
                  <label
                    className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer"
                    title="Disassociate replication slot (SET slot_name = NONE)"
                  >
                    <input
                      type="checkbox"
                      checked={clearSlotName}
                      onChange={(e) => setClearSlotName(e.target.checked)}
                    />
                    <span>Clear Slot (NONE)</span>
                  </label>
                </>
              ) : (
                <>
                  <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={copyData}
                      onChange={(e) => setCopyData(e.target.checked)}
                    />
                    <span>Copy Data</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-[#d4d4d4] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createSlot}
                      onChange={(e) => setCreateSlot(e.target.checked)}
                    />
                    <span>Create Slot</span>
                  </label>
                </>
              )}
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
            disabled={
              !name.trim() ||
              !connectionInfo.trim() ||
              publications.length === 0 ||
              submitting ||
              (isEditing && alterStatements.length === 0)
            }
            className="flex items-center gap-1.5 px-5 py-1.5 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white font-medium"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isEditing ? "Save Changes" : "Create"}
          </button>
        </div>
      </form>
    </div>
  );
}
