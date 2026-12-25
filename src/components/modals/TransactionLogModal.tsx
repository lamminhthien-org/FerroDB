import { useState, useEffect, useCallback } from "react";
import { X, ScrollText, Search, RefreshCw, Loader2 } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { QueryHistoryEntry } from "../../types";

export function TransactionLogModal() {
  const { activeConnectionId, setModal } = useAppStore();
  const [entries, setEntries] = useState<QueryHistoryEntry[]>([]);
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(true);
  const [showPreviousTransactions, setShowPreviousTransactions] = useState(true);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getQueryHistory(
        showAll ? undefined : activeConnectionId ?? undefined,
        search.trim() || undefined
      );
      setEntries(data);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [activeConnectionId, search, showAll]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-[880px] max-w-full h-[560px] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-11 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-purple-400" />
            <span className="font-semibold text-sm text-white">
              Transaction Log / Query Manager
            </span>
          </div>
          <button
            onClick={() => setModal("transactionLog", false)}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2 bg-[#252526] border-b border-[#333333] flex items-center gap-3 shrink-0">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#858585] absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Type query part to search in query history"
              className="w-full h-7 pl-8 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
            />
          </div>
          <button
            onClick={load}
            className="flex items-center gap-1 px-2.5 h-7 rounded bg-[#333337] hover:bg-[#3e3e42] text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          {loading && entries.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-[#858585] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading query history...
            </div>
          ) : entries.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-[#858585] text-xs">
              No queries recorded yet.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#2d2d30] border-b border-[#3c3c3c] text-[#969696]">
                <tr>
                  <th className="py-2 px-3 font-medium w-36">Time</th>
                  <th className="py-2 px-2 font-medium w-20">Type</th>
                  <th className="py-2 px-2 font-medium">Text</th>
                  <th className="py-2 px-2 font-medium w-20 text-right">
                    Duration
                  </th>
                  <th className="py-2 px-2 font-medium w-16 text-right">Rows</th>
                  <th className="py-2 px-3 font-medium w-36">Result</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const isSuccess = e.result === "Success";
                  return (
                    <tr
                      key={e.id}
                      className="border-b border-[#2d2d2d] hover:bg-[#2a2d2e]"
                    >
                      <td className="py-1.5 px-3 font-mono text-[11px] text-[#969696] whitespace-nowrap">
                        {e.time}
                      </td>
                      <td className="py-1.5 px-2">
                        <span className="px-1.5 py-0.5 rounded bg-[#333337] text-[10px] font-mono text-sky-300">
                          {e.queryType}
                        </span>
                      </td>
                      <td
                        className="py-1.5 px-2 font-mono text-[11px] text-[#d4d4d4] max-w-[360px] truncate"
                        title={e.sql}
                      >
                        {e.sql}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-[11px] text-[#cccccc]">
                        {e.durationMs} ms
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-[11px] text-[#cccccc]">
                        {e.rows}
                      </td>
                      <td
                        className={`py-1.5 px-3 text-[11px] truncate max-w-[160px] ${
                          isSuccess ? "text-emerald-400" : "text-rose-400"
                        }`}
                        title={e.result}
                      >
                        {e.result}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Checkboxes */}
        <div className="h-10 px-4 bg-[#2d2d30] border-t border-[#3c3c3c] flex items-center justify-between shrink-0 text-xs text-[#cccccc]">
          <div className="flex items-center gap-5">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
              />
              Show all queries
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showPreviousTransactions}
                onChange={(e) => setShowPreviousTransactions(e.target.checked)}
              />
              Show previous transactions
            </label>
          </div>
          <span className="text-[11px] text-[#858585]">
            {entries.length} {entries.length === 1 ? "entry" : "entries"}
          </span>
        </div>
      </div>
    </div>
  );
}
