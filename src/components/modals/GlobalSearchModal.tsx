import { useState } from "react";
import { X, Search, Table2, Loader2, Database, FileText } from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type { SearchHit } from "../../types";

export function GlobalSearchModal() {
  const { connections, connectedIds, openTableTab, setModal } = useAppStore();
  const [tab, setTab] = useState<"metadata" | "fulltext" | "files">("metadata");
  const [query, setQuery] = useState("");
  const [selectedConnIds, setSelectedConnIds] = useState<string[]>(
    connectedIds.length > 0 ? connectedIds : connections.map((c) => c.id)
  );
  const [maxRows, setMaxRows] = useState(100);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [showConnectedOnly, setShowConnectedOnly] = useState(true);
  const [searchInNumbers, setSearchInNumbers] = useState(false);
  const [searchInLobs, setSearchInLobs] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);

  const toggleConn = (id: string) => {
    setSelectedConnIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSearch = async () => {
    if (!query.trim()) return;
    if (tab === "files") {
      setHits([]);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchDatabase({
        connectionIds: selectedConnIds,
        query: query.trim(),
        mode: tab,
        maxRows,
        caseSensitive,
      });
      setHits(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleOpenHit = (hit: SearchHit) => {
    const targetTable = hit.tableName || hit.objectName;
    if (targetTable) {
      openTableTab(hit.connectionId, targetTable);
      setModal("globalSearch", false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-[760px] max-w-full h-[540px] bg-[#252526] border border-[#454545] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="h-11 px-4 bg-[#2d2d30] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-[#3794ff]" />
            <span className="font-semibold text-sm text-white">
              Global Search
            </span>
          </div>
          <button
            onClick={() => setModal("globalSearch", false)}
            className="p-1 rounded hover:bg-[#3e3e42] text-[#969696] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center border-b border-[#3c3c3c] px-4 bg-[#2d2d30] shrink-0">
          {(
            [
              ["files", "File Search"],
              ["fulltext", "DB Full-Text"],
              ["metadata", "DB Metadata"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-xs border-b-2 ${
                tab === id
                  ? "border-[#007acc] text-white font-medium"
                  : "border-transparent text-[#969696] hover:text-[#d4d4d4]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Search Controls */}
        <div className="p-3 border-b border-[#333333] space-y-2.5 shrink-0">
          <div className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              placeholder={
                tab === "metadata"
                  ? "Search tables, columns, views, indexes..."
                  : tab === "fulltext"
                  ? "Search text inside table rows..."
                  : "Search workspace scripts & files..."
              }
              className="flex-1 h-7 px-2.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
            />
            <button
              disabled={searching}
              onClick={handleSearch}
              className="flex items-center gap-1.5 px-4 h-7 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-xs text-white font-medium"
            >
              {searching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              Search
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#cccccc]">
            <label className="flex items-center gap-1.5">
              <span>Max rows:</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={maxRows}
                onChange={(e) => setMaxRows(Number(e.target.value) || 100)}
                className="w-20 h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
              />
              Case-sensitive
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={searchInNumbers}
                onChange={(e) => setSearchInNumbers(e.target.checked)}
              />
              Search in numbers
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={searchInLobs}
                onChange={(e) => setSearchInLobs(e.target.checked)}
              />
              Search in LOBs
            </label>
          </div>

          {tab !== "files" && (
            <div className="space-y-1.5 pt-0.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#cccccc] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showConnectedOnly}
                  onChange={(e) => setShowConnectedOnly(e.target.checked)}
                />
                Show connected databases only
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[#969696]">Databases:</span>
                {connections
                  .filter((c) => !showConnectedOnly || connectedIds.includes(c.id))
                  .map((c) => (
                    <label
                      key={c.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1e1e1e] border border-[#3c3c3c] text-[11px] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedConnIds.includes(c.id)}
                        onChange={() => toggleConn(c.id)}
                      />
                      <Database className="w-3 h-3 text-sky-400" />
                      <span>{c.name}</span>
                    </label>
                  ))}
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Results */}
        <div className="flex-1 overflow-auto p-2">
          {tab === "files" ? (
            <div className="h-full flex flex-col items-center justify-center text-[#858585] gap-2 text-xs">
              <FileText className="w-8 h-8 opacity-30" />
              <span>No workspace script files matched.</span>
            </div>
          ) : hits.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[#858585] text-xs">
              {searching ? "Searching..." : "Enter a query and press Search."}
            </div>
          ) : (
            <div className="space-y-1">
              {hits.map((hit, i) => (
                <button
                  key={`${hit.connectionId}:${hit.objectName}:${i}`}
                  onClick={() => handleOpenHit(hit)}
                  className="w-full text-left px-3 py-2 rounded hover:bg-[#2a2d2e] border border-transparent hover:border-[#3c3c3c] flex items-center gap-3"
                >
                  <Table2 className="w-4 h-4 text-sky-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-white text-xs truncate">
                        {hit.objectName}
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-[#333337] text-[10px] text-[#cccccc]">
                        {hit.objectType}
                      </span>
                      <span className="text-[11px] text-[#858585] ml-auto">
                        {hit.connectionName}
                      </span>
                    </div>
                    {hit.snippet && (
                      <div className="text-[11px] text-[#969696] truncate mt-0.5 font-mono">
                        {hit.snippet}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
