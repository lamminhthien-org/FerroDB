import { Database, Folder, Globe, Clock, ZoomIn, ZoomOut } from "lucide-react";
import { useAppStore, getBaseConnectionId } from "../../store/useAppStore";

export function StatusBar() {
  const {
    connections,
    activeConnectionId,
    connectedIds,
    statusMessage,
    zoomLevel,
    zoomIn,
    zoomOut,
    resetZoom,
  } = useAppStore();

  const baseActiveId = activeConnectionId
    ? getBaseConnectionId(activeConnectionId)
    : null;
  const activeConn =
    connections.find((c) => c.id === baseActiveId) ?? null;
  const isConnected = activeConnectionId
    ? connectedIds.includes(activeConnectionId)
    : false;

  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const locale = Intl.DateTimeFormat().resolvedOptions().locale || "en-US";

  return (
    <footer className="h-6 bg-[#007acc] text-white text-[11px] flex items-center justify-between px-2.5 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1 font-medium shrink-0">
          <Folder className="w-3 h-3" />
          General
        </span>

        {activeConn && (
          <span className="flex items-center gap-1.5 truncate">
            <span className="opacity-60">/</span>
            <Database className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {activeConn.name} ({activeConn.engine})
            </span>
            <span
              className={`px-1.5 py-0 rounded text-[10px] ${
                isConnected ? "bg-emerald-500/30" : "bg-black/25"
              }`}
            >
              {isConnected ? "Connected" : "Disconnected"}
            </span>
          </span>
        )}

        {statusMessage && (
          <span className="hidden md:inline truncate opacity-90 border-l border-white/25 pl-3">
            {statusMessage}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0 opacity-90 whitespace-nowrap">
        <div className="flex items-center gap-0.5 border-r border-white/25 pr-2 sm:pr-3">
          <button
            onClick={zoomOut}
            title="Zoom Out (Cmd/Ctrl -)"
            className="p-0.5 rounded hover:bg-white/15 transition-colors"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <button
            onClick={resetZoom}
            title="Reset Zoom to 100% (Cmd/Ctrl 0)"
            className="px-1 rounded hover:bg-white/15 transition-colors font-mono tabular-nums min-w-[38px] text-center"
          >
            {Math.round(zoomLevel * 100)}%
          </button>
          <button
            onClick={zoomIn}
            title="Zoom In (Cmd/Ctrl +)"
            className="p-0.5 rounded hover:bg-white/15 transition-colors"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
        </div>
        <span className="hidden md:flex items-center gap-1">
          <Clock className="w-3 h-3 shrink-0" />
          {timezone}
        </span>
        <span className="hidden sm:flex items-center gap-1">
          <Globe className="w-3 h-3 shrink-0" />
          {locale}
        </span>
      </div>
    </footer>
  );
}
