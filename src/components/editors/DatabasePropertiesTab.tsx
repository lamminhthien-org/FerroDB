import { useEffect, useState } from "react";
import {
  Database,
  Layers,
  Zap,
  Radio,
  Rss,
  Puzzle,
  HardDrive,
  Server,
  Users,
  Box,
  Plus,
  Trash2,
  RefreshCw,
  Check,
  Copy,
  Loader2,
  ExternalLink,
  Pencil,
  Power,
  FileCode2,
  Eye,
} from "lucide-react";
import { api } from "../../api/tauri";
import { useAppStore } from "../../store/useAppStore";
import type {
  DatabasePropSection,
  EditorTab,
  SubscriptionInfo,
} from "../../types";

interface DatabasePropertiesTabProps {
  tab: EditorTab;
}

const SECTIONS: {
  id: DatabasePropSection;
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "schemas",
    label: "Schemas",
    icon: <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
  },
  {
    id: "eventTriggers",
    label: "Event Triggers",
    icon: <Zap className="w-3.5 h-3.5 text-orange-400 shrink-0" />,
  },
  {
    id: "publications",
    label: "Publications",
    icon: <Radio className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
  },
  {
    id: "subscriptions",
    label: "Subscriptions",
    icon: <Rss className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
  },
  {
    id: "extensions",
    label: "Extensions",
    icon: <Puzzle className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
  },
  {
    id: "storage",
    label: "Storage",
    icon: <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
  },
  {
    id: "systemInfo",
    label: "System Info",
    icon: <Server className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
  },
  {
    id: "roles",
    label: "Roles",
    icon: <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
  },
];

export function DatabasePropertiesTab({ tab }: DatabasePropertiesTabProps) {
  const {
    schemas,
    refreshSchema,
    openInstallExtensionsModal,
    openCreateRoleModal,
    openCreateTablespaceModal,
    openCreateEventTriggerModal,
    openCreateSubscriptionModal,
    openRoleTab,
    openSqlTab,
    setStatusMessage,
  } = useAppStore();

  const schema = schemas[tab.connectionId];
  const props = schema?.databaseProperties;

  const [activeSection, setActiveSection] = useState<DatabasePropSection>(
    tab.initialDbSection ?? "extensions"
  );
  const [selectedExtName, setSelectedExtName] = useState<string | null>(null);
  const [selectedRoleName, setSelectedRoleName] = useState<string | null>(null);
  const [selectedTablespaceName, setSelectedTablespaceName] = useState<
    string | null
  >(null);
  const [selectedEventTriggerName, setSelectedEventTriggerName] = useState<
    string | null
  >(
    tab.initialDbSection === "eventTriggers"
      ? (tab.highlightedTriggerName ?? null)
      : null
  );
  const [selectedSubscriptionName, setSelectedSubscriptionName] = useState<
    string | null
  >(
    tab.initialDbSection === "subscriptions"
      ? (tab.highlightedSubscriptionName ?? null)
      : null
  );
  const [copiedEventTriggerDdl, setCopiedEventTriggerDdl] = useState(false);
  const [copiedSubscriptionDdl, setCopiedSubscriptionDdl] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [togglingSub, setTogglingSub] = useState(false);
  const [subContextMenu, setSubContextMenu] = useState<{
    sub: SubscriptionInfo | null;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (tab.initialDbSection) {
      setActiveSection(tab.initialDbSection);
    }
    if (
      tab.initialDbSection === "eventTriggers" &&
      tab.highlightedTriggerName
    ) {
      setSelectedEventTriggerName(tab.highlightedTriggerName);
    }
    if (
      tab.initialDbSection === "subscriptions" &&
      tab.highlightedSubscriptionName
    ) {
      setSelectedSubscriptionName(tab.highlightedSubscriptionName);
    }
  }, [
    tab.initialDbSection,
    tab.highlightedTriggerName,
    tab.highlightedSubscriptionName,
    tab.navNonce,
  ]);

  useEffect(() => {
    if (!subContextMenu) return;
    const close = () => setSubContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [subContextMenu]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshSchema(tab.connectionId);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDropSelectedExt = async () => {
    if (!selectedExtName) return;
    setDropping(true);
    try {
      await api.dropExtension(tab.connectionId, selectedExtName);
      setStatusMessage(`Dropped extension "${selectedExtName}"`);
      setSelectedExtName(null);
      await refreshSchema(tab.connectionId);
    } catch (err) {
      setStatusMessage(
        `Failed to drop "${selectedExtName}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setDropping(false);
    }
  };

  const handleDropSelectedRole = async () => {
    if (!selectedRoleName) return;
    setDropping(true);
    try {
      await api.dropRole(tab.connectionId, selectedRoleName);
      setStatusMessage(`Dropped role "${selectedRoleName}"`);
      setSelectedRoleName(null);
      await refreshSchema(tab.connectionId);
    } catch (err) {
      setStatusMessage(
        `Failed to drop role "${selectedRoleName}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setDropping(false);
    }
  };

  const handleDropSelectedTablespace = async () => {
    if (!selectedTablespaceName) return;
    setDropping(true);
    try {
      await api.dropTablespace(tab.connectionId, selectedTablespaceName);
      setStatusMessage(`Dropped tablespace "${selectedTablespaceName}"`);
      setSelectedTablespaceName(null);
      await refreshSchema(tab.connectionId);
    } catch (err) {
      setStatusMessage(
        `Failed to drop tablespace "${selectedTablespaceName}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setDropping(false);
    }
  };

  const handleDropSelectedEventTrigger = async () => {
    if (!selectedEventTriggerName) return;
    setDropping(true);
    try {
      await api.dropEventTrigger(tab.connectionId, selectedEventTriggerName);
      setStatusMessage(`Dropped event trigger "${selectedEventTriggerName}"`);
      setSelectedEventTriggerName(null);
      await refreshSchema(tab.connectionId);
    } catch (err) {
      setStatusMessage(
        `Failed to drop event trigger "${selectedEventTriggerName}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setDropping(false);
    }
  };

  const installedExtensions = (schema?.extensions ?? []).filter(
    (e) => e.installed
  );
  const schemaGroups = schema?.schemas ?? [];
  const eventTriggers = schema?.eventTriggers ?? [];
  const eventTriggerDetails = schema?.eventTriggerDetails ?? [];
  const eventTriggerRows =
    eventTriggerDetails.length > 0
      ? eventTriggerDetails
      : eventTriggers.map((name) => ({
          name,
          event: null,
          functionName: null,
          owner: null,
          enabled: null,
          tags: [] as string[],
        }));
  const selectedEventTrigger =
    eventTriggerRows.find((et) => et.name === selectedEventTriggerName) ?? null;

  const buildEventTriggerDdl = (et: (typeof eventTriggerRows)[number]) => {
    const lines = [`CREATE EVENT TRIGGER "${et.name.replace(/"/g, '""')}"`];
    if (et.event) lines.push(`  ON ${et.event}`);
    if (et.tags && et.tags.length > 0) {
      const formattedTags = et.tags
        .map((tag) => `'${tag.replace(/'/g, "''")}'`)
        .join(", ");
      lines.push(`  WHEN TAG IN (${formattedTags})`);
    }
    if (et.functionName) {
      lines.push(`  EXECUTE FUNCTION ${et.functionName}();`);
    }
    return lines.join("\n");
  };

  const handleCopyEventTriggerDdl = async () => {
    if (!selectedEventTrigger) return;
    try {
      await navigator.clipboard.writeText(
        buildEventTriggerDdl(selectedEventTrigger)
      );
      setCopiedEventTriggerDdl(true);
      setTimeout(() => setCopiedEventTriggerDdl(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };
  const publications = schema?.publications ?? [];
  const subscriptions = schema?.subscriptions ?? [];
  const subscriptionDetails = schema?.subscriptionDetails ?? [];
  const subscriptionRows: SubscriptionInfo[] =
    subscriptionDetails.length > 0
      ? subscriptionDetails
      : subscriptions.map((name) => ({
          name,
          enabled: true,
          connectionInfo: null,
          slotName: null,
          publications: [],
          owner: null,
          syncCommit: null,
        }));
  const selectedSubscription =
    subscriptionRows.find((s) => s.name === selectedSubscriptionName) ?? null;

  const buildSubscriptionDdl = (sub: SubscriptionInfo) => {
    const pubs =
      sub.publications.length > 0
        ? sub.publications.map((p) => `"${p.replace(/"/g, '""')}"`).join(", ")
        : "";
    const opts = [`enabled = ${sub.enabled ? "true" : "false"}`];
    if (sub.slotName) {
      opts.push(`slot_name = '${sub.slotName.replace(/'/g, "''")}'`);
    }
    const conn = (sub.connectionInfo ?? "").replace(/'/g, "''");
    return `CREATE SUBSCRIPTION "${sub.name.replace(/"/g, '""')}"\n  CONNECTION '${conn}'\n  PUBLICATION ${pubs || "/* none */"}\n  WITH (${opts.join(", ")});`;
  };

  const handleCopySubscriptionDdl = async () => {
    if (!selectedSubscription) return;
    try {
      await navigator.clipboard.writeText(
        buildSubscriptionDdl(selectedSubscription)
      );
      setCopiedSubscriptionDdl(true);
      setTimeout(() => setCopiedSubscriptionDdl(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleEditSubscription = (sub: SubscriptionInfo) => {
    openCreateSubscriptionModal(tab.connectionId, sub);
  };

  const handleToggleSubscriptionEnabled = async (
    sub: SubscriptionInfo,
    enabled: boolean
  ) => {
    setTogglingSub(true);
    try {
      await api.setSubscriptionEnabled(tab.connectionId, sub.name, enabled);
      await refreshSchema(tab.connectionId);
      setStatusMessage(
        `${enabled ? "Enabled" : "Disabled"} subscription "${sub.name}"`
      );
    } catch (err) {
      setStatusMessage(
        `Failed to ${enabled ? "enable" : "disable"} subscription "${sub.name}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setTogglingSub(false);
    }
  };

  const handleDropSubscription = async (subName: string, cascade = false) => {
    const confirmMsg = cascade
      ? `Drop subscription "${subName}" CASCADE?`
      : `Drop subscription "${subName}"?`;
    if (!window.confirm(confirmMsg)) return;
    setDropping(true);
    try {
      await api.dropSubscription(tab.connectionId, subName, cascade);
      if (selectedSubscriptionName === subName) {
        setSelectedSubscriptionName(null);
      }
      await refreshSchema(tab.connectionId);
      setStatusMessage(
        cascade
          ? `Dropped subscription "${subName}" (CASCADE)`
          : `Dropped subscription "${subName}"`
      );
    } catch (err) {
      setStatusMessage(
        `Failed to drop subscription "${subName}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      setDropping(false);
    }
  };

  const handleViewSubscriptionDdl = async (subName: string) => {
    try {
      const ddl = await api.getSubscriptionDdl(tab.connectionId, subName);
      openSqlTab(tab.connectionId, ddl, `${subName}.sql`);
    } catch (err) {
      setStatusMessage(
        `Failed to load subscription DDL: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  };

  const tablespaces = schema?.tablespaces ?? [];
  const settings = schema?.settings ?? [];
  const roles = schema?.roles ?? [];

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1e1e] text-[#d4d4d4] text-xs select-none overflow-hidden">
      {/* Top Sub-tab Bar ("Properties") */}
      <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
        <div className="flex items-center h-full">
          <div className="h-full px-3 flex items-center gap-1.5 bg-[#1e1e1e] border-t-2 border-t-[#007acc] border-r border-r-[#3c3c3c] text-white font-medium">
            <Database className="w-3.5 h-3.5 text-sky-400" />
            <span>Properties</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          title="Refresh database metadata"
          className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#cccccc]"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Top Half: Database Properties Form (2-column grid matching DBeaver) */}
      <div className="px-4 py-3 bg-[#252526]/60 border-b border-[#3c3c3c] shrink-0">
        <div className="grid grid-cols-2 gap-x-8 gap-y-2 max-w-[1100px]">
          {/* Left Column */}
          <div className="space-y-2">
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Name:</label>
              <input
                type="text"
                readOnly
                value={props?.name ?? schema?.databaseName ?? ""}
                className="h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-start gap-2">
              <label className="text-[#cccccc] pt-1">Description:</label>
              <textarea
                readOnly
                rows={2}
                value={props?.description ?? ""}
                className="px-2 py-1 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] resize-none focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">DBA:</label>
              <select
                disabled
                value={props?.dba ?? ""}
                className="h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] disabled:opacity-90"
              >
                <option value={props?.dba ?? ""}>{props?.dba ?? "-"}</option>
              </select>
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Default Tablespace:</label>
              <select
                disabled
                value={props?.defaultTablespace ?? "pg_default"}
                className="h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] disabled:opacity-90"
              >
                <option value={props?.defaultTablespace ?? "pg_default"}>
                  {props?.defaultTablespace ?? "pg_default"}
                </option>
              </select>
            </div>
          </div>

          {/* Right Column */}
          <div className="space-y-2">
            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Default Encoding:</label>
              <div className="h-6 px-2 flex items-center text-sky-400 underline">
                {props?.encoding ?? "UTF8"}
              </div>
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Collate:</label>
              <input
                type="text"
                readOnly
                value={props?.collate ?? ""}
                className="h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Ctype:</label>
              <input
                type="text"
                readOnly
                value={props?.ctype ?? ""}
                className="h-6 px-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <span />
              <div className="flex items-center gap-5 h-6">
                <label className="flex items-center gap-1.5 text-[#cccccc]">
                  <input
                    type="checkbox"
                    readOnly
                    checked={Boolean(props?.isTemplate)}
                    className="accent-[#007acc]"
                  />
                  <span>Template</span>
                </label>
                <label className="flex items-center gap-1.5 text-[#cccccc]">
                  <input
                    type="checkbox"
                    readOnly
                    checked={props?.allowConnect ?? true}
                    className="accent-[#007acc]"
                  />
                  <span>Allow Connect</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-[120px_1fr] items-center gap-2">
              <label className="text-[#cccccc]">Connection Limit:</label>
              <input
                type="text"
                readOnly
                value={
                  props?.connectionLimit !== undefined
                    ? String(props.connectionLimit)
                    : "-1"
                }
                className="h-6 px-2 w-40 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Half: Left Vertical Section Tabs + Right Data Table */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Vertical Section List */}
        <div className="w-40 bg-[#252526] border-r border-[#3c3c3c] py-1 shrink-0 overflow-y-auto">
          {SECTIONS.map((sec) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left border-b border-[#2f2f32] transition-colors ${
                  isActive
                    ? "bg-[#1e1e1e] text-white font-semibold border-l-2 border-l-[#007acc]"
                    : "text-[#cccccc] hover:bg-[#2a2d2e]"
                }`}
              >
                {sec.icon}
                <span className="truncate">{sec.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right Detail Table Area */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[#1e1e1e]">
          {/* Section-specific toolbar for Extensions */}
          {activeSection === "extensions" && (
            <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openInstallExtensionsModal(tab.connectionId)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white text-[11px] font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Install Extension...</span>
              </button>
              <button
                type="button"
                disabled={!selectedExtName || dropping}
                onClick={() => void handleDropSelectedExt()}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {dropping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Drop</span>
              </button>
            </div>
          )}

          {/* Section-specific toolbar for Roles */}
          {activeSection === "roles" && (
            <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openCreateRoleModal(tab.connectionId)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white text-[11px] font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Role</span>
              </button>
              <button
                type="button"
                disabled={!selectedRoleName}
                onClick={() => {
                  if (selectedRoleName) {
                    openRoleTab(tab.connectionId, selectedRoleName);
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Properties</span>
              </button>
              <button
                type="button"
                disabled={!selectedRoleName || dropping}
                onClick={() => void handleDropSelectedRole()}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {dropping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Drop Role</span>
              </button>
            </div>
          )}

          {/* Section-specific toolbar for Storage (Tablespaces) */}
          {activeSection === "storage" && (
            <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openCreateTablespaceModal(tab.connectionId)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white text-[11px] font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Tablespace</span>
              </button>
              <button
                type="button"
                disabled={!selectedTablespaceName || dropping}
                onClick={() => void handleDropSelectedTablespace()}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {dropping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Drop Tablespace</span>
              </button>
            </div>
          )}

          {/* Section-specific toolbar for Event Triggers */}
          {activeSection === "eventTriggers" && (
            <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openCreateEventTriggerModal(tab.connectionId)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white text-[11px] font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Event Trigger</span>
              </button>
              <button
                type="button"
                disabled={!selectedEventTriggerName || dropping}
                onClick={() => void handleDropSelectedEventTrigger()}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {dropping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Drop Event Trigger</span>
              </button>
            </div>
          )}

          {/* Section-specific toolbar for Subscriptions */}
          {activeSection === "subscriptions" && (
            <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openCreateSubscriptionModal(tab.connectionId)}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] text-white text-[11px] font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Subscription</span>
              </button>
              <button
                type="button"
                disabled={!selectedSubscription}
                onClick={() => {
                  if (selectedSubscription) {
                    handleEditSubscription(selectedSubscription);
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Subscription</span>
              </button>
              <button
                type="button"
                disabled={!selectedSubscription || togglingSub}
                onClick={() => {
                  if (selectedSubscription) {
                    void handleToggleSubscriptionEnabled(
                      selectedSubscription,
                      !selectedSubscription.enabled
                    );
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {togglingSub ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Power
                    className={`w-3.5 h-3.5 ${
                      selectedSubscription?.enabled
                        ? "text-amber-400"
                        : "text-emerald-400"
                    }`}
                  />
                )}
                <span>
                  {selectedSubscription?.enabled ? "Disable" : "Enable"}
                </span>
              </button>
              <button
                type="button"
                disabled={!selectedSubscription || dropping}
                onClick={() => {
                  if (selectedSubscription) {
                    void handleDropSubscription(
                      selectedSubscription.name,
                      false
                    );
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
              >
                {dropping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Drop Subscription</span>
              </button>
            </div>
          )}

          <div className="flex-1 overflow-auto">
            {activeSection === "extensions" && (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-48">
                      Name
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                      Version
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24 text-center">
                      Relocatable
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-36">
                      Schema
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-32">
                      Tables
                    </th>
                    <th className="px-3 py-1.5 font-medium">Conditions</th>
                  </tr>
                </thead>
                <tbody>
                  {installedExtensions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-3 py-6 text-center text-[#858585]"
                      >
                        No extensions installed.
                      </td>
                    </tr>
                  ) : (
                    installedExtensions.map((ext) => {
                      const isSelected = selectedExtName === ext.name;
                      return (
                        <tr
                          key={ext.name}
                          onClick={() => setSelectedExtName(ext.name)}
                          className={`cursor-pointer border-b border-[#2a2a2a] ${
                            isSelected
                              ? "bg-[#094771] text-white"
                              : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                          }`}
                        >
                          <td className="px-3 py-1 flex items-center gap-1.5">
                            <Box className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span>{ext.name}</span>
                          </td>
                          <td className="px-3 py-1">
                            {ext.installedVersion ?? ext.defaultVersion ?? "-"}
                          </td>
                          <td className="px-3 py-1 text-center">
                            <span className="inline-flex items-center justify-center w-4 h-4 rounded border border-[#555555] bg-[#1e1e1e]">
                              {ext.relocatable && (
                                <Check className="w-3 h-3 text-sky-400" />
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-1">{ext.schema ?? "-"}</td>
                          <td className="px-3 py-1 text-[#858585]"></td>
                          <td className="px-3 py-1 text-[#858585]"></td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {activeSection === "schemas" && (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                      Name
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                      Tables
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                      Views
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                      Indexes
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                      Functions
                    </th>
                    <th className="px-3 py-1.5 font-medium w-24">Sequences</th>
                  </tr>
                </thead>
                <tbody>
                  {schemaGroups.map((sg) => (
                    <tr
                      key={sg.name}
                      className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]"
                    >
                      <td className="px-3 py-1 font-medium">{sg.name}</td>
                      <td className="px-3 py-1">{sg.tables.length}</td>
                      <td className="px-3 py-1">{sg.views.length}</td>
                      <td className="px-3 py-1">{sg.indexes.length}</td>
                      <td className="px-3 py-1">{sg.functions.length}</td>
                      <td className="px-3 py-1">{sg.sequences.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeSection === "eventTriggers" && (
              <div className="flex flex-col h-full min-h-0">
                <div className="flex-1 min-h-0 overflow-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                      <tr>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Name
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Event
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Function
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Status
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Owner
                        </th>
                        <th className="px-3 py-1.5 font-medium">Tags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eventTriggerRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-8 text-center text-[#858585]"
                          >
                            No event triggers found.
                          </td>
                        </tr>
                      ) : (
                        eventTriggerRows.map((et) => {
                          const selected =
                            selectedEventTriggerName === et.name;
                          return (
                            <tr
                              key={et.name}
                              onClick={() =>
                                setSelectedEventTriggerName(et.name)
                              }
                              className={`border-b border-[#2a2d2e] cursor-pointer transition-colors ${
                                selected
                                  ? "bg-[#094771] text-white"
                                  : "hover:bg-[#2a2d2e]"
                              }`}
                            >
                              <td className="px-3 py-1 font-mono border-r border-[#2a2d2e]">
                                {et.name}
                              </td>
                              <td className="px-3 py-1 border-r border-[#2a2d2e]">
                                {et.event || "—"}
                              </td>
                              <td className="px-3 py-1 font-mono border-r border-[#2a2d2e]">
                                {et.functionName || "—"}
                              </td>
                              <td className="px-3 py-1 border-r border-[#2a2d2e]">
                                {et.enabled || "—"}
                              </td>
                              <td className="px-3 py-1 border-r border-[#2a2d2e]">
                                {et.owner || "—"}
                              </td>
                              <td className="px-3 py-1 font-mono text-[11px]">
                                {et.tags && et.tags.length > 0
                                  ? et.tags.join(", ")
                                  : "—"}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {selectedEventTrigger && (
                  <div className="border-t border-[#3c3c3c] bg-[#252526] p-3 shrink-0 select-text">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Zap className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span className="font-semibold text-[#e0e0e0] truncate">
                          Event Trigger: {selectedEventTrigger.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyEventTriggerDdl}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[#1e1e1e] border border-[#3c3c3c] hover:bg-[#333337] text-[#d4d4d4] cursor-pointer shrink-0"
                      >
                        {copiedEventTriggerDdl ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy DDL</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-2 text-[11px]">
                      <div>
                        <span className="text-[#858585]">Event: </span>
                        <span className="font-mono text-[#d4d4d4]">
                          {selectedEventTrigger.event || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Function: </span>
                        <span className="font-mono text-[#d4d4d4]">
                          {selectedEventTrigger.functionName || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Status: </span>
                        <span className="text-[#d4d4d4]">
                          {selectedEventTrigger.enabled || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Owner: </span>
                        <span className="text-[#d4d4d4]">
                          {selectedEventTrigger.owner || "—"}
                        </span>
                      </div>
                    </div>
                    <pre className="p-2 rounded bg-[#1e1e1e] border border-[#3c3c3c] font-mono text-[11px] text-[#d4d4d4] whitespace-pre-wrap overflow-auto max-h-36">
                      {buildEventTriggerDdl(selectedEventTrigger)}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {activeSection === "publications" && (
              <SimpleNameTable
                items={publications}
                emptyText="No publications found."
              />
            )}

            {activeSection === "subscriptions" && (
              <div
                className="flex flex-col h-full min-h-0"
                onContextMenu={(e) => {
                  e.preventDefault();
                  setSubContextMenu({ sub: null, x: e.clientX, y: e.clientY });
                }}
              >
                <div className="flex-1 min-h-0 overflow-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                      <tr>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Name
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-24">
                          Status
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Publications
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Slot Name
                        </th>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                          Owner
                        </th>
                        <th className="px-3 py-1.5 font-medium">Connection</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subscriptionRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-4 py-8 text-center text-[#858585]"
                          >
                            No subscriptions found.
                          </td>
                        </tr>
                      ) : (
                        subscriptionRows.map((sub) => {
                          const selected =
                            selectedSubscriptionName === sub.name;
                          return (
                            <tr
                              key={sub.name}
                              onClick={() =>
                                setSelectedSubscriptionName(sub.name)
                              }
                              onDoubleClick={() => handleEditSubscription(sub)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSelectedSubscriptionName(sub.name);
                                setSubContextMenu({
                                  sub,
                                  x: e.clientX,
                                  y: e.clientY,
                                });
                              }}
                              className={`border-b border-[#2a2d2e] cursor-pointer transition-colors ${
                                selected
                                  ? "bg-[#094771] text-white"
                                  : "hover:bg-[#2a2d2e]"
                              }`}
                            >
                              <td className="px-3 py-1 font-mono border-r border-[#2a2d2e]">
                                {sub.name}
                              </td>
                              <td className="px-3 py-1 border-r border-[#2a2d2e]">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                    sub.enabled
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-amber-500/20 text-amber-300"
                                  }`}
                                >
                                  {sub.enabled ? "Enabled" : "Disabled"}
                                </span>
                              </td>
                              <td className="px-3 py-1 font-mono text-[11px] border-r border-[#2a2d2e]">
                                {sub.publications.length > 0
                                  ? sub.publications.join(", ")
                                  : "—"}
                              </td>
                              <td className="px-3 py-1 font-mono text-[11px] border-r border-[#2a2d2e]">
                                {sub.slotName || "—"}
                              </td>
                              <td className="px-3 py-1 border-r border-[#2a2d2e]">
                                {sub.owner || "—"}
                              </td>
                              <td
                                className="px-3 py-1 font-mono text-[11px] max-w-[260px] truncate"
                                title={sub.connectionInfo ?? ""}
                              >
                                {sub.connectionInfo || "—"}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {selectedSubscription && (
                  <div className="border-t border-[#3c3c3c] bg-[#252526] p-3 shrink-0 select-text">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Rss className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="font-semibold text-[#e0e0e0] truncate">
                          Subscription: {selectedSubscription.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                            selectedSubscription.enabled
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {selectedSubscription.enabled
                            ? "Enabled"
                            : "Disabled"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleEditSubscription(selectedSubscription)
                          }
                          className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[#1e1e1e] border border-[#3c3c3c] hover:bg-[#333337] text-[#d4d4d4] cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-sky-400" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopySubscriptionDdl()}
                          className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[#1e1e1e] border border-[#3c3c3c] hover:bg-[#333337] text-[#d4d4d4] cursor-pointer"
                        >
                          {copiedSubscriptionDdl ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy DDL</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={dropping}
                          onClick={() =>
                            void handleDropSubscription(
                              selectedSubscription.name,
                              false
                            )
                          }
                          className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[#1e1e1e] border border-[#3c3c3c] hover:bg-rose-600/80 hover:text-white text-rose-300 cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Drop</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-2 text-[11px]">
                      <div>
                        <span className="text-[#858585]">Owner: </span>
                        <span className="text-[#d4d4d4]">
                          {selectedSubscription.owner || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Slot Name: </span>
                        <span className="font-mono text-[#d4d4d4]">
                          {selectedSubscription.slotName || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Sync Commit: </span>
                        <span className="font-mono text-[#d4d4d4]">
                          {selectedSubscription.syncCommit || "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#858585]">Publications: </span>
                        <span className="font-mono text-[#d4d4d4]">
                          {selectedSubscription.publications.length > 0
                            ? selectedSubscription.publications.join(", ")
                            : "—"}
                        </span>
                      </div>
                      <div className="col-span-2 md:col-span-4">
                        <span className="text-[#858585]">Connection: </span>
                        <span className="font-mono text-[#d4d4d4] break-all">
                          {selectedSubscription.connectionInfo || "—"}
                        </span>
                      </div>
                    </div>
                    <pre className="p-2 rounded bg-[#1e1e1e] border border-[#3c3c3c] font-mono text-[11px] text-[#d4d4d4] whitespace-pre-wrap overflow-auto max-h-36">
                      {buildSubscriptionDdl(selectedSubscription)}
                    </pre>
                  </div>
                )}

                {subContextMenu && (
                  <div
                    style={{
                      position: "fixed",
                      left: Math.min(
                        subContextMenu.x,
                        window.innerWidth - 220
                      ),
                      top: Math.min(
                        subContextMenu.y,
                        window.innerHeight - 260
                      ),
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                    className="z-50 w-52 py-1 rounded-md bg-[#252526] border border-[#454545] shadow-2xl text-xs text-[#d4d4d4] select-none"
                  >
                    {subContextMenu.sub ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            setSelectedSubscriptionName(target.name);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <Eye className="w-3.5 h-3.5 text-emerald-400" />
                          <span>View Details</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            handleEditSubscription(target);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <Pencil className="w-3.5 h-3.5 text-sky-400" />
                          <span>Edit Subscription</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            void handleViewSubscriptionDdl(target.name);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span>View DDL</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            void handleToggleSubscriptionEnabled(
                              target,
                              !target.enabled
                            );
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <Power
                            className={`w-3.5 h-3.5 ${
                              subContextMenu.sub.enabled
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}
                          />
                          <span>
                            {subContextMenu.sub.enabled
                              ? "Disable Subscription"
                              : "Enable Subscription"}
                          </span>
                        </button>
                        <div className="my-1 border-t border-[#3c3c3c]" />
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            void handleDropSubscription(target.name, false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                          <span>Drop Subscription</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = subContextMenu.sub!;
                            setSubContextMenu(null);
                            void handleDropSubscription(target.name, true);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                          <span>Drop Subscription (CASCADE)</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSubContextMenu(null);
                            openCreateSubscriptionModal(tab.connectionId);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <Plus className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Create New Subscription</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSubContextMenu(null);
                            void handleRefresh();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#094771] hover:text-white text-left"
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-[#cccccc]" />
                          <span>Refresh</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeSection === "storage" && (
              <SimpleNameTable
                header="Tablespace"
                items={tablespaces}
                emptyText="No tablespaces found."
                selectedItem={selectedTablespaceName}
                onSelect={setSelectedTablespaceName}
              />
            )}

            {activeSection === "systemInfo" && (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                      Name
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                      Value
                    </th>
                    <th className="px-3 py-1.5 font-medium">Category</th>
                  </tr>
                </thead>
                <tbody>
                  {settings.map((st) => (
                    <tr
                      key={st.name}
                      className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]"
                    >
                      <td className="px-3 py-1 font-mono">{st.name}</td>
                      <td className="px-3 py-1">{st.value}</td>
                      <td className="px-3 py-1 text-[#969696]">
                        {st.category ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeSection === "roles" && (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                  <tr>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                      Role Name
                    </th>
                    <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-28 text-center">
                      Superuser
                    </th>
                    <th className="px-3 py-1.5 font-medium w-28 text-center">
                      Can Login
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((r) => {
                    const isSelected = selectedRoleName === r.name;
                    return (
                      <tr
                        key={r.name}
                        onClick={() => setSelectedRoleName(r.name)}
                        onDoubleClick={() =>
                          openRoleTab(tab.connectionId, r.name)
                        }
                        className={`cursor-pointer border-b border-[#2a2a2a] ${
                          isSelected
                            ? "bg-[#094771] text-white"
                            : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                        }`}
                      >
                        <td className="px-3 py-1">{r.name}</td>
                        <td className="px-3 py-1 text-center">
                          {r.isSuperuser ? "Yes" : "No"}
                        </td>
                        <td className="px-3 py-1 text-center">
                          {r.canLogin ? "Yes" : "No"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SimpleNameTable({
  header = "Name",
  items,
  emptyText,
  selectedItem,
  onSelect,
}: {
  header?: string;
  items: string[];
  emptyText: string;
  selectedItem?: string | null;
  onSelect?: (item: string) => void;
}) {
  return (
    <table className="w-full border-collapse text-left">
      <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
        <tr>
          <th className="px-3 py-1.5 font-medium">{header}</th>
        </tr>
      </thead>
      <tbody>
        {items.length === 0 ? (
          <tr>
            <td className="px-3 py-6 text-center text-[#858585]">
              {emptyText}
            </td>
          </tr>
        ) : (
          items.map((item) => {
            const isSelected = Boolean(onSelect && selectedItem === item);
            return (
              <tr
                key={item}
                onClick={onSelect ? () => onSelect(item) : undefined}
                className={`border-b border-[#2a2a2a] ${
                  onSelect ? "cursor-pointer" : ""
                } ${
                  isSelected
                    ? "bg-[#094771] text-white"
                    : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                }`}
              >
                <td className="px-3 py-1">{item}</td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}
