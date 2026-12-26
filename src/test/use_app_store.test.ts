import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionConfig, SchemaMetadata, ScriptBookmark, TableMetadata } from "../types";
import type { ThemeDefinition } from "../themes/themeCatalog";
import { BUILTIN_THEMES } from "../themes/themeCatalog";

const { apiMock, scriptFilesMock } = vi.hoisted(() => ({
  apiMock: {
    listConnections: vi.fn(),
    saveConnection: vi.fn(),
    deleteConnection: vi.fn(),
    connectDb: vi.fn(),
    disconnectDb: vi.fn(),
    switchDatabase: vi.fn(),
    getSchemaMetadata: vi.fn(),
    getTableMetadata: vi.fn(),
    setTransactionMode: vi.fn(),
    listScriptBookmarks: vi.fn(),
    saveScriptBookmark: vi.fn(),
    deleteScriptBookmark: vi.fn(),
    saveTmpScriptFile: vi.fn(),
    writeScriptFile: vi.fn(),
    readScriptFile: vi.fn(),
    revealInFileManager: vi.fn(),
  },
  scriptFilesMock: {
    buildDefaultScriptFileName: vi.fn(() => "local_db_2026-01-01_00-00-00.sql"),
    getBaseFileName: vi.fn((p: string) => p.split("/").pop() || p),
    pickOpenSqlFile: vi.fn(),
    pickSaveAsSqlFile: vi.fn(),
    pickScriptFilesToImport: vi.fn(),
  },
}));

vi.mock("../api/tauri", () => ({ api: apiMock }));
vi.mock("../utils/scriptFiles", () => scriptFilesMock);

import { useAppStore } from "../store/useAppStore";

const pgConn: ConnectionConfig = {
  id: "conn-pg",
  name: "Local PG",
  folder: "Local",
  engine: "postgres",
  driverId: "postgres",
  host: "localhost",
  port: 5432,
  database: "appdb",
  username: "postgres",
  savePassword: true,
};

const sqliteConn: ConnectionConfig = {
  id: "conn-sq",
  name: "Local SQLite",
  folder: "",
  engine: "sqlite",
  driverId: "sqlite",
  database: "/tmp/test.db",
  savePassword: false,
};

const pgSchema: SchemaMetadata = {
  connectionId: "conn-pg",
  engine: "postgres",
  databaseName: "appdb",
  databases: ["appdb", "analytics"],
  tables: ["users"],
  views: [],
  sequences: [],
  indexes: [],
  triggers: [],
  dataTypes: [],
  extensions: [],
  schemas: [
    {
      name: "public",
      tables: ["users"],
      foreignTables: [],
      views: [],
      materializedViews: [],
      indexes: [],
      functions: [],
      triggers: [],
      sequences: [],
      dataTypes: [],
      aggregateFunctions: [],
    },
  ],
};

const tableMeta: TableMetadata = {
  name: "users",
  tableType: "BASE TABLE",
  columns: [],
  keys: [],
  foreignKeys: [],
  references: [],
  indexes: [],
  triggers: [],
  ddl: "CREATE TABLE users (id INT);",
};

function resetStore() {
  localStorage.clear();
  useAppStore.setState({
    connections: [],
    folders: [],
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
    tabs: [],
    layout: { type: "leaf", id: "pane-main", tabIds: [], activeTabId: null },
    activePaneId: "pane-main",
    transactionModes: {},
    readOnlyMap: {},
    scriptBookmarks: [],
    modals: {
      newConnection: false,
      driverManager: false,
      transactionLog: false,
      globalSearch: false,
      themePicker: false,
      about: false,
    },
    statusMessage: null,
    zoomLevel: 1,
    themeId: "ferrolensdb-dark",
    customThemes: [],
  });
}

describe("store/useAppStore comprehensive unit tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.saveTmpScriptFile.mockResolvedValue("/tmp/auto.sql");
    apiMock.saveScriptBookmark.mockImplementation(async (b: ScriptBookmark) => ({
      ...b,
      id: b.id || "bm-auto",
    }));
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads connections, manages folders, and moves connections between folders", async () => {
    apiMock.listConnections.mockResolvedValueOnce([pgConn, sqliteConn]);
    apiMock.saveConnection.mockImplementation(async (c: ConnectionConfig) => c);

    await useAppStore.getState().loadConnections();
    expect(useAppStore.getState().connections).toHaveLength(2);
    expect(useAppStore.getState().folders).toContain("Local");

    // loadConnections error handling
    apiMock.listConnections.mockRejectedValueOnce(new Error("disk error"));
    await useAppStore.getState().loadConnections();
    expect(useAppStore.getState().statusMessage).toContain("Failed to load connections");

    // createFolder: empty, new, duplicate
    expect(useAppStore.getState().createFolder("   ")).toBe(false);
    expect(useAppStore.getState().createFolder("Production")).toBe(true);
    expect(useAppStore.getState().createFolder("production")).toBe(false);

    // renameFolder: invalid, no-op, conflict, valid
    expect(await useAppStore.getState().renameFolder("Local", "")).toBe(false);
    expect(await useAppStore.getState().renameFolder("Local", "Local")).toBe(false);
    expect(await useAppStore.getState().renameFolder("Local", "Production")).toBe(false);
    expect(await useAppStore.getState().renameFolder("Local", "Dev")).toBe(true);
    expect(useAppStore.getState().folders).toContain("Dev");
    expect(useAppStore.getState().connections.find((c) => c.id === "conn-pg")?.folder).toBe("Dev");

    // moveConnectionToFolder (missing & valid)
    await useAppStore.getState().moveConnectionToFolder("missing", "Production");
    await useAppStore.getState().moveConnectionToFolder("conn-sq", "Production");
    expect(useAppStore.getState().connections.find((c) => c.id === "conn-sq")?.folder).toBe(
      "Production"
    );

    // deleteFolder resets connection folder to ""
    await useAppStore.getState().deleteFolder("Production");
    expect(useAppStore.getState().folders).not.toContain("Production");
    expect(useAppStore.getState().connections.find((c) => c.id === "conn-sq")?.folder).toBe("");
  });

  it("connects, switches databases, refreshes schemas, loads table metadata, disconnects, and deletes connections", async () => {
    useAppStore.setState({ connections: [pgConn, sqliteConn] });
    apiMock.connectDb.mockResolvedValueOnce(pgSchema);
    apiMock.getTableMetadata.mockResolvedValue(tableMeta);
    apiMock.getSchemaMetadata.mockResolvedValue(pgSchema);
    apiMock.switchDatabase.mockResolvedValueOnce({ ...pgSchema, databaseName: "analytics" });
    apiMock.saveConnection.mockImplementation(async (c: ConnectionConfig) => c);
    apiMock.disconnectDb.mockResolvedValue(undefined);
    apiMock.deleteConnection.mockResolvedValue(undefined);

    // Connect success
    expect(await useAppStore.getState().connect("conn-pg")).toBe(true);
    expect(useAppStore.getState().connectedIds).toContain("conn-pg");
    expect(useAppStore.getState().activeConnectionId).toBeTruthy();

    // Connect failure shows error popup
    apiMock.connectDb.mockRejectedValueOnce("connection refused");
    expect(await useAppStore.getState().connect("conn-sq")).toBe(false);
    expect(useAppStore.getState().connectionErrors["conn-sq"]).toContain("connection refused");
    expect(useAppStore.getState().connectionErrorPopup?.connectionId).toBe("conn-sq");

    // loadTableMetadata: fresh, cached, force, and error
    expect(await useAppStore.getState().loadTableMetadata("conn-pg", "users")).toEqual(tableMeta);
    expect(apiMock.getTableMetadata).toHaveBeenCalledTimes(1);
    expect(await useAppStore.getState().loadTableMetadata("conn-pg", "users")).toEqual(tableMeta);
    expect(apiMock.getTableMetadata).toHaveBeenCalledTimes(1);
    expect(await useAppStore.getState().loadTableMetadata("conn-pg", "users", true)).toEqual(
      tableMeta
    );
    expect(apiMock.getTableMetadata).toHaveBeenCalledTimes(2);

    apiMock.getTableMetadata.mockRejectedValueOnce(new Error("no such table"));
    expect(await useAppStore.getState().loadTableMetadata("conn-pg", "bad_tbl")).toBeNull();

    // refreshSchema success & failure
    await useAppStore.getState().refreshSchema("conn-pg");
    apiMock.getSchemaMetadata.mockRejectedValueOnce(new Error("timeout"));
    await useAppStore.getState().refreshSchema("conn-pg");
    expect(useAppStore.getState().statusMessage).toContain("Schema refresh failed");

    // switchDatabase success & failure
    expect(await useAppStore.getState().switchDatabase("conn-pg", "analytics")).toBe(true);
    expect(
      useAppStore.getState().schemas["conn-pg::analytics"]?.databaseName ??
        useAppStore.getState().schemas["conn-pg"]?.databaseName
    ).toBeTruthy();
    apiMock.switchDatabase.mockRejectedValueOnce(new Error("denied"));
    expect(await useAppStore.getState().switchDatabase("conn-pg", "secret")).toBe(false);

    // disconnect & deleteConnection
    useAppStore.getState().openTableTab("conn-pg", "users");
    await useAppStore.getState().disconnect("conn-pg");
    expect(useAppStore.getState().connectedIds).not.toContain("conn-pg");

    await useAppStore.getState().deleteConnection("conn-pg");
    expect(useAppStore.getState().connections.some((c) => c.id === "conn-pg")).toBe(false);
    expect(useAppStore.getState().tabs).toHaveLength(0);
  });

  it("opens and closes all modals, and cascades closeActiveModalOrTab", () => {
    const s = useAppStore.getState();
    s.setActiveConnectionId("conn-pg");
    expect(useAppStore.getState().activeConnectionId).toBe("conn-pg");

    s.openNewConnectionModal("Dev");
    expect(useAppStore.getState().modals.newConnection).toBe(true);
    expect(useAppStore.getState().newConnectionDefaultFolder).toBe("Dev");

    s.openEditConnectionModal(pgConn);
    expect(useAppStore.getState().editingConnection?.id).toBe("conn-pg");

    s.openInstallExtensionsModal("conn-pg");
    s.openCreateRoleModal("conn-pg");
    s.openCreateTablespaceModal("conn-pg");
    s.openCreateEventTriggerModal("conn-pg");
    s.openCreateFunctionModal("conn-pg", "public");
    s.openCreateTriggerModal("conn-pg", "users", "public");
    s.openCreateViewModal("conn-pg", "public", "v_users");
    s.openCreatePublicationModal("conn-pg");
    s.openCreateSubscriptionModal("conn-pg", null);
    s.showConnectionErrorPopup("conn-pg", "Local PG", "err");
    s.setModal("driverManager", true);
    s.setModal("transactionLog", true);
    s.setModal("globalSearch", true);
    s.setModal("themePicker", true);
    s.setModal("about", true);

    // Open a tab too so the final closeActiveModalOrTab closes it
    useAppStore.setState({ connections: [pgConn], schemas: { "conn-pg": pgSchema } });
    s.openSqlTab("conn-pg", "SELECT 1;");

    // Repeatedly invoke closeActiveModalOrTab to walk down every modal priority branch
    for (let i = 0; i < 18; i++) {
      useAppStore.getState().closeActiveModalOrTab();
    }
    expect(useAppStore.getState().connectionErrorPopup).toBeNull();
    expect(useAppStore.getState().modals.about).toBe(false);
    expect(useAppStore.getState().modals.newConnection).toBe(false);
    expect(useAppStore.getState().tabs).toHaveLength(0);

    // Direct close helpers
    s.openInstallExtensionsModal("conn-pg");
    s.closeInstallExtensionsModal();
    s.openCreateRoleModal("conn-pg");
    s.closeCreateRoleModal();
    s.openCreateTablespaceModal("conn-pg");
    s.closeCreateTablespaceModal();
    s.openCreateEventTriggerModal("conn-pg");
    s.closeCreateEventTriggerModal();
    s.openCreateFunctionModal("conn-pg");
    s.closeCreateFunctionModal();
    s.openCreateTriggerModal("conn-pg");
    s.closeCreateTriggerModal();
    s.openCreateViewModal("conn-pg");
    s.closeCreateViewModal();
    s.openCreatePublicationModal("conn-pg");
    s.closeCreatePublicationModal();
    s.openCreateSubscriptionModal("conn-pg");
    s.closeCreateSubscriptionModal();
    s.showConnectionErrorPopup("conn-pg", "Local PG", "err");
    s.dismissConnectionErrorPopup();
    expect(useAppStore.getState().connectionErrorPopup).toBeNull();
  });

  it("manages all tab types, tab context, split panes, drag-drop, resize, and collapse", () => {
    useAppStore.setState({
      connections: [pgConn],
      schemas: { "conn-pg": pgSchema },
      connectedIds: ["conn-pg"],
    });
    const s = useAppStore.getState();

    // Open table tab (new + reuse existing)
    s.openTableTab("conn-pg", "public.users", undefined, { subTab: "properties" });
    s.openTableTab("conn-pg", "public.users", undefined, { subTab: "diagram" });
    expect(useAppStore.getState().tabs).toHaveLength(1);

    // Open extensions, database, and role tabs (new + reuse)
    s.openExtensionsTab("conn-pg");
    s.openExtensionsTab("conn-pg");
    s.openDatabaseTab("conn-pg", "roles");
    s.openDatabaseTab("conn-pg", "roles");
    s.openRoleTab("conn-pg", "postgres");
    s.openRoleTab("conn-pg", "postgres");

    // Open SQL tab and update its context & fields
    s.openSqlTab("conn-pg", "SELECT 1;", "My Query");
    const sqlTabId = useAppStore.getState().tabs.find((t) => t.type === "sql")!.id;
    s.updateTab(sqlTabId, { title: "Renamed Query" });
    s.setSqlTabContext(sqlTabId, "conn-pg", "public");
    expect(useAppStore.getState().tabs.find((t) => t.id === sqlTabId)?.title).toBe(
      "Renamed Query"
    );

    // Split pane, resize, dropTabOnPane (center + right), setActivePane, setActiveTab, collapseSplits
    s.splitPane("horizontal");
    const layout = useAppStore.getState().layout;
    expect(layout.type).toBe("split");
    if (layout.type === "split") {
      s.resizeSplit(layout.id, 0.4);
      const secondId = layout.second.type === "leaf" ? layout.second.id : "pane-main";
      s.setActivePane(secondId);
      s.dropTabOnPane(sqlTabId, secondId, "center");
      s.dropTabOnPane(sqlTabId, "pane-main", "right");
      s.setActiveTab(sqlTabId);
    }

    s.collapseSplits();
    expect(useAppStore.getState().layout.type).toBe("leaf");

    // Close tab
    s.closeTab(sqlTabId);
    expect(useAppStore.getState().tabs.some((t) => t.id === sqlTabId)).toBe(false);
  });

  it("handles SQL script files, tmp saving, save-as, bookmarks, import, and reveal", async () => {
    useAppStore.setState({
      connections: [pgConn],
      schemas: { "conn-pg": pgSchema },
    });

    const bm: ScriptBookmark = {
      id: "bm-1",
      name: "report.sql",
      filePath: "/tmp/report.sql",
      connectionId: "conn-pg",
      databaseName: "appdb",
      createdAt: "2026-01-01",
    };

    apiMock.listScriptBookmarks.mockResolvedValueOnce([bm]);
    await useAppStore.getState().loadScriptBookmarks();
    expect(useAppStore.getState().scriptBookmarks).toHaveLength(1);

    apiMock.listScriptBookmarks.mockRejectedValueOnce(new Error("read fail"));
    await useAppStore.getState().loadScriptBookmarks();

    // openSqlFileFromDisk: cancelled & picked
    scriptFilesMock.pickOpenSqlFile.mockResolvedValueOnce(null);
    await useAppStore.getState().openSqlFileFromDisk("conn-pg");
    scriptFilesMock.pickOpenSqlFile.mockResolvedValueOnce({
      filePath: "/tmp/opened.sql",
      fileName: "opened.sql",
      content: "SELECT 1;",
    });
    await useAppStore.getState().openSqlFileFromDisk("conn-pg");
    expect(useAppStore.getState().tabs.some((t) => t.filePath === "/tmp/opened.sql")).toBe(true);

    // openBookmarkedScript: fresh + already open + error
    apiMock.readScriptFile.mockResolvedValueOnce("SELECT 2;");
    await useAppStore.getState().openBookmarkedScript(bm);
    await useAppStore.getState().openBookmarkedScript(bm); // focuses existing
    apiMock.readScriptFile.mockRejectedValueOnce(new Error("missing"));
    await useAppStore.getState().openBookmarkedScript({ ...bm, id: "bm-2", filePath: "/no.sql" });
    expect(useAppStore.getState().statusMessage).toContain("Failed to open bookmarked script");

    // saveSqlTab: tmp path vs existing path vs missing tab
    useAppStore.getState().openSqlTab("conn-pg", "SELECT 9;");
    const sqlTabs = useAppStore.getState().tabs.filter((t) => t.type === "sql");
    const sqlId = sqlTabs[sqlTabs.length - 1].id;
    apiMock.saveTmpScriptFile.mockResolvedValue("/tmp/tmp_q.sql");
    apiMock.writeScriptFile.mockResolvedValue("/tmp/tmp_q.sql");
    expect(await useAppStore.getState().saveSqlTab(sqlId)).toBeTruthy();
    expect(await useAppStore.getState().saveSqlTab(sqlId, "SELECT 10;")).toBeTruthy();
    expect(await useAppStore.getState().saveSqlTab("missing-tab")).toBeNull();

    // saveSqlTabAs: cancelled & saved
    scriptFilesMock.pickSaveAsSqlFile.mockResolvedValueOnce(null);
    expect(await useAppStore.getState().saveSqlTabAs(sqlId)).toBeNull();
    scriptFilesMock.pickSaveAsSqlFile.mockResolvedValueOnce({
      filePath: "/tmp/saved_as.sql",
      fileName: "saved_as.sql",
    });
    expect(await useAppStore.getState().saveSqlTabAs(sqlId, "SELECT 11;")).toBe(
      "/tmp/saved_as.sql"
    );

    // saveBookmarkedScriptAs & revealScriptInFinder
    apiMock.readScriptFile.mockResolvedValueOnce("SELECT 2;");
    scriptFilesMock.pickSaveAsSqlFile.mockResolvedValueOnce({
      filePath: "/tmp/report_copy.sql",
      fileName: "report_copy.sql",
    });
    apiMock.saveScriptBookmark.mockImplementation(async (b: ScriptBookmark) => b);
    expect(await useAppStore.getState().saveBookmarkedScriptAs(bm)).toBe("/tmp/report_copy.sql");

    apiMock.revealInFileManager.mockResolvedValueOnce(undefined);
    await useAppStore.getState().revealScriptInFinder(bm);
    apiMock.revealInFileManager.mockRejectedValueOnce(new Error("no finder"));
    await useAppStore.getState().revealScriptInFinder(bm);

    // importScriptFilesToBookmark & bookmarkSqlScript & removeScriptBookmark
    scriptFilesMock.pickScriptFilesToImport.mockResolvedValueOnce([
      { filePath: "/tmp/imp1.sql", fileName: "imp1.sql" },
    ]);
    await useAppStore.getState().importScriptFilesToBookmark("conn-pg", "appdb");

    await useAppStore.getState().bookmarkSqlScript({
      filePath: "/tmp/saved_as.sql",
      name: "saved_as.sql",
      connectionId: "conn-pg",
      databaseName: "appdb",
    });

    apiMock.deleteScriptBookmark.mockResolvedValueOnce(undefined);
    await useAppStore.getState().removeScriptBookmark("bm-1");
    expect(useAppStore.getState().scriptBookmarks.some((b) => b.id === "bm-1")).toBe(false);
  });

  it("handles transaction mode, readOnly toggle, zoom, statusMessage, and themes", async () => {
    apiMock.setTransactionMode.mockResolvedValueOnce(undefined);
    await useAppStore.getState().setTransactionMode("conn-pg", "manual");
    expect(useAppStore.getState().transactionModes["conn-pg"]).toBe("manual");

    apiMock.setTransactionMode.mockRejectedValueOnce(new Error("tx fail"));
    await useAppStore.getState().setTransactionMode("conn-pg", "auto");
    expect(useAppStore.getState().statusMessage).toContain("Failed to set transaction mode");

    useAppStore.getState().toggleReadOnly("conn-pg");
    expect(useAppStore.getState().readOnlyMap["conn-pg"]).toBe(true);
    useAppStore.getState().toggleReadOnly("conn-pg");
    expect(useAppStore.getState().readOnlyMap["conn-pg"]).toBe(false);

    useAppStore.getState().setStatusMessage("Ready");
    expect(useAppStore.getState().statusMessage).toBe("Ready");

    // Zoom controls with clamping
    useAppStore.getState().setZoomLevel(5);
    expect(useAppStore.getState().zoomLevel).toBeLessThanOrEqual(2);
    useAppStore.getState().setZoomLevel(0.1);
    expect(useAppStore.getState().zoomLevel).toBeGreaterThanOrEqual(0.5);
    useAppStore.getState().resetZoom();
    expect(useAppStore.getState().zoomLevel).toBe(1);
    useAppStore.getState().zoomIn();
    expect(useAppStore.getState().zoomLevel).toBeGreaterThan(1);
    useAppStore.getState().zoomOut();
    expect(useAppStore.getState().zoomLevel).toBe(1);

    // Themes: setTheme, addCustomTheme (new + update), removeCustomTheme (active fallback)
    const custom: ThemeDefinition = {
      ...BUILTIN_THEMES[1],
      id: "custom-1",
      name: "Custom One",
      category: "custom",
    };
    useAppStore.getState().addCustomTheme(custom);
    useAppStore.getState().addCustomTheme({ ...custom, name: "Custom Updated" });
    expect(useAppStore.getState().themeId).toBe("custom-1");
    useAppStore.getState().setTheme("ferrolensdb-dark");
    expect(useAppStore.getState().themeId).toBe("ferrolensdb-dark");
    useAppStore.getState().setTheme("custom-1");
    useAppStore.getState().removeCustomTheme("custom-1");
    expect(useAppStore.getState().themeId).toBe("ferrolensdb-dark");
    expect(useAppStore.getState().customThemes).toHaveLength(0);
  });
});
