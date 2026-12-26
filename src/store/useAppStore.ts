/**
 * @module store/useAppStore
 *
 * Central Zustand application store for FerroLensDB.
 *
 * Manages:
 * - Saved database connections, connection folders, active connection lifecycle, and cached schema/table metadata
 * - Open editor tabs (`sql`, `table`, `properties`, `er`, `extensions`, `database`, `role`) and binary-tree split layouts
 * - Transaction mode (`auto`, `manual`, `smart`) and query execution history
 * - Persisted user preferences (`localStorage`): theme selection, custom themes, pinned objects, and SQL script bookmarks
 * - Modal visibility state for wizards, DDL creators, search, and error dialogs
 *
 * @example
 * ```tsx
 * const activeConnectionId = useAppStore((s) => s.activeConnectionId);
 * const connect = useAppStore((s) => s.connect);
 * ```
 */
import { create } from "zustand";
import { api } from "../api/tauri";
import type { ThemeDefinition } from "../themes/themeCatalog";
import { applyThemeToDocument } from "../themes/themeCatalog";
import type {
  ConnectionConfig,
  DropPosition,
  EditorTab,
  LayoutNode,
  SchemaMetadata,
  ScriptBookmark,
  SplitDirection,
  SubscriptionInfo,
  TableMetadata,
  TransactionMode,
} from "../types";
import {
  buildDefaultScriptFileName,
  getBaseFileName,
  pickOpenSqlFile,
  pickSaveAsSqlFile,
  pickScriptFilesToImport,
} from "../utils/scriptFiles";
import {
  addTabToPane,
  collapseAllSplits,
  createInitialLayout,
  findLeaf,
  findLeafContainingTab,
  getFirstLeaf,
  isSplitLayout,
  moveTabBetweenPanes,
  removeTabFromLayout,
  resizeSplitNode,
  splitPaneEmpty,
  splitPaneWithTab,
  updateLeaf,
} from "../utils/layoutTree";

export interface ModalsState {
  newConnection: boolean;
  driverManager: boolean;
  transactionLog: boolean;
  globalSearch: boolean;
  themePicker: boolean;
  about: boolean;
}

interface AppState {
  connections: ConnectionConfig[];
  folders: string[];
  newConnectionDefaultFolder: string;
  editingConnection: ConnectionConfig | null;
  installExtensionsConnectionId: string | null;
  createRoleConnectionId: string | null;
  createTablespaceConnectionId: string | null;
  createEventTriggerConnectionId: string | null;
  createFunctionTarget: { connectionId: string; schema?: string | null } | null;
  createTriggerTarget: {
    connectionId: string;
    schema?: string | null;
    tableName?: string | null;
  } | null;
  createViewTarget: {
    connectionId: string;
    schema?: string | null;
    editingViewName?: string | null;
  } | null;
  createPublicationConnectionId: string | null;
  createSubscriptionTarget: {
    connectionId: string;
    editingSubscription?: SubscriptionInfo | null;
  } | null;
  activeConnectionId: string | null;
  connectedIds: string[];
  connectingIds: string[];
  connectionErrors: Record<string, string>;
  connectionErrorPopup: {
    connectionId: string;
    connectionName: string;
    error: string;
  } | null;
  schemas: Record<string, SchemaMetadata>;
  tableMetadataCache: Record<string, TableMetadata>;
  scriptBookmarks: ScriptBookmark[];
  tabs: EditorTab[];
  layout: LayoutNode;
  activePaneId: string;
  transactionModes: Record<string, TransactionMode>;
  readOnlyMap: Record<string, boolean>;
  modals: ModalsState;
  statusMessage: string | null;
  zoomLevel: number;
  themeId: string;
  customThemes: ThemeDefinition[];

  // Actions
  loadConnections: () => Promise<void>;
  loadScriptBookmarks: () => Promise<void>;
  createFolder: (name: string) => boolean;
  renameFolder: (oldName: string, newName: string) => Promise<boolean>;
  deleteFolder: (name: string) => Promise<void>;
  moveConnectionToFolder: (connectionId: string, folder: string) => Promise<void>;
  openNewConnectionModal: (defaultFolder?: string) => void;
  openEditConnectionModal: (conn: ConnectionConfig) => void;
  openInstallExtensionsModal: (connectionId: string) => void;
  closeInstallExtensionsModal: () => void;
  openCreateRoleModal: (connectionId: string) => void;
  closeCreateRoleModal: () => void;
  openCreateTablespaceModal: (connectionId: string) => void;
  closeCreateTablespaceModal: () => void;
  openCreateEventTriggerModal: (connectionId: string) => void;
  closeCreateEventTriggerModal: () => void;
  openCreateFunctionModal: (connectionId: string, schema?: string | null) => void;
  closeCreateFunctionModal: () => void;
  openCreateTriggerModal: (
    connectionId: string,
    tableName?: string | null,
    schema?: string | null
  ) => void;
  closeCreateTriggerModal: () => void;
  openCreateViewModal: (
    connectionId: string,
    schema?: string | null,
    editingViewName?: string | null
  ) => void;
  closeCreateViewModal: () => void;
  openCreatePublicationModal: (connectionId: string) => void;
  closeCreatePublicationModal: () => void;
  openCreateSubscriptionModal: (
    connectionId: string,
    editingSubscription?: SubscriptionInfo | null
  ) => void;
  closeCreateSubscriptionModal: () => void;
  showConnectionErrorPopup: (
    connectionId: string,
    connectionName: string,
    error: string
  ) => void;
  dismissConnectionErrorPopup: () => void;
  setActiveConnectionId: (id: string | null) => void;
  connect: (connectionId: string) => Promise<boolean>;
  disconnect: (connectionId: string) => Promise<void>;
  switchDatabase: (connectionId: string, database: string) => Promise<boolean>;
  deleteConnection: (connectionId: string) => Promise<void>;
  refreshSchema: (connectionId: string) => Promise<void>;
  loadTableMetadata: (
    connectionId: string,
    tableName: string,
    force?: boolean
  ) => Promise<TableMetadata | null>;

  openTableTab: (
    connectionId: string,
    tableName: string,
    paneId?: string,
    options?: {
      subTab?: EditorTab["initialSubTab"];
      propSection?: EditorTab["initialPropSection"];
      highlightedIndexName?: string;
      highlightedTriggerName?: string;
    }
  ) => void;
  openSqlTab: (
    connectionId?: string,
    initialSql?: string,
    title?: string,
    paneId?: string,
    options?: {
      filePath?: string;
      isTempFile?: boolean;
    }
  ) => void;
  openSqlFileFromDisk: (connectionId?: string, paneId?: string) => Promise<void>;
  openBookmarkedScript: (
    bookmark: ScriptBookmark,
    paneId?: string
  ) => Promise<void>;
  saveSqlTab: (tabId: string, content?: string) => Promise<string | null>;
  saveSqlTabAs: (tabId: string, content?: string) => Promise<string | null>;
  saveBookmarkedScriptAs: (bookmark: ScriptBookmark) => Promise<string | null>;
  revealScriptInFinder: (bookmark: ScriptBookmark) => Promise<void>;
  importScriptFilesToBookmark: (
    connectionId: string,
    databaseName?: string
  ) => Promise<ScriptBookmark[]>;
  bookmarkSqlScript: (params: {
    tabId?: string;
    name: string;
    filePath?: string;
    content?: string;
    connectionId: string;
    databaseName: string;
  }) => Promise<ScriptBookmark | null>;
  removeScriptBookmark: (bookmarkId: string) => Promise<void>;
  openExtensionsTab: (connectionId: string, paneId?: string) => void;
  openDatabaseTab: (
    connectionId: string,
    initialDbSection?: EditorTab["initialDbSection"],
    paneId?: string,
    options?: {
      highlightedTriggerName?: string;
      highlightedSubscriptionName?: string;
    }
  ) => void;
  openRoleTab: (
    connectionId: string,
    roleName: string,
    paneId?: string
  ) => void;
  closeTab: (tabId: string) => void;
  closeActiveModalOrTab: () => void;
  setActiveTab: (tabId: string, paneId?: string) => void;
  setActivePane: (paneId: string) => void;
  updateTab: (tabId: string, patch: Partial<EditorTab>) => void;
  setSqlTabContext: (
    tabId: string,
    connectionId: string,
    activeSchema?: string
  ) => void;
  dropTabOnPane: (
    tabId: string,
    targetPaneId: string,
    position: DropPosition,
    insertIndex?: number
  ) => void;
  splitPane: (direction: SplitDirection, paneId?: string) => void;
  resizeSplit: (splitId: string, ratio: number) => void;
  collapseSplits: () => void;

  setTransactionMode: (
    connectionId: string,
    mode: TransactionMode
  ) => Promise<void>;
  toggleReadOnly: (connectionId: string) => void;
  setModal: (modal: keyof ModalsState, open: boolean) => void;
  setStatusMessage: (msg: string | null) => void;
  setZoomLevel: (level: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setTheme: (themeId: string) => void;
  addCustomTheme: (theme: ThemeDefinition) => void;
  removeCustomTheme: (themeId: string) => void;
}

let sqlCounter = 1;

const ZOOM_STORAGE_KEY = "db-client-zoom";
const THEME_STORAGE_KEY = "ferrolensdb-theme";
const CUSTOM_THEMES_STORAGE_KEY = "ferrolensdb-custom-themes";
const FOLDERS_STORAGE_KEY = "ferrolensdb-connection-folders";
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;

function loadInitialFolders(): string[] {
  try {
    const raw = localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .filter((f): f is string => typeof f === "string")
              .map((f) => f.trim())
              .filter(Boolean)
          )
        );
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveFoldersToStorage(folders: string[]) {
  try {
    localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // ignore storage errors
  }
}

function loadInitialTheme(): string {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || "ferrolensdb-dark";
  } catch {
    return "ferrolensdb-dark";
  }
}

function loadCustomThemes(): ThemeDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as ThemeDefinition[];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function clampZoom(level: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, level)) * 100) / 100;
}

function loadInitialZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed)) return clampZoom(parsed);
    }
  } catch {
    // ignore storage errors
  }
  return 1;
}

export const makeDbConnectionId = (connectionId: string, database: string) =>
  `${connectionId}::${database}`;

export const getBaseConnectionId = (connectionId: string) => {
  const idx = connectionId.indexOf("::");
  return idx === -1 ? connectionId : connectionId.slice(0, idx);
};

export const getScopedDatabaseName = (connectionId: string): string | null => {
  const idx = connectionId.indexOf("::");
  return idx === -1 ? null : connectionId.slice(idx + 2) || null;
};

export const useAppStore = create<AppState>((set, get) => ({
  connections: [],
  folders: loadInitialFolders(),
  newConnectionDefaultFolder: "",
  editingConnection: null,
  installExtensionsConnectionId: null,
  createRoleConnectionId: null,
  createTablespaceConnectionId: null,
  createEventTriggerConnectionId: null,
  createFunctionTarget: null,
  createTriggerTarget: null,
  createViewTarget: null,
  createPublicationConnectionId: null,
  createSubscriptionTarget: null,
  activeConnectionId: null,
  connectedIds: [],
  connectingIds: [],
  connectionErrors: {},
  connectionErrorPopup: null,
  schemas: {},
  tableMetadataCache: {},
  scriptBookmarks: [],
  tabs: [],
  layout: createInitialLayout(),
  activePaneId: "pane-main",
  transactionModes: {},
  readOnlyMap: {},
  modals: {
    newConnection: false,
    driverManager: false,
    transactionLog: false,
    globalSearch: false,
    themePicker: false,
    about: false,
  },
  statusMessage: null,
  zoomLevel: loadInitialZoom(),
  themeId: loadInitialTheme(),
  customThemes: loadCustomThemes(),

  loadConnections: async () => {
    try {
      const list = await api.listConnections();
      set((state) => {
        const nextActive =
          state.activeConnectionId &&
          list.some((c) => c.id === getBaseConnectionId(state.activeConnectionId!))
            ? state.activeConnectionId
            : list[0]?.id ?? null;
        const nextReadOnly = { ...state.readOnlyMap };
        const mergedFolders = [...state.folders];
        for (const conn of list) {
          if (nextReadOnly[conn.id] === undefined) {
            nextReadOnly[conn.id] = Boolean(conn.readOnly);
          }
          const f = conn.folder?.trim();
          if (f && !mergedFolders.includes(f)) {
            mergedFolders.push(f);
          }
        }
        if (mergedFolders.length !== state.folders.length) {
          saveFoldersToStorage(mergedFolders);
        }
        return {
          connections: list,
          folders: mergedFolders,
          activeConnectionId: nextActive,
          readOnlyMap: nextReadOnly,
        };
      });
    } catch (err) {
      set({ statusMessage: `Failed to load connections: ${String(err)}` });
    }
  },

  loadScriptBookmarks: async () => {
    try {
      const bookmarks = await api.listScriptBookmarks();
      if (Array.isArray(bookmarks)) {
        set({ scriptBookmarks: bookmarks });
      }
    } catch {
      // ignore if backend unavailable in test/browser mode
    }
  },

  createFolder: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const state = get();
    if (
      state.folders.some((f) => f.toLowerCase() === trimmed.toLowerCase())
    ) {
      set({ statusMessage: `Folder "${trimmed}" already exists` });
      return false;
    }
    const next = [...state.folders, trimmed];
    saveFoldersToStorage(next);
    set({
      folders: next,
      statusMessage: `Created folder "${trimmed}"`,
    });
    return true;
  },

  renameFolder: async (oldName, newName) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return false;
    const state = get();
    if (
      state.folders.some(
        (f) => f !== oldName && f.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      set({ statusMessage: `Folder "${trimmed}" already exists` });
      return false;
    }
    const nextFolders = state.folders.map((f) =>
      f === oldName ? trimmed : f
    );
    saveFoldersToStorage(nextFolders);

    const affected = state.connections.filter(
      (c) => (c.folder?.trim() || "") === oldName
    );
    const updatedConnections = state.connections.map((c) =>
      (c.folder?.trim() || "") === oldName ? { ...c, folder: trimmed } : c
    );
    set({
      folders: nextFolders,
      connections: updatedConnections,
      statusMessage: `Renamed folder "${oldName}" to "${trimmed}"`,
    });

    for (const conn of affected) {
      try {
        await api.saveConnection({ ...conn, folder: trimmed });
      } catch (err) {
        set({
          statusMessage: `Failed to update connection "${conn.name}": ${String(err)}`,
        });
      }
    }
    return true;
  },

  deleteFolder: async (name) => {
    const state = get();
    const nextFolders = state.folders.filter((f) => f !== name);
    saveFoldersToStorage(nextFolders);

    const affected = state.connections.filter(
      (c) => (c.folder?.trim() || "") === name
    );
    const updatedConnections = state.connections.map((c) =>
      (c.folder?.trim() || "") === name ? { ...c, folder: "" } : c
    );
    set({
      folders: nextFolders,
      connections: updatedConnections,
      statusMessage:
        affected.length > 0
          ? `Deleted folder "${name}" (${affected.length} connection${affected.length > 1 ? "s" : ""} moved to root)`
          : `Deleted folder "${name}"`,
    });

    for (const conn of affected) {
      try {
        await api.saveConnection({ ...conn, folder: "" });
      } catch (err) {
        set({
          statusMessage: `Failed to update connection "${conn.name}": ${String(err)}`,
        });
      }
    }
  },

  moveConnectionToFolder: async (connectionId, folder) => {
    const state = get();
    const conn = state.connections.find((c) => c.id === connectionId);
    if (!conn) return;
    const trimmed = folder.trim();
    const updated = { ...conn, folder: trimmed };
    const nextFolders =
      trimmed && !state.folders.includes(trimmed)
        ? [...state.folders, trimmed]
        : state.folders;
    if (nextFolders !== state.folders) {
      saveFoldersToStorage(nextFolders);
    }
    set({
      folders: nextFolders,
      connections: state.connections.map((c) =>
        c.id === connectionId ? updated : c
      ),
      statusMessage: trimmed
        ? `Moved "${conn.name}" to "${trimmed}"`
        : `Moved "${conn.name}" to root`,
    });
    try {
      await api.saveConnection(updated);
    } catch (err) {
      set({
        statusMessage: `Failed to move connection: ${String(err)}`,
      });
    }
  },

  openNewConnectionModal: (defaultFolder = "") => {
    set((s) => ({
      newConnectionDefaultFolder: defaultFolder,
      editingConnection: null,
      modals: { ...s.modals, newConnection: true },
    }));
  },

  openEditConnectionModal: (conn) => {
    set((s) => ({
      editingConnection: conn,
      newConnectionDefaultFolder: conn.folder || "",
      modals: { ...s.modals, newConnection: true },
    }));
  },

  openInstallExtensionsModal: (connectionId) => {
    set({ installExtensionsConnectionId: connectionId });
  },

  closeInstallExtensionsModal: () => {
    set({ installExtensionsConnectionId: null });
  },

  openCreateRoleModal: (connectionId) => {
    set({ createRoleConnectionId: connectionId });
  },

  closeCreateRoleModal: () => {
    set({ createRoleConnectionId: null });
  },

  openCreateTablespaceModal: (connectionId) => {
    set({ createTablespaceConnectionId: connectionId });
  },

  closeCreateTablespaceModal: () => {
    set({ createTablespaceConnectionId: null });
  },

  openCreateEventTriggerModal: (connectionId) => {
    set({ createEventTriggerConnectionId: connectionId });
  },

  closeCreateEventTriggerModal: () => {
    set({ createEventTriggerConnectionId: null });
  },

  openCreateFunctionModal: (connectionId, schema) => {
    set({ createFunctionTarget: { connectionId, schema: schema ?? null } });
  },

  closeCreateFunctionModal: () => {
    set({ createFunctionTarget: null });
  },

  openCreateTriggerModal: (connectionId, tableName, schema) => {
    set({
      createTriggerTarget: {
        connectionId,
        tableName: tableName ?? null,
        schema: schema ?? null,
      },
    });
  },

  closeCreateTriggerModal: () => {
    set({ createTriggerTarget: null });
  },

  openCreateViewModal: (connectionId, schema, editingViewName) => {
    set({
      createViewTarget: {
        connectionId,
        schema: schema ?? null,
        editingViewName: editingViewName ?? null,
      },
    });
  },

  closeCreateViewModal: () => {
    set({ createViewTarget: null });
  },

  openCreatePublicationModal: (connectionId) => {
    set({ createPublicationConnectionId: connectionId });
  },

  closeCreatePublicationModal: () => {
    set({ createPublicationConnectionId: null });
  },

  openCreateSubscriptionModal: (connectionId, editingSubscription) => {
    set({
      createSubscriptionTarget: {
        connectionId,
        editingSubscription: editingSubscription ?? null,
      },
    });
  },

  closeCreateSubscriptionModal: () => {
    set({ createSubscriptionTarget: null });
  },

  showConnectionErrorPopup: (connectionId, connectionName, error) => {
    set({ connectionErrorPopup: { connectionId, connectionName, error } });
  },

  dismissConnectionErrorPopup: () => {
    set({ connectionErrorPopup: null });
  },

  setActiveConnectionId: (id) => set({ activeConnectionId: id }),

  connect: async (connectionId) => {
    const state = get();
    if (state.connectingIds.includes(connectionId)) return false;
    const connName =
      state.connections.find((c) => c.id === connectionId)?.name ?? connectionId;
    set((s) => {
      const nextErrors = { ...s.connectionErrors };
      delete nextErrors[connectionId];
      return {
        connectingIds: [...s.connectingIds, connectionId],
        connectionErrors: nextErrors,
        statusMessage: "Connecting...",
      };
    });
    try {
      const schema = await api.connectDb(connectionId);
      const dbConnId = schema.databaseName
        ? makeDbConnectionId(connectionId, schema.databaseName)
        : null;
      set((s) => {
        const nextConnected = [...s.connectedIds];
        if (!nextConnected.includes(connectionId)) nextConnected.push(connectionId);
        if (dbConnId && !nextConnected.includes(dbConnId)) nextConnected.push(dbConnId);
        const nextSchemas = { ...s.schemas, [connectionId]: schema };
        if (dbConnId) nextSchemas[dbConnId] = schema;
        const nextErrors = { ...s.connectionErrors };
        delete nextErrors[connectionId];
        if (dbConnId) delete nextErrors[dbConnId];
        const nextTxModes = {
          ...s.transactionModes,
          [connectionId]: s.transactionModes[connectionId] ?? "auto",
        };
        if (dbConnId) {
          nextTxModes[dbConnId] = s.transactionModes[dbConnId] ?? "auto";
        }
        return {
          connectedIds: nextConnected,
          connectingIds: s.connectingIds.filter((id) => id !== connectionId),
          connectionErrors: nextErrors,
          activeConnectionId: dbConnId ?? connectionId,
          schemas: nextSchemas,
          transactionModes: nextTxModes,
          statusMessage: `Connected to ${schema.databaseName}`,
        };
      });
      return true;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      set((s) => ({
        connectingIds: s.connectingIds.filter((id) => id !== connectionId),
        connectionErrors: { ...s.connectionErrors, [connectionId]: errMsg },
        connectionErrorPopup: {
          connectionId,
          connectionName: connName,
          error: errMsg,
        },
        statusMessage: `Connection failed: ${errMsg}`,
      }));
      return false;
    }
  },

  switchDatabase: async (connectionId, database) => {
    const state = get();
    const baseId = getBaseConnectionId(connectionId);
    const dbConnId = makeDbConnectionId(baseId, database);
    if (state.connectingIds.includes(dbConnId)) return false;
    const baseName =
      state.connections.find((c) => c.id === baseId)?.name ?? baseId;
    set((s) => {
      const nextErrors = { ...s.connectionErrors };
      delete nextErrors[dbConnId];
      return {
        connectingIds: [...s.connectingIds, dbConnId],
        connectionErrors: nextErrors,
        statusMessage: `Connecting to database "${database}"...`,
      };
    });
    try {
      const schema = await api.switchDatabase(baseId, database);
      set((s) => {
        const nextErrors = { ...s.connectionErrors };
        delete nextErrors[dbConnId];
        return {
          connectedIds: s.connectedIds.includes(dbConnId)
            ? s.connectedIds
            : [...s.connectedIds, dbConnId],
          connectingIds: s.connectingIds.filter((id) => id !== dbConnId),
          connectionErrors: nextErrors,
          activeConnectionId: dbConnId,
          schemas: { ...s.schemas, [dbConnId]: schema },
          transactionModes: {
            ...s.transactionModes,
            [dbConnId]: s.transactionModes[dbConnId] ?? "auto",
          },
          statusMessage: `Connected to database "${schema.databaseName}"`,
        };
      });
      return true;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      set((s) => ({
        connectingIds: s.connectingIds.filter((id) => id !== dbConnId),
        connectionErrors: { ...s.connectionErrors, [dbConnId]: errMsg },
        connectionErrorPopup: {
          connectionId: dbConnId,
          connectionName: `${baseName} / ${database}`,
          error: errMsg,
        },
        statusMessage: `Failed to connect to database "${database}": ${errMsg}`,
      }));
      return false;
    }
  },

  disconnect: async (connectionId) => {
    try {
      await api.disconnectDb(connectionId);
      set((s) => {
        const isScoped = connectionId.includes("::");
        const prefix = `${connectionId}::`;
        const matches = (id: string) =>
          isScoped ? id === connectionId : id === connectionId || id.startsWith(prefix);
        const nextSchemas: Record<string, SchemaMetadata> = {};
        for (const [k, v] of Object.entries(s.schemas)) {
          if (!matches(k)) nextSchemas[k] = v;
        }
        return {
          connectedIds: s.connectedIds.filter((id) => !matches(id)),
          schemas: nextSchemas,
          statusMessage: "Disconnected",
        };
      });
    } catch (err) {
      set({ statusMessage: `Disconnect failed: ${String(err)}` });
    }
  },

  deleteConnection: async (connectionId) => {
    try {
      if (get().connectedIds.includes(connectionId)) {
        await api.disconnectDb(connectionId).catch(() => {});
      }
      await api.deleteConnection(connectionId);
      set((s) => {
        const connections = s.connections.filter((c) => c.id !== connectionId);
        const prefix = `${connectionId}::`;
        const matches = (id: string) => id === connectionId || id.startsWith(prefix);
        const removedTabIds = s.tabs
          .filter((t) => matches(t.connectionId))
          .map((t) => t.id);
        const tabs = s.tabs.filter((t) => !matches(t.connectionId));
        let nextLayout = s.layout;
        for (const tabId of removedTabIds) {
          nextLayout = removeTabFromLayout(nextLayout, tabId, true);
        }
        const nextActivePaneId =
          findLeaf(nextLayout, s.activePaneId)?.id ?? getFirstLeaf(nextLayout).id;
        const nextSchemas: Record<string, SchemaMetadata> = {};
        for (const [k, v] of Object.entries(s.schemas)) {
          if (!matches(k)) nextSchemas[k] = v;
        }
        return {
          connections,
          connectedIds: s.connectedIds.filter((id) => !matches(id)),
          activeConnectionId:
            s.activeConnectionId && matches(s.activeConnectionId)
              ? connections[0]?.id ?? null
              : s.activeConnectionId,
          schemas: nextSchemas,
          tabs,
          layout: nextLayout,
          activePaneId: nextActivePaneId,
        };
      });
    } catch (err) {
      set({ statusMessage: `Delete failed: ${String(err)}` });
    }
  },

  refreshSchema: async (connectionId) => {
    try {
      const schema = await api.getSchemaMetadata(connectionId);
      set((s) => ({
        schemas: { ...s.schemas, [connectionId]: schema },
        statusMessage: `Refreshed schema for ${schema.databaseName}`,
      }));
    } catch (err) {
      set({ statusMessage: `Schema refresh failed: ${String(err)}` });
    }
  },

  loadTableMetadata: async (connectionId, tableName, force = false) => {
    const key = `${connectionId}::${tableName}`;
    const existing = get().tableMetadataCache[key];
    if (existing && !force) return existing;
    try {
      const meta = await api.getTableMetadata(connectionId, tableName);
      set((s) => ({
        tableMetadataCache: { ...s.tableMetadataCache, [key]: meta },
      }));
      return meta;
    } catch (err) {
      set({ statusMessage: `Failed to load table metadata: ${String(err)}` });
      return null;
    }
  },

  openTableTab: (connectionId, tableName, paneId, options) => {
    const id = `table:${connectionId}:${tableName}`;
    set((s) => {
      const existing = s.tabs.find((t) => t.id === id);
      const updatedTabs =
        existing && options
          ? s.tabs.map((t) =>
              t.id === id
                ? {
                    ...t,
                    initialSubTab: options.subTab ?? t.initialSubTab,
                    initialPropSection:
                      options.propSection ?? t.initialPropSection,
                    highlightedIndexName: options.highlightedIndexName,
                    highlightedTriggerName: options.highlightedTriggerName,
                    navNonce: (t.navNonce ?? 0) + 1,
                  }
                : t
            )
          : s.tabs;
      if (existing) {
        const existingLeaf = findLeafContainingTab(s.layout, id);
        if (existingLeaf) {
          return {
            tabs: updatedTabs,
            layout: updateLeaf(s.layout, existingLeaf.id, (leaf) => ({
              ...leaf,
              activeTabId: id,
            })),
            activePaneId: existingLeaf.id,
            activeConnectionId: connectionId,
          };
        }
      }
      const targetPaneId =
        (paneId && findLeaf(s.layout, paneId)?.id) ??
        findLeaf(s.layout, s.activePaneId)?.id ??
        getFirstLeaf(s.layout).id;
      const newTab: EditorTab = {
        id,
        type: "table",
        title: tableName,
        connectionId,
        tableName,
        initialSubTab: options?.subTab,
        initialPropSection: options?.propSection,
        highlightedIndexName: options?.highlightedIndexName,
        highlightedTriggerName: options?.highlightedTriggerName,
        navNonce: options ? 1 : 0,
      };
      return {
        tabs: existing ? updatedTabs : [...s.tabs, newTab],
        layout: addTabToPane(s.layout, targetPaneId, id),
        activePaneId: targetPaneId,
        activeConnectionId: connectionId,
      };
    });
  },

  openSqlTab: (connectionId, initialSql = "", title, paneId, options) => {
    const state = get();
    const connId =
      connectionId ??
      state.activeConnectionId ??
      state.connectedIds[0] ??
      state.connections[0]?.id;
    if (!connId) {
      set({ statusMessage: "Create or select a connection first" });
      return;
    }

    // If opening a specific file path that is already open in a tab, focus it
    if (options?.filePath) {
      const existing = state.tabs.find(
        (t) => t.type === "sql" && t.filePath === options.filePath
      );
      if (existing) {
        state.setActiveTab(existing.id);
        return;
      }
    }

    const baseConnId = getBaseConnectionId(connId);
    const baseConn = state.connections.find((c) => c.id === baseConnId);
    const meta = state.schemas[connId] ?? state.schemas[baseConnId];
    const dbName =
      getScopedDatabaseName(connId) ??
      meta?.databaseName ??
      baseConn?.database ??
      "db";
    const hostName =
      baseConn?.host ||
      (baseConn?.engine === "sqlite" ? "sqlite" : baseConn?.name || "local");

    const id = `sql:${Date.now()}:${sqlCounter++}`;
    const isTempFile =
      options?.isTempFile !== undefined
        ? options.isTempFile
        : !options?.filePath;
    const tabTitle =
      title ??
      (options?.filePath
        ? getBaseFileName(options.filePath)
        : buildDefaultScriptFileName({ host: hostName, databaseName: dbName }));
    const defaultSchema =
      meta?.schemas && meta.schemas.length > 0
        ? meta.schemas.find((sc) => sc.name === "public")?.name ??
          meta.schemas[0].name
        : undefined;

    set((s) => {
      const targetPaneId =
        (paneId && findLeaf(s.layout, paneId)?.id) ??
        findLeaf(s.layout, s.activePaneId)?.id ??
        getFirstLeaf(s.layout).id;
      const newTab: EditorTab = {
        id,
        type: "sql",
        title: tabTitle,
        connectionId: connId,
        activeSchema: defaultSchema,
        sqlContent: initialSql,
        filePath: options?.filePath,
        isTempFile,
        dirty: false,
      };
      return {
        tabs: [...s.tabs, newTab],
        layout: addTabToPane(s.layout, targetPaneId, id),
        activePaneId: targetPaneId,
        activeConnectionId: connId,
      };
    });

    // Auto-save new scripts to a tmp file by default
    if (!options?.filePath && typeof api.saveTmpScriptFile === "function") {
      void api
        .saveTmpScriptFile(tabTitle, initialSql)
        .then((tmpPath) => {
          if (!tmpPath) return;
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === id && !t.filePath
                ? { ...t, filePath: tmpPath, isTempFile: true }
                : t
            ),
          }));
        })
        .catch(() => {
          // Ignore tmp file creation failure in non-Tauri / test environments
        });
    }
  },

  openSqlFileFromDisk: async (connectionId, paneId) => {
    try {
      const picked = await pickOpenSqlFile();
      if (!picked) return;
      get().openSqlTab(
        connectionId,
        picked.content,
        picked.fileName,
        paneId,
        {
          filePath: picked.filePath,
          isTempFile: false,
        }
      );
      set({ statusMessage: `Opened ${picked.filePath}` });
    } catch (err) {
      set({ statusMessage: `Failed to open SQL file: ${String(err)}` });
    }
  },

  openBookmarkedScript: async (bookmark, paneId) => {
    const state = get();
    const existing = state.tabs.find(
      (t) => t.type === "sql" && t.filePath === bookmark.filePath
    );
    if (existing) {
      state.setActiveTab(existing.id);
      return;
    }
    try {
      const content = await api.readScriptFile(bookmark.filePath);
      const scopedId = bookmark.databaseName
        ? makeDbConnectionId(bookmark.connectionId, bookmark.databaseName)
        : bookmark.connectionId;
      const targetConnId =
        state.connectedIds.includes(scopedId) || state.schemas[scopedId]
          ? scopedId
          : bookmark.connectionId;
      get().openSqlTab(targetConnId, content, bookmark.name, paneId, {
        filePath: bookmark.filePath,
        isTempFile: false,
      });
      set({ statusMessage: `Opened script "${bookmark.name}"` });
    } catch (err) {
      set({
        statusMessage: `Failed to open bookmarked script "${bookmark.name}": ${String(err)}`,
      });
    }
  },

  saveSqlTab: async (tabId, content) => {
    const tab = get().tabs.find((t) => t.id === tabId && t.type === "sql");
    if (!tab) return null;
    const sqlText = content ?? tab.sqlContent ?? "";
    try {
      const savedPath = tab.filePath
        ? await api.writeScriptFile(tab.filePath, sqlText)
        : await api.saveTmpScriptFile(tab.title, sqlText);
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? { ...t, filePath: savedPath, sqlContent: sqlText, dirty: false }
            : t
        ),
        statusMessage: `Saved ${savedPath}`,
      }));

      // Automatically register saved script in the connection/database Scripts folder
      if (typeof api.saveScriptBookmark === "function") {
        const state = get();
        const baseConnId = getBaseConnectionId(tab.connectionId);
        const baseConn = state.connections.find((c) => c.id === baseConnId);
        const meta = state.schemas[tab.connectionId] ?? state.schemas[baseConnId];
        const databaseName =
          getScopedDatabaseName(tab.connectionId) ??
          meta?.databaseName ??
          baseConn?.database ??
          "";
        const alreadyBookmarked = state.scriptBookmarks.some(
          (b) =>
            b.filePath === savedPath &&
            b.connectionId === baseConnId &&
            b.databaseName === databaseName
        );
        if (!alreadyBookmarked) {
          const savedBookmark = await api
            .saveScriptBookmark({
              id: "",
              name: tab.title,
              filePath: savedPath,
              connectionId: baseConnId,
              databaseName,
              createdAt: new Date().toISOString(),
            })
            .catch(() => null);
          if (savedBookmark) {
            set((s) => {
              const exists = s.scriptBookmarks.some(
                (b) => b.id === savedBookmark.id
              );
              return {
                scriptBookmarks: exists
                  ? s.scriptBookmarks.map((b) =>
                      b.id === savedBookmark.id ? savedBookmark : b
                    )
                  : [...s.scriptBookmarks, savedBookmark],
              };
            });
          }
        }
      }

      return savedPath;
    } catch (err) {
      set({ statusMessage: `Failed to save script: ${String(err)}` });
      return null;
    }
  },

  saveSqlTabAs: async (tabId, content) => {
    const tab = get().tabs.find((t) => t.id === tabId && t.type === "sql");
    if (!tab) return null;
    const sqlText = content ?? tab.sqlContent ?? "";
    const previousPath = tab.filePath;
    try {
      const saved = await pickSaveAsSqlFile(tab.title, sqlText);
      if (!saved) return null;
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                filePath: saved.filePath,
                title: saved.fileName,
                sqlContent: sqlText,
                isTempFile: false,
                dirty: false,
              }
            : t
        ),
        statusMessage: `Saved script as ${saved.filePath}`,
      }));

      // Update existing bookmark if this script was already bookmarked, or create one in Scripts folder
      if (typeof api.saveScriptBookmark === "function") {
        const state = get();
        const baseConnId = getBaseConnectionId(tab.connectionId);
        const baseConn = state.connections.find((c) => c.id === baseConnId);
        const meta = state.schemas[tab.connectionId] ?? state.schemas[baseConnId];
        const databaseName =
          getScopedDatabaseName(tab.connectionId) ??
          meta?.databaseName ??
          baseConn?.database ??
          "";
        const existingBookmark =
          (previousPath
            ? state.scriptBookmarks.find(
                (b) =>
                  b.filePath === previousPath &&
                  b.connectionId === baseConnId &&
                  b.databaseName === databaseName
              ) ??
              state.scriptBookmarks.find((b) => b.filePath === previousPath)
            : undefined) ??
          state.scriptBookmarks.find(
            (b) =>
              b.filePath === saved.filePath &&
              b.connectionId === baseConnId &&
              b.databaseName === databaseName
          );

        const upserted = await api
          .saveScriptBookmark(
            existingBookmark
              ? {
                  ...existingBookmark,
                  name: saved.fileName,
                  filePath: saved.filePath,
                }
              : {
                  id: "",
                  name: saved.fileName,
                  filePath: saved.filePath,
                  connectionId: baseConnId,
                  databaseName,
                  createdAt: new Date().toISOString(),
                }
          )
          .catch(() => null);
        if (upserted) {
          set((s) => {
            const exists = s.scriptBookmarks.some((b) => b.id === upserted.id);
            return {
              scriptBookmarks: exists
                ? s.scriptBookmarks.map((b) =>
                    b.id === upserted.id ? upserted : b
                  )
                : [...s.scriptBookmarks, upserted],
            };
          });
        }
      }

      return saved.filePath;
    } catch (err) {
      set({ statusMessage: `Failed to save script as: ${String(err)}` });
      return null;
    }
  },

  saveBookmarkedScriptAs: async (bookmark) => {
    try {
      const openTab = get().tabs.find(
        (t) => t.type === "sql" && t.filePath === bookmark.filePath
      );
      const content =
        openTab !== undefined
          ? openTab.sqlContent ?? ""
          : await api.readScriptFile(bookmark.filePath);

      const saved = await pickSaveAsSqlFile(bookmark.name, content);
      if (!saved) return null;

      if (openTab) {
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === openTab.id
              ? {
                  ...t,
                  filePath: saved.filePath,
                  title: saved.fileName,
                  sqlContent: content,
                  isTempFile: false,
                  dirty: false,
                }
              : t
          ),
        }));
      }

      if (typeof api.saveScriptBookmark === "function") {
        const upserted = await api
          .saveScriptBookmark({
            ...bookmark,
            name: saved.fileName,
            filePath: saved.filePath,
          })
          .catch(() => null);
        if (upserted) {
          set((s) => {
            const exists = s.scriptBookmarks.some((b) => b.id === upserted.id);
            return {
              scriptBookmarks: exists
                ? s.scriptBookmarks.map((b) =>
                    b.id === upserted.id ? upserted : b
                  )
                : [...s.scriptBookmarks, upserted],
            };
          });
        }
      }

      set({ statusMessage: `Saved script as ${saved.filePath}` });
      return saved.filePath;
    } catch (err) {
      set({
        statusMessage: `Failed to save script "${bookmark.name}" as file: ${String(err)}`,
      });
      return null;
    }
  },

  revealScriptInFinder: async (bookmark) => {
    try {
      await api.revealInFileManager(bookmark.filePath);
    } catch (err) {
      set({
        statusMessage: `Failed to open "${bookmark.name}" in Finder: ${String(err)}`,
      });
    }
  },

  importScriptFilesToBookmark: async (connectionId, databaseName) => {
    try {
      const picked = await pickScriptFilesToImport();
      if (picked.length === 0) return [];

      const state = get();
      const baseConnId = getBaseConnectionId(connectionId);
      const baseConn = state.connections.find((c) => c.id === baseConnId);
      const meta = state.schemas[connectionId] ?? state.schemas[baseConnId];
      const resolvedDbName =
        databaseName ??
        getScopedDatabaseName(connectionId) ??
        meta?.databaseName ??
        baseConn?.database ??
        "";

      const imported: ScriptBookmark[] = [];
      for (const file of picked) {
        const saved = await api.saveScriptBookmark({
          id: "",
          name: file.fileName,
          filePath: file.filePath,
          connectionId: baseConnId,
          databaseName: resolvedDbName,
          createdAt: new Date().toISOString(),
        });
        imported.push(saved);
      }

      if (imported.length > 0) {
        set((s) => {
          let next = [...s.scriptBookmarks];
          for (const bm of imported) {
            const idx = next.findIndex((b) => b.id === bm.id);
            if (idx >= 0) {
              next[idx] = bm;
            } else {
              next.push(bm);
            }
          }
          return {
            scriptBookmarks: next,
            statusMessage:
              imported.length === 1
                ? `Imported "${imported[0].name}" to Scripts`
                : `Imported ${imported.length} scripts to Scripts`,
          };
        });
      }

      return imported;
    } catch (err) {
      set({
        statusMessage: `Failed to import script file: ${String(err)}`,
      });
      return [];
    }
  },

  bookmarkSqlScript: async ({
    tabId,
    name,
    filePath,
    content,
    connectionId,
    databaseName,
  }) => {
    try {
      let resolvedPath = filePath;
      if (tabId) {
        const savedPath = await get().saveSqlTab(tabId, content);
        if (savedPath) resolvedPath = savedPath;
      } else if (!resolvedPath) {
        resolvedPath = await api.saveTmpScriptFile(name, content ?? "");
      }
      if (!resolvedPath) {
        set({ statusMessage: "Could not save script before bookmarking" });
        return null;
      }
      const baseConnId = getBaseConnectionId(connectionId);
      const existing = get().scriptBookmarks.find(
        (b) =>
          b.filePath === resolvedPath &&
          b.connectionId === baseConnId &&
          b.databaseName === databaseName &&
          b.name === name
      );
      if (existing) {
        set({ statusMessage: `Bookmarked "${existing.name}" to Scripts` });
        return existing;
      }
      const saved = await api.saveScriptBookmark({
        id: "",
        name,
        filePath: resolvedPath,
        connectionId: baseConnId,
        databaseName,
        createdAt: new Date().toISOString(),
      });
      set((s) => {
        const exists = s.scriptBookmarks.some((b) => b.id === saved.id);
        return {
          scriptBookmarks: exists
            ? s.scriptBookmarks.map((b) => (b.id === saved.id ? saved : b))
            : [...s.scriptBookmarks, saved],
          statusMessage: `Bookmarked "${saved.name}" to Scripts`,
        };
      });
      return saved;
    } catch (err) {
      set({ statusMessage: `Failed to bookmark script: ${String(err)}` });
      return null;
    }
  },

  removeScriptBookmark: async (bookmarkId) => {
    try {
      await api.deleteScriptBookmark(bookmarkId);
      set((s) => ({
        scriptBookmarks: s.scriptBookmarks.filter((b) => b.id !== bookmarkId),
        statusMessage: "Removed script bookmark",
      }));
    } catch (err) {
      set({ statusMessage: `Failed to remove bookmark: ${String(err)}` });
    }
  },

  openExtensionsTab: (connectionId, paneId) => {
    const id = `extensions:${connectionId}`;
    const conn = get().connections.find((c) => c.id === getBaseConnectionId(connectionId));
    set((s) => {
      const existing = s.tabs.find((t) => t.id === id);
      if (existing) {
        const existingLeaf = findLeafContainingTab(s.layout, id);
        if (existingLeaf) {
          return {
            layout: updateLeaf(s.layout, existingLeaf.id, (leaf) => ({
              ...leaf,
              activeTabId: id,
            })),
            activePaneId: existingLeaf.id,
            activeConnectionId: connectionId,
          };
        }
      }
      const targetPaneId =
        (paneId && findLeaf(s.layout, paneId)?.id) ??
        findLeaf(s.layout, s.activePaneId)?.id ??
        getFirstLeaf(s.layout).id;
      const newTab: EditorTab = {
        id,
        type: "extensions",
        title: `Extensions (${conn?.name ?? connectionId})`,
        connectionId,
      };
      return {
        tabs: existing ? s.tabs : [...s.tabs, newTab],
        layout: addTabToPane(s.layout, targetPaneId, id),
        activePaneId: targetPaneId,
        activeConnectionId: connectionId,
      };
    });
  },

  openDatabaseTab: (
    connectionId,
    initialDbSection = "extensions",
    paneId,
    options
  ) => {
    const id = `database:${connectionId}`;
    const conn = get().connections.find((c) => c.id === getBaseConnectionId(connectionId));
    const dbName =
      get().schemas[connectionId]?.databaseName ?? conn?.database ?? connectionId;
    set((s) => {
      const existing = s.tabs.find((t) => t.id === id);
      const updatedTabs = existing
        ? s.tabs.map((t) =>
            t.id === id
              ? {
                  ...t,
                  initialDbSection,
                  highlightedTriggerName: options?.highlightedTriggerName,
                  highlightedSubscriptionName:
                    options?.highlightedSubscriptionName,
                  navNonce: (t.navNonce ?? 0) + 1,
                }
              : t
          )
        : s.tabs;
      if (existing) {
        const existingLeaf = findLeafContainingTab(s.layout, id);
        if (existingLeaf) {
          return {
            tabs: updatedTabs,
            layout: updateLeaf(s.layout, existingLeaf.id, (leaf) => ({
              ...leaf,
              activeTabId: id,
            })),
            activePaneId: existingLeaf.id,
            activeConnectionId: connectionId,
          };
        }
      }
      const targetPaneId =
        (paneId && findLeaf(s.layout, paneId)?.id) ??
        findLeaf(s.layout, s.activePaneId)?.id ??
        getFirstLeaf(s.layout).id;
      const newTab: EditorTab = {
        id,
        type: "database",
        title: dbName,
        connectionId,
        initialDbSection,
        highlightedTriggerName: options?.highlightedTriggerName,
        highlightedSubscriptionName: options?.highlightedSubscriptionName,
        navNonce: 1,
      };
      return {
        tabs: existing ? updatedTabs : [...s.tabs, newTab],
        layout: addTabToPane(s.layout, targetPaneId, id),
        activePaneId: targetPaneId,
        activeConnectionId: connectionId,
      };
    });
  },

  openRoleTab: (connectionId, roleName, paneId) => {
    const id = `role:${connectionId}:${roleName}`;
    set((s) => {
      const existing = s.tabs.find((t) => t.id === id);
      if (existing) {
        const existingLeaf = findLeafContainingTab(s.layout, id);
        if (existingLeaf) {
          return {
            layout: updateLeaf(s.layout, existingLeaf.id, (leaf) => ({
              ...leaf,
              activeTabId: id,
            })),
            activePaneId: existingLeaf.id,
            activeConnectionId: connectionId,
          };
        }
      }
      const targetPaneId =
        (paneId && findLeaf(s.layout, paneId)?.id) ??
        findLeaf(s.layout, s.activePaneId)?.id ??
        getFirstLeaf(s.layout).id;
      const newTab: EditorTab = {
        id,
        type: "role",
        title: roleName,
        connectionId,
        roleName,
      };
      return {
        tabs: existing ? s.tabs : [...s.tabs, newTab],
        layout: addTabToPane(s.layout, targetPaneId, id),
        activePaneId: targetPaneId,
        activeConnectionId: connectionId,
      };
    });
  },

  closeTab: (tabId) => {
    set((s) => {
      const closing = s.tabs.find((t) => t.id === tabId);
      if (!closing) return s;
      const nextTabs = s.tabs.filter((t) => t.id !== tabId);
      const nextLayout = removeTabFromLayout(s.layout, tabId, true);
      const nextActivePaneId =
        findLeaf(nextLayout, s.activePaneId)?.id ?? getFirstLeaf(nextLayout).id;
      return {
        tabs: nextTabs,
        layout: nextLayout,
        activePaneId: nextActivePaneId,
      };
    });
  },

  closeActiveModalOrTab: () => {
    const state = get();
    if (state.connectionErrorPopup) {
      state.dismissConnectionErrorPopup();
      return;
    }
    if (state.createSubscriptionTarget) {
      state.closeCreateSubscriptionModal();
      return;
    }
    if (state.createPublicationConnectionId) {
      state.closeCreatePublicationModal();
      return;
    }
    if (state.createViewTarget) {
      state.closeCreateViewModal();
      return;
    }
    if (state.createTriggerTarget) {
      state.closeCreateTriggerModal();
      return;
    }
    if (state.createFunctionTarget) {
      state.closeCreateFunctionModal();
      return;
    }
    if (state.createEventTriggerConnectionId) {
      state.closeCreateEventTriggerModal();
      return;
    }
    if (state.createTablespaceConnectionId) {
      state.closeCreateTablespaceModal();
      return;
    }
    if (state.createRoleConnectionId) {
      state.closeCreateRoleModal();
      return;
    }
    if (state.installExtensionsConnectionId) {
      state.closeInstallExtensionsModal();
      return;
    }
    const modalOrder: (keyof ModalsState)[] = [
      "about",
      "themePicker",
      "globalSearch",
      "transactionLog",
      "driverManager",
      "newConnection",
    ];
    for (const modalKey of modalOrder) {
      if (state.modals[modalKey]) {
        state.setModal(modalKey, false);
        return;
      }
    }
    const activeLeaf =
      findLeaf(state.layout, state.activePaneId) ?? getFirstLeaf(state.layout);
    if (activeLeaf.activeTabId) {
      state.closeTab(activeLeaf.activeTabId);
    }
  },

  setActiveTab: (tabId, paneId) => {
    set((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab) return s;
      const leaf =
        (paneId && findLeaf(s.layout, paneId)) ??
        findLeafContainingTab(s.layout, tabId);
      if (!leaf) return s;
      return {
        activeConnectionId: tab.connectionId,
        activePaneId: leaf.id,
        layout: updateLeaf(s.layout, leaf.id, (l) => ({
          ...l,
          activeTabId: tabId,
        })),
      };
    });
  },

  setActivePane: (paneId) => {
    set((s) => {
      const leaf = findLeaf(s.layout, paneId);
      if (!leaf) return s;
      const activeTab = s.tabs.find((t) => t.id === leaf.activeTabId);
      return {
        activePaneId: paneId,
        ...(activeTab ? { activeConnectionId: activeTab.connectionId } : {}),
      };
    });
  },

  updateTab: (tabId, patch) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t)),
    }));
  },

  setSqlTabContext: (tabId, connectionId, activeSchema) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              connectionId,
              activeSchema,
            }
          : t
      ),
      activeConnectionId: connectionId,
    }));
  },

  dropTabOnPane: (tabId, targetPaneId, position, insertIndex) => {
    set((s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab) return s;
      if (position === "center") {
        const nextLayout = moveTabBetweenPanes(
          s.layout,
          tabId,
          targetPaneId,
          insertIndex
        );
        const targetLeaf =
          findLeaf(nextLayout, targetPaneId) ??
          findLeafContainingTab(nextLayout, tabId) ??
          getFirstLeaf(nextLayout);
        return {
          layout: nextLayout,
          activePaneId: targetLeaf.id,
          activeConnectionId: tab.connectionId,
        };
      } else {
        const { layout: nextLayout, newPaneId } = splitPaneWithTab(
          s.layout,
          targetPaneId,
          tabId,
          position
        );
        const resolvedPaneId =
          findLeaf(nextLayout, newPaneId)?.id ??
          findLeafContainingTab(nextLayout, tabId)?.id ??
          getFirstLeaf(nextLayout).id;
        return {
          layout: nextLayout,
          activePaneId: resolvedPaneId,
          activeConnectionId: tab.connectionId,
        };
      }
    });
  },

  splitPane: (direction, paneId) => {
    set((s) => {
      const targetId = paneId ?? s.activePaneId;
      const { layout: nextLayout, newPaneId } = splitPaneEmpty(
        s.layout,
        targetId,
        direction
      );
      return {
        layout: nextLayout,
        activePaneId: newPaneId,
      };
    });
  },

  resizeSplit: (splitId, ratio) => {
    set((s) => ({
      layout: resizeSplitNode(s.layout, splitId, ratio),
    }));
  },

  collapseSplits: () => {
    set((s) => {
      if (!isSplitLayout(s.layout)) return s;
      const activeLeaf = findLeaf(s.layout, s.activePaneId);
      const nextLayout = collapseAllSplits(
        s.layout,
        activeLeaf?.activeTabId ?? null
      );
      return {
        layout: nextLayout,
        activePaneId: nextLayout.id,
      };
    });
  },

  setTransactionMode: async (connectionId, mode) => {
    try {
      await api.setTransactionMode(connectionId, mode);
      set((s) => ({
        transactionModes: { ...s.transactionModes, [connectionId]: mode },
        statusMessage: `Transaction mode set to ${mode}`,
      }));
    } catch (err) {
      set({ statusMessage: `Failed to set transaction mode: ${String(err)}` });
    }
  },

  toggleReadOnly: (connectionId) => {
    set((s) => ({
      readOnlyMap: {
        ...s.readOnlyMap,
        [connectionId]: !s.readOnlyMap[connectionId],
      },
    }));
  },

  setModal: (modal, open) => {
    set((s) => ({
      modals: { ...s.modals, [modal]: open },
      ...(modal === "newConnection" && !open ? { editingConnection: null } : {}),
    }));
  },

  setStatusMessage: (msg) => set({ statusMessage: msg }),

  setZoomLevel: (level) => {
    const next = clampZoom(level);
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
    set({
      zoomLevel: next,
      statusMessage: `Zoom: ${Math.round(next * 100)}%`,
    });
  },

  zoomIn: () => {
    get().setZoomLevel(get().zoomLevel + ZOOM_STEP);
  },

  zoomOut: () => {
    get().setZoomLevel(get().zoomLevel - ZOOM_STEP);
  },

  resetZoom: () => {
    get().setZoomLevel(1);
  },

  setTheme: (themeId) => {
    const { customThemes } = get();
    const resolved = applyThemeToDocument(themeId, customThemes);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // ignore storage errors
    }
    set({
      themeId,
      statusMessage: `Theme switched to ${themeId === "system" ? `System (${resolved.name})` : resolved.name}`,
    });
  },

  addCustomTheme: (theme) => {
    const nextCustom = [
      ...get().customThemes.filter((t) => t.id !== theme.id),
      theme,
    ];
    try {
      localStorage.setItem(
        CUSTOM_THEMES_STORAGE_KEY,
        JSON.stringify(nextCustom)
      );
      localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    } catch {
      // ignore storage errors
    }
    applyThemeToDocument(theme.id, nextCustom);
    set({
      customThemes: nextCustom,
      themeId: theme.id,
      statusMessage: `Imported & applied theme: ${theme.name}`,
    });
  },

  removeCustomTheme: (themeId) => {
    const nextCustom = get().customThemes.filter((t) => t.id !== themeId);
    const nextThemeId =
      get().themeId === themeId ? "ferrolensdb-dark" : get().themeId;
    try {
      localStorage.setItem(
        CUSTOM_THEMES_STORAGE_KEY,
        JSON.stringify(nextCustom)
      );
      localStorage.setItem(THEME_STORAGE_KEY, nextThemeId);
    } catch {
      // ignore storage errors
    }
    applyThemeToDocument(nextThemeId, nextCustom);
    set({
      customThemes: nextCustom,
      themeId: nextThemeId,
      statusMessage: `Removed custom theme`,
    });
  },
}));
