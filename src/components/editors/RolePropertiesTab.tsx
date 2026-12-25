import { useCallback, useEffect, useMemo, useState } from "react";
import {
  User,
  Users,
  Shield,
  Sliders,
  Lock,
  FileCode2,
  Save,
  RotateCcw,
  RefreshCw,
  Trash2,
  Plus,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  ChevronRight,
  ChevronDown,
  Search,
  Layers,
  Table2,
  Eye,
  FunctionSquare,
  Hash,
  FolderOpen,
  Database,
} from "lucide-react";
import { api } from "../../api/tauri";
import { RolePermissionConfirmModal } from "../modals/RolePermissionConfirmModal";
import {
  useAppStore,
  getBaseConnectionId,
  makeDbConnectionId,
} from "../../store/useAppStore";
import type {
  EditorTab,
  RoleDetailInfo,
  RolePermissionEntry,
  RolePermissionUpdateRequest,
} from "../../types";

interface RolePropertiesTabProps {
  tab: EditorTab;
}

type RoleSubSection = "members" | "roles" | "settings" | "permissions" | "source";

type PermissionObjectType = RolePermissionUpdateRequest["objectType"];

interface SelectedPermObject {
  schema: string;
  objectName: string;
  objectType: PermissionObjectType;
}

interface RoleFormState {
  description: string;
  isSuperuser: boolean;
  inherit: boolean;
  createRole: boolean;
  createDb: boolean;
  canLogin: boolean;
  replication: boolean;
  bypassRls: boolean;
  connLimit: number;
  validUntil: string;
}

const SUB_TABS: {
  id: RoleSubSection;
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "members",
    label: "Members",
    icon: <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
  },
  {
    id: "roles",
    label: "Roles",
    icon: <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
  },
  {
    id: "settings",
    label: "Settings",
    icon: <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
  },
  {
    id: "permissions",
    label: "Permissions",
    icon: <Lock className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
  },
  {
    id: "source",
    label: "Source",
    icon: <FileCode2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
  },
];

function detailToForm(detail: RoleDetailInfo): RoleFormState {
  return {
    description: detail.description ?? "",
    isSuperuser: detail.isSuperuser,
    inherit: detail.inherit,
    createRole: detail.createRole,
    createDb: detail.createDb,
    canLogin: detail.canLogin,
    replication: detail.replication,
    bypassRls: detail.bypassRls,
    connLimit: detail.connLimit,
    validUntil: detail.validUntil ?? "",
  };
}

export function RolePropertiesTab({ tab }: RolePropertiesTabProps) {
  const { schemas, refreshSchema, switchDatabase, closeTab, setStatusMessage } =
    useAppStore();
  const roleName = tab.roleName ?? tab.title;
  const baseConnectionId = getBaseConnectionId(tab.connectionId);
  const schemaMeta = schemas[tab.connectionId];
  const baseSchemaMeta = schemas[baseConnectionId] ?? schemaMeta;
  const allRoles = schemaMeta?.roles ?? baseSchemaMeta?.roles ?? [];
  const availableDatabases =
    schemaMeta?.databases ?? baseSchemaMeta?.databases ?? [];

  const [permConnectionId, setPermConnectionId] = useState<string>(
    tab.connectionId
  );
  const [switchingPermDb, setSwitchingPermDb] = useState(false);

  const permSchemaMeta = schemas[permConnectionId] ?? schemaMeta;
  const schemaGroups = permSchemaMeta?.schemas ?? [];
  const currentPermDb = permSchemaMeta?.databaseName ?? "";

  const [detail, setDetail] = useState<RoleDetailInfo | null>(null);
  const [form, setForm] = useState<RoleFormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<RoleSubSection>("members");

  // Members & Roles add selection
  const [memberToAdd, setMemberToAdd] = useState("");
  const [parentRoleToAdd, setParentRoleToAdd] = useState("");
  const [membershipBusy, setMembershipBusy] = useState(false);

  // Source copy state
  const [copied, setCopied] = useState(false);

  // Permissions state
  const [permFilter, setPermFilter] = useState("");
  const [expandedSchemas, setExpandedSchemas] = useState<Record<string, boolean>>({});
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [selectedObj, setSelectedObj] = useState<SelectedPermObject | null>(null);
  const [permissions, setPermissions] = useState<RolePermissionEntry[]>([]);
  const [initialPermissions, setInitialPermissions] = useState<RolePermissionEntry[]>([]);
  const [permLoading, setPermLoading] = useState(false);
  const [permSaving, setPermSaving] = useState(false);
  const [permError, setPermError] = useState<string | null>(null);
  const [pendingPermRequest, setPendingPermRequest] =
    useState<RolePermissionUpdateRequest | null>(null);
  const [permModalError, setPermModalError] = useState<string | null>(null);

  const loadRole = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const info = await api.getRoleDetails(tab.connectionId, roleName);
      setDetail(info);
      setForm(detailToForm(info));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [tab.connectionId, roleName]);

  useEffect(() => {
    void loadRole();
  }, [loadRole]);

  // Expand first schema by default when schemas load
  useEffect(() => {
    if (schemaGroups.length > 0 && Object.keys(expandedSchemas).length === 0) {
      const first = schemaGroups.find((s) => s.name === "public") ?? schemaGroups[0];
      setExpandedSchemas({ [first.name]: true });
      setExpandedCategories({ [`${first.name}:tables`]: true });
    }
  }, [schemaGroups, expandedSchemas]);

  const isDirty = useMemo(() => {
    if (!detail || !form) return false;
    const orig = detailToForm(detail);
    return (
      form.description !== orig.description ||
      form.isSuperuser !== orig.isSuperuser ||
      form.inherit !== orig.inherit ||
      form.createRole !== orig.createRole ||
      form.createDb !== orig.createDb ||
      form.canLogin !== orig.canLogin ||
      form.replication !== orig.replication ||
      form.bypassRls !== orig.bypassRls ||
      form.connLimit !== orig.connLimit ||
      form.validUntil !== orig.validUntil
    );
  }, [detail, form]);

  const handleSave = async () => {
    if (!detail || !form || !isDirty) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateRole(tab.connectionId, {
        name: detail.name,
        description: form.description.trim() || null,
        isSuperuser: form.isSuperuser,
        inherit: form.inherit,
        createRole: form.createRole,
        createDb: form.createDb,
        canLogin: form.canLogin,
        replication: form.replication,
        bypassRls: form.bypassRls,
        connLimit: Number.isFinite(form.connLimit) ? form.connLimit : -1,
        validUntil: form.validUntil.trim() || null,
      });
      setStatusMessage(`Updated role "${detail.name}"`);
      await Promise.all([loadRole(), refreshSchema(tab.connectionId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRevert = () => {
    if (!detail) return;
    setForm(detailToForm(detail));
    setError(null);
  };

  const handleDropRole = async () => {
    if (!detail) return;
    const confirmed = window.confirm(
      `Are you sure you want to drop role "${detail.name}"? This action cannot be undone.`
    );
    if (!confirmed) return;
    setDropping(true);
    setError(null);
    try {
      await api.dropRole(tab.connectionId, detail.name);
      setStatusMessage(`Dropped role "${detail.name}"`);
      await refreshSchema(tab.connectionId);
      closeTab(tab.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDropping(false);
    }
  };

  // Membership handlers
  const availableMembersToAdd = useMemo(() => {
    if (!detail) return [];
    const currentSet = new Set(detail.members);
    return allRoles
      .map((r) => r.name)
      .filter((n) => n !== detail.name && !currentSet.has(n));
  }, [allRoles, detail]);

  const availableParentRolesToAdd = useMemo(() => {
    if (!detail) return [];
    const currentSet = new Set(detail.roles);
    return allRoles
      .map((r) => r.name)
      .filter((n) => n !== detail.name && !currentSet.has(n));
  }, [allRoles, detail]);

  const handleGrantMember = async () => {
    if (!detail || !memberToAdd) return;
    setMembershipBusy(true);
    setError(null);
    try {
      await api.setRoleMembership(tab.connectionId, detail.name, memberToAdd, true);
      setStatusMessage(`Granted "${detail.name}" to "${memberToAdd}"`);
      setMemberToAdd("");
      await loadRole();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMembershipBusy(false);
    }
  };

  const handleRevokeMember = async (member: string) => {
    if (!detail) return;
    setMembershipBusy(true);
    setError(null);
    try {
      await api.setRoleMembership(tab.connectionId, detail.name, member, false);
      setStatusMessage(`Revoked "${detail.name}" from "${member}"`);
      await loadRole();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMembershipBusy(false);
    }
  };

  const handleGrantParentRole = async () => {
    if (!detail || !parentRoleToAdd) return;
    setMembershipBusy(true);
    setError(null);
    try {
      await api.setRoleMembership(
        tab.connectionId,
        parentRoleToAdd,
        detail.name,
        true
      );
      setStatusMessage(`Granted "${parentRoleToAdd}" to "${detail.name}"`);
      setParentRoleToAdd("");
      await loadRole();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMembershipBusy(false);
    }
  };

  const handleRevokeParentRole = async (parentRole: string) => {
    if (!detail) return;
    setMembershipBusy(true);
    setError(null);
    try {
      await api.setRoleMembership(
        tab.connectionId,
        parentRole,
        detail.name,
        false
      );
      setStatusMessage(`Revoked "${parentRole}" from "${detail.name}"`);
      await loadRole();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setMembershipBusy(false);
    }
  };

  // Permissions handlers
  const handleSelectPermDatabase = async (dbName: string) => {
    if (!dbName || dbName === currentPermDb) return;
    setSelectedObj(null);
    setPermissions([]);
    setInitialPermissions([]);
    setPermError(null);
    setExpandedSchemas({});
    setExpandedCategories({});

    const dbConnId = makeDbConnectionId(baseConnectionId, dbName);
    if (schemas[dbConnId]) {
      setPermConnectionId(dbConnId);
      return;
    }
    if (schemas[baseConnectionId]?.databaseName === dbName) {
      setPermConnectionId(baseConnectionId);
      return;
    }

    setSwitchingPermDb(true);
    try {
      const ok = await switchDatabase(baseConnectionId, dbName);
      if (ok) {
        setPermConnectionId(dbConnId);
      }
    } finally {
      setSwitchingPermDb(false);
    }
  };

  const handleSelectPermObject = async (obj: SelectedPermObject) => {
    setSelectedObj(obj);
    setPermLoading(true);
    setPermError(null);
    try {
      const entries = await api.getRolePermissions(
        permConnectionId,
        roleName,
        obj.schema,
        obj.objectName,
        obj.objectType
      );
      setPermissions(entries);
      setInitialPermissions(entries.map((e) => ({ ...e })));
    } catch (err) {
      setPermError(err instanceof Error ? err.message : String(err));
      setPermissions([]);
      setInitialPermissions([]);
    } finally {
      setPermLoading(false);
    }
  };

  const togglePrivilege = (privilege: string, granted: boolean) => {
    setPermissions((prev) =>
      prev.map((p) =>
        p.privilege === privilege
          ? { ...p, granted, withGrant: granted ? p.withGrant : false }
          : p
      )
    );
  };

  const toggleWithGrant = (privilege: string, withGrant: boolean) => {
    setPermissions((prev) =>
      prev.map((p) =>
        p.privilege === privilege
          ? { ...p, withGrant, granted: withGrant ? true : p.granted }
          : p
      )
    );
  };

  const handleGrantAll = () => {
    setPermissions((prev) => prev.map((p) => ({ ...p, granted: true })));
  };

  const handleRevokeAll = () => {
    setPermissions((prev) =>
      prev.map((p) => ({ ...p, granted: false, withGrant: false }))
    );
  };

  const handleApplyPermissions = () => {
    if (!selectedObj) return;
    setPermError(null);
    setPermModalError(null);

    const origMap = new Map(initialPermissions.map((p) => [p.privilege, p]));
    const grants: { privilege: string; withGrant: boolean }[] = [];
    const revokes: string[] = [];

    for (const p of permissions) {
      const orig = origMap.get(p.privilege);
      if (p.granted) {
        if (!orig || !orig.granted || orig.withGrant !== p.withGrant) {
          grants.push({ privilege: p.privilege, withGrant: p.withGrant });
        }
      } else if (orig && orig.granted) {
        revokes.push(p.privilege);
      }
    }

    if (grants.length === 0 && revokes.length === 0) {
      setStatusMessage("No permission changes to apply");
      return;
    }

    setPendingPermRequest({
      roleName,
      schema: selectedObj.schema,
      objectName: selectedObj.objectName,
      objectType: selectedObj.objectType,
      grants,
      revokes,
    });
  };

  const handleConfirmApplyPermissions = async () => {
    if (!pendingPermRequest || !selectedObj) return;
    setPermSaving(true);
    setPermModalError(null);
    setPermError(null);
    try {
      await api.updateRolePermissions(permConnectionId, pendingPermRequest);
      setStatusMessage(
        `Updated permissions for "${roleName}" on ${selectedObj.schema}.${selectedObj.objectName}`
      );
      setPendingPermRequest(null);
      await handleSelectPermObject(selectedObj);
    } catch (err) {
      setPermModalError(err instanceof Error ? err.message : String(err));
    } finally {
      setPermSaving(false);
    }
  };

  const handleCopyDdl = async () => {
    if (!detail?.ddl) return;
    try {
      await navigator.clipboard.writeText(detail.ddl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const filterLower = permFilter.trim().toLowerCase();

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1e1e] text-[#d4d4d4] text-xs select-none overflow-hidden">
      {/* Top Sub-tab Bar */}
      <div className="h-8 px-2 bg-[#252526] border-b border-[#3c3c3c] flex items-center justify-between shrink-0">
        <div className="flex items-center h-full">
          <div className="h-full px-3 flex items-center gap-1.5 bg-[#1e1e1e] border-t-2 border-t-[#007acc] border-r border-r-[#3c3c3c] text-white font-medium">
            <User className="w-3.5 h-3.5 text-emerald-400" />
            <span>Properties</span>
            {isDirty && <span className="text-amber-400 ml-0.5">*</span>}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => void handleSave()}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-medium"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>Save</span>
          </button>

          {isDirty && (
            <button
              type="button"
              onClick={handleRevert}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] text-[#cccccc] text-[11px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revert</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadRole()}
            disabled={loading}
            title="Refresh role details"
            className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#3e3e42] text-[#cccccc] text-[11px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={dropping || !detail}
            onClick={() => void handleDropRole()}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
          >
            {dropping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            <span>Drop Role</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/40 text-rose-300 flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="break-all">{error}</span>
        </div>
      )}

      {loading && !detail ? (
        <div className="flex-1 flex items-center justify-center gap-2 text-[#858585]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading role "{roleName}"...</span>
        </div>
      ) : (
        <>
          {/* Top Properties Form */}
          <div className="px-4 py-3 bg-[#252526]/60 border-b border-[#3c3c3c] shrink-0">
            <div className="space-y-2.5 max-w-[1100px]">
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-[#cccccc]">Name:</label>
                <input
                  type="text"
                  readOnly
                  value={detail?.name ?? roleName}
                  className="h-6 px-2 max-w-[360px] bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-[100px_1fr] items-start gap-2">
                <label className="text-[#cccccc] pt-1">Description:</label>
                <textarea
                  rows={2}
                  value={form?.description ?? ""}
                  onChange={(e) =>
                    setForm((prev) =>
                      prev ? { ...prev, description: e.target.value } : prev
                    )
                  }
                  placeholder="Optional role comment..."
                  className="px-2 py-1 max-w-[540px] bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] placeholder-[#6e6e6e] resize-none focus:outline-none focus:border-[#007acc]"
                />
              </div>

              {/* 7 Checkboxes in a row */}
              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <span className="text-[#cccccc]">Attributes:</span>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  {(
                    [
                      ["isSuperuser", "Super User"],
                      ["inherit", "Inherit"],
                      ["createRole", "Create Role"],
                      ["createDb", "Create Database"],
                      ["canLogin", "Can Login"],
                      ["replication", "Replication"],
                      ["bypassRls", "Bypass Rls"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-1.5 text-[#cccccc] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(form?.[key])}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev ? { ...prev, [key]: e.target.checked } : prev
                          )
                        }
                        className="accent-[#007acc]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-[100px_1fr] items-center gap-2">
                <label className="text-[#cccccc]">Object ID:</label>
                <input
                  type="text"
                  readOnly
                  value={detail ? String(detail.oid) : ""}
                  className="h-6 px-2 w-40 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#969696] font-mono focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Bottom Split Layout */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Left Vertical Sub-tab Rail */}
            <div className="w-36 bg-[#252526] border-r border-[#3c3c3c] py-1 shrink-0 overflow-y-auto">
              {SUB_TABS.map((sec) => {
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

            {/* Right Detail Panel */}
            <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[#1e1e1e]">
              {/* MEMBERS TAB */}
              {activeSection === "members" && (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="h-9 px-3 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
                    <select
                      value={memberToAdd}
                      onChange={(e) => setMemberToAdd(e.target.value)}
                      className="h-6 px-2 min-w-[200px] bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                    >
                      <option value="">Select role to add as member...</option>
                      {availableMembersToAdd.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!memberToAdd || membershipBusy}
                      onClick={() => void handleGrantMember()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Member</span>
                    </button>
                  </div>
                  <div className="flex-1 overflow-auto">
                    <table className="w-full border-collapse text-left">
                      <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                        <tr>
                          <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                            Member Role
                          </th>
                          <th className="px-3 py-1.5 font-medium w-28 text-right">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail?.members ?? []).length === 0 ? (
                          <tr>
                            <td
                              colSpan={2}
                              className="px-3 py-6 text-center text-[#858585]"
                            >
                              No roles are members of "{roleName}".
                            </td>
                          </tr>
                        ) : (
                          (detail?.members ?? []).map((member) => (
                            <tr
                              key={member}
                              className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]"
                            >
                              <td className="px-3 py-1.5 flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                <span>{member}</span>
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <button
                                  type="button"
                                  disabled={membershipBusy}
                                  onClick={() => void handleRevokeMember(member)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white text-[#cccccc] text-[11px]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Revoke</span>
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ROLES TAB */}
              {activeSection === "roles" && (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="h-9 px-3 bg-[#252526] border-b border-[#3c3c3c] flex items-center gap-2 shrink-0">
                    <select
                      value={parentRoleToAdd}
                      onChange={(e) => setParentRoleToAdd(e.target.value)}
                      className="h-6 px-2 min-w-[200px] bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                    >
                      <option value="">Select role to grant to "{roleName}"...</option>
                      {availableParentRolesToAdd.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!parentRoleToAdd || membershipBusy}
                      onClick={() => void handleGrantParentRole()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Grant Role</span>
                    </button>
                  </div>
                  <div className="flex-1 overflow-auto">
                    <table className="w-full border-collapse text-left">
                      <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                        <tr>
                          <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                            Granted Role
                          </th>
                          <th className="px-3 py-1.5 font-medium w-28 text-right">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail?.roles ?? []).length === 0 ? (
                          <tr>
                            <td
                              colSpan={2}
                              className="px-3 py-6 text-center text-[#858585]"
                            >
                              "{roleName}" is not a member of any other roles.
                            </td>
                          </tr>
                        ) : (
                          (detail?.roles ?? []).map((r) => (
                            <tr
                              key={r}
                              className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]"
                            >
                              <td className="px-3 py-1.5 flex items-center gap-1.5">
                                <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span>{r}</span>
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <button
                                  type="button"
                                  disabled={membershipBusy}
                                  onClick={() => void handleRevokeParentRole(r)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#333337] hover:bg-rose-600/80 hover:text-white text-[#cccccc] text-[11px]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Revoke</span>
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SETTINGS TAB */}
              {activeSection === "settings" && (
                <div className="flex-1 overflow-auto">
                  <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                      <tr>
                        <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-56">
                          Name
                        </th>
                        <th className="px-3 py-1.5 font-medium">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]">
                        <td className="px-3 py-2 border-r border-[#2a2a2a] text-[#cccccc]">
                          Conn Limit
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            value={form?.connLimit ?? -1}
                            onChange={(e) =>
                              setForm((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      connLimit: Number(e.target.value),
                                    }
                                  : prev
                              )
                            }
                            className="h-6 px-2 w-40 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] focus:outline-none focus:border-[#007acc]"
                          />
                        </td>
                      </tr>
                      <tr className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]">
                        <td className="px-3 py-2 border-r border-[#2a2a2a] text-[#cccccc]">
                          Valid Until
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={form?.validUntil ?? ""}
                            onChange={(e) =>
                              setForm((prev) =>
                                prev
                                  ? { ...prev, validUntil: e.target.value }
                                  : prev
                              )
                            }
                            placeholder="e.g. 2030-01-01 00:00:00+00 (empty = never expires)"
                            className="h-6 px-2 w-80 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-[#e0e0e0] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc]"
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* PERMISSIONS TAB */}
              {activeSection === "permissions" && (
                <div className="flex-1 min-h-0 flex overflow-hidden">
                  {/* Left Object Tree Pane */}
                  <div className="w-72 border-r border-[#3c3c3c] flex flex-col bg-[#252526]/40 shrink-0 overflow-hidden">
                    <div className="p-2 border-b border-[#3c3c3c] space-y-1.5 shrink-0">
                      {availableDatabases.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <select
                            value={currentPermDb}
                            disabled={switchingPermDb}
                            onChange={(e) =>
                              void handleSelectPermDatabase(e.target.value)
                            }
                            title="Select database to inspect object permissions"
                            className="flex-1 min-w-0 h-6 px-1.5 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] focus:outline-none focus:border-[#007acc]"
                          >
                            {availableDatabases.map((db) => (
                              <option key={db} value={db}>
                                {db}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={switchingPermDb}
                            onClick={() => void refreshSchema(permConnectionId)}
                            title="Refresh objects in selected database"
                            className="p-1 rounded hover:bg-[#3e3e42] text-[#cccccc] disabled:opacity-40"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                switchingPermDb ? "animate-spin" : ""
                              }`}
                            />
                          </button>
                        </div>
                      )}
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-[#858585] absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={permFilter}
                          onChange={(e) => setPermFilter(e.target.value)}
                          placeholder="Filter objects by name"
                          className="w-full h-6 pl-7 pr-2 bg-[#1e1e1e] border border-[#3c3c3c] rounded text-xs text-[#d4d4d4] placeholder-[#7a7a7a] focus:outline-none focus:border-[#007acc]"
                        />
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto py-1">
                      {switchingPermDb ? (
                        <div className="px-3 py-4 flex items-center justify-center gap-2 text-[#858585]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Loading database objects...</span>
                        </div>
                      ) : schemaGroups.length === 0 ? (
                        <div className="px-3 py-4 text-[#858585] text-center">
                          No schemas available.
                        </div>
                      ) : (
                        schemaGroups.map((sg) => {
                          const categories: {
                            key: string;
                            label: string;
                            objectType: PermissionObjectType;
                            items: string[];
                            icon: React.ReactNode;
                          }[] = [
                            {
                              key: "tables",
                              label: "Tables",
                              objectType: "table",
                              items: sg.tables,
                              icon: <Table2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />,
                            },
                            {
                              key: "foreignTables",
                              label: "Foreign Tables",
                              objectType: "foreignTable",
                              items: sg.foreignTables,
                              icon: <Table2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
                            },
                            {
                              key: "views",
                              label: "Views",
                              objectType: "view",
                              items: sg.views,
                              icon: <Eye className="w-3.5 h-3.5 text-indigo-400 shrink-0" />,
                            },
                            {
                              key: "materializedViews",
                              label: "Materialized Views",
                              objectType: "materializedView",
                              items: sg.materializedViews,
                              icon: <Eye className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
                            },
                            {
                              key: "functions",
                              label: "Functions",
                              objectType: "function",
                              items: sg.functions,
                              icon: <FunctionSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
                            },
                            {
                              key: "sequences",
                              label: "Sequences",
                              objectType: "sequence",
                              items: sg.sequences.map((s) => s.name),
                              icon: <Hash className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
                            },
                          ];

                          const filteredCategories = categories.map((cat) => ({
                            ...cat,
                            items: filterLower
                              ? cat.items.filter((n) =>
                                  n.toLowerCase().includes(filterLower)
                                )
                              : cat.items,
                          }));

                          const hasMatches =
                            !filterLower ||
                            sg.name.toLowerCase().includes(filterLower) ||
                            filteredCategories.some((c) => c.items.length > 0);
                          if (!hasMatches) return null;

                          const schemaOpen =
                            Boolean(filterLower) || Boolean(expandedSchemas[sg.name]);

                          return (
                            <div key={sg.name}>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSchemas((prev) => ({
                                    ...prev,
                                    [sg.name]: !prev[sg.name],
                                  }))
                                }
                                className="w-full flex items-center gap-1.5 px-2 py-1 hover:bg-[#2a2d2e] text-left text-[#d4d4d4]"
                              >
                                {schemaOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-[#858585] shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-[#858585] shrink-0" />
                                )}
                                <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                <span className="truncate font-medium">{sg.name}</span>
                              </button>

                              {schemaOpen && (
                                <div className="pl-4">
                                  {filteredCategories.map((cat) => {
                                    if (filterLower && cat.items.length === 0) {
                                      return null;
                                    }
                                    const catId = `${sg.name}:${cat.key}`;
                                    const catOpen =
                                      Boolean(filterLower) ||
                                      Boolean(expandedCategories[catId]);
                                    return (
                                      <div key={catId}>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedCategories((prev) => ({
                                              ...prev,
                                              [catId]: !prev[catId],
                                            }))
                                          }
                                          className="w-full flex items-center gap-1.5 px-2 py-1 hover:bg-[#2a2d2e] text-left text-[#cccccc]"
                                        >
                                          {catOpen ? (
                                            <ChevronDown className="w-3 h-3 text-[#858585] shrink-0" />
                                          ) : (
                                            <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
                                          )}
                                          <FolderOpen className="w-3.5 h-3.5 text-[#c5a86a] shrink-0" />
                                          <span className="truncate">{cat.label}</span>
                                          <span className="ml-auto text-[10px] text-[#858585]">
                                            {cat.items.length}
                                          </span>
                                        </button>

                                        {catOpen && (
                                          <div className="pl-5">
                                            {cat.items.length === 0 ? (
                                              <div className="px-2 py-1 text-[11px] text-[#7a7a7a] italic">
                                                No {cat.label.toLowerCase()}
                                              </div>
                                            ) : (
                                              cat.items.map((itemName) => {
                                                const isSelected =
                                                  selectedObj?.schema === sg.name &&
                                                  selectedObj?.objectName === itemName &&
                                                  selectedObj?.objectType === cat.objectType;
                                                return (
                                                  <button
                                                    key={itemName}
                                                    type="button"
                                                    onClick={() =>
                                                      void handleSelectPermObject({
                                                        schema: sg.name,
                                                        objectName: itemName,
                                                        objectType: cat.objectType,
                                                      })
                                                    }
                                                    className={`w-full flex items-center gap-1.5 px-2 py-1 text-left rounded-sm ${
                                                      isSelected
                                                        ? "bg-[#094771] text-white"
                                                        : "hover:bg-[#2a2d2e] text-[#d4d4d4]"
                                                    }`}
                                                  >
                                                    {cat.icon}
                                                    <span className="truncate">{itemName}</span>
                                                  </button>
                                                );
                                              })
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Right Permissions Table Pane */}
                  <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
                    {permError && (
                      <div className="px-3 py-2 bg-rose-500/15 border-b border-rose-500/40 text-rose-300 flex items-center gap-2 shrink-0">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span className="break-all">{permError}</span>
                      </div>
                    )}

                    <div className="flex-1 overflow-auto">
                      {!selectedObj ? (
                        <div className="h-full flex items-center justify-center text-[#858585]">
                          Select an object from the tree to view and edit permissions.
                        </div>
                      ) : permLoading ? (
                        <div className="h-full flex items-center justify-center gap-2 text-[#858585]">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Loading permissions...</span>
                        </div>
                      ) : (
                        <table className="w-full border-collapse text-left">
                          <thead className="sticky top-0 bg-[#2d2d30] text-[#cccccc] border-b border-[#3c3c3c]">
                            <tr>
                              <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c]">
                                Permission
                              </th>
                              <th className="px-3 py-1.5 font-medium border-r border-[#3c3c3c] w-28 text-center">
                                With GRANT
                              </th>
                              <th className="px-3 py-1.5 font-medium w-32 text-center">
                                With Hierarchy
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {permissions.map((perm) => (
                              <tr
                                key={perm.privilege}
                                className="border-b border-[#2a2a2a] hover:bg-[#2a2d2e]"
                              >
                                <td className="px-3 py-1.5 border-r border-[#2a2a2a]">
                                  <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={perm.granted}
                                      onChange={(e) =>
                                        togglePrivilege(perm.privilege, e.target.checked)
                                      }
                                      className="accent-[#007acc]"
                                    />
                                    <span className="font-mono">{perm.privilege}</span>
                                  </label>
                                </td>
                                <td className="px-3 py-1.5 border-r border-[#2a2a2a] text-center">
                                  <input
                                    type="checkbox"
                                    checked={perm.withGrant}
                                    onChange={(e) =>
                                      toggleWithGrant(perm.privilege, e.target.checked)
                                    }
                                    className="accent-[#007acc]"
                                  />
                                </td>
                                <td className="px-3 py-1.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={perm.withHierarchy}
                                    readOnly
                                    disabled
                                    className="accent-[#007acc] opacity-60"
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* Bottom Action Bar & Selected Object Path */}
                    <div className="px-3 py-2 bg-[#252526] border-t border-[#3c3c3c] space-y-1.5 shrink-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!selectedObj || permLoading}
                          onClick={handleGrantAll}
                          className="px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
                        >
                          Grant All
                        </button>
                        <button
                          type="button"
                          disabled={!selectedObj || permLoading}
                          onClick={handleRevokeAll}
                          className="px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] disabled:opacity-40 disabled:cursor-not-allowed text-[#d4d4d4] text-[11px]"
                        >
                          Revoke All
                        </button>
                        <button
                          type="button"
                          disabled={!selectedObj || permLoading || permSaving}
                          onClick={handleApplyPermissions}
                          className="ml-auto flex items-center gap-1 px-3 py-1 rounded bg-[#007acc] hover:bg-[#1f8ad2] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-medium"
                        >
                          {permSaving && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>Apply Permissions</span>
                        </button>
                      </div>
                      <div className="text-[11px] text-[#969696] font-mono truncate">
                        {selectedObj
                          ? `${selectedObj.schema}.${selectedObj.objectName}`
                          : "No object selected"}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SOURCE TAB */}
              {activeSection === "source" && (
                <div className="flex-1 flex flex-col overflow-hidden p-3 gap-2">
                  <div className="flex items-center justify-between shrink-0">
                    <span className="text-[#969696] text-[11px]">
                      Generated Role DDL
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyDdl()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#333337] hover:bg-[#3e3e42] text-[#d4d4d4] text-[11px]"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="flex-1 overflow-auto p-3 bg-[#181818] border border-[#3c3c3c] rounded font-mono text-xs text-[#d4d4d4] select-text whitespace-pre-wrap">
                    {detail?.ddl || "-- No DDL available"}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <RolePermissionConfirmModal
        request={pendingPermRequest}
        executing={permSaving}
        error={permModalError}
        onCancel={() => {
          if (!permSaving) {
            setPendingPermRequest(null);
            setPermModalError(null);
          }
        }}
        onConfirm={() => void handleConfirmApplyPermissions()}
      />
    </div>
  );
}
