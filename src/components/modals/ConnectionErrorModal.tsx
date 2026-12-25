import { useState } from "react";
import { X, XCircle, Copy, Check, RefreshCw, Pencil } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";

export function ConnectionErrorModal() {
  const popup = useAppStore((s) => s.connectionErrorPopup);
  const dismiss = useAppStore((s) => s.dismissConnectionErrorPopup);
  const connections = useAppStore((s) => s.connections);
  const connect = useAppStore((s) => s.connect);
  const switchDatabase = useAppStore((s) => s.switchDatabase);
  const openEditConnectionModal = useAppStore((s) => s.openEditConnectionModal);

  const [copied, setCopied] = useState(false);

  if (!popup) return null;

  const baseId = popup.connectionId.includes("::")
    ? popup.connectionId.split("::")[0]
    : popup.connectionId;
  const dbName = popup.connectionId.includes("::")
    ? popup.connectionId.split("::").slice(1).join("::")
    : null;
  const savedConn = connections.find((c) => c.id === baseId);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(popup.error);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRetry = () => {
    dismiss();
    if (dbName) {
      void switchDatabase(baseId, dbName);
    } else {
      void connect(baseId);
    }
  };

  const handleEdit = () => {
    dismiss();
    if (savedConn) {
      openEditConnectionModal(savedConn);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={dismiss}
    >
      <div
        className="w-[520px] max-w-full bg-[#252526] border border-red-800/70 rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-10 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span className="font-semibold text-sm text-white truncate">
              Connection Failed
            </span>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 text-xs">
          <div className="text-[#cccccc]">
            Unable to connect to{" "}
            <span className="font-semibold text-white">
              {popup.connectionName}
            </span>
            .
          </div>

          <div className="relative">
            <pre className="p-3 pr-16 bg-[#1b1b1c] border border-red-900/50 rounded text-[11px] font-mono text-red-300 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
              {popup.error}
            </pre>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="absolute top-2 right-2 px-2 py-1 rounded bg-[#2d2d30] hover:bg-[#3e3e42] border border-[#454545] text-[10px] text-[#cccccc] flex items-center gap-1"
              title="Copy error message"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-between gap-2 shrink-0">
          <div>
            {savedConn && (
              <button
                type="button"
                onClick={handleEdit}
                className="px-3 py-1.5 rounded text-xs bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#d4d4d4] flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Connection
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="px-3 py-1.5 rounded text-xs bg-[#007acc] hover:bg-[#006bb3] text-white flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="px-3 py-1.5 rounded text-xs bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#d4d4d4]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
