import React, { useCallback, useEffect, useState } from "react";
import { Database, Grid3x3, Network, Settings2 } from "lucide-react";
import { api } from "../../api/tauri";
import type { EditorTab, TableMetadata, TableSubTab } from "../../types";
import { TablePropertiesTab } from "./TablePropertiesTab";
import { DataGridTab } from "./DataGridTab";
import { ErDiagramTab } from "./ErDiagramTab";

interface TableEditorProps {
  tab: EditorTab;
}

export const TableEditor: React.FC<TableEditorProps> = ({ tab }) => {
  const [activeSubTab, setActiveSubTab] = useState<TableSubTab>(
    tab.initialSubTab ?? "data"
  );
  const [metadata, setMetadata] = useState<TableMetadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab.initialSubTab) {
      setActiveSubTab(tab.initialSubTab);
    }
  }, [tab.navNonce, tab.initialSubTab]);

  const tableName = tab.tableName || tab.title;

  const loadMetadata = useCallback(async () => {
    if (!tab.connectionId || !tableName) return;
    setLoading(true);
    setError(null);
    try {
      const meta = await api.getTableMetadata(tab.connectionId, tableName);
      setMetadata(meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [tab.connectionId, tableName]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  const subTabs: { id: TableSubTab; label: string; icon: React.ReactNode }[] = [
    { id: "properties", label: "Properties", icon: <Settings2 className="w-3.5 h-3.5" /> },
    { id: "data", label: "Data", icon: <Grid3x3 className="w-3.5 h-3.5" /> },
    { id: "diagram", label: "Diagram", icon: <Network className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1f22] text-[#dfe1e5] select-none overflow-hidden">
      {/* Sub-tab bar */}
      <div className="flex items-center justify-between gap-2 h-8 px-2 bg-[#2b2d30] border-b border-[#393b40] shrink-0">
        <div className="flex items-center gap-0.5 h-full shrink-0">
          {subTabs.map((st) => {
            const active = activeSubTab === st.id;
            return (
              <button
                key={st.id}
                onClick={() => setActiveSubTab(st.id)}
                className={`flex items-center gap-1.5 px-3 h-full text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "border-[#3574f0] text-[#dfe1e5] bg-[#1e1f22]"
                    : "border-transparent text-[#8c919b] hover:text-[#dfe1e5] hover:bg-[#33363b]"
                }`}
              >
                {st.icon}
                <span>{st.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#8c919b] pr-1 min-w-0">
          <Database className="w-3 h-3 text-[#3574f0] shrink-0" />
          <span
            className="font-mono text-[#dfe1e5] truncate"
            title={`${metadata?.schema ? `${metadata.schema}.` : ""}${tableName}`}
          >
            {metadata?.schema ? `${metadata.schema}.` : ""}
            {tableName}
          </span>
          {metadata?.tableType && (
            <span className="px-1.5 py-0.5 rounded bg-[#393b40] text-[10px] uppercase tracking-wide text-[#b5bac1] shrink-0">
              {metadata.tableType}
            </span>
          )}
        </div>
      </div>

      {/* Sub-tab content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeSubTab === "properties" && (
          <TablePropertiesTab
            metadata={metadata}
            loading={loading}
            error={error}
            onRefresh={loadMetadata}
            initialSection={tab.initialPropSection}
            highlightedIndexName={tab.highlightedIndexName}
            highlightedTriggerName={tab.highlightedTriggerName}
            navNonce={tab.navNonce}
          />
        )}
        {activeSubTab === "data" && (
          <DataGridTab
            connectionId={tab.connectionId}
            tableName={tableName}
            metadata={metadata}
          />
        )}
        {activeSubTab === "diagram" && (
          <ErDiagramTab
            connectionId={tab.connectionId}
            tableName={tableName}
            metadata={metadata}
          />
        )}
      </div>
    </div>
  );
};
