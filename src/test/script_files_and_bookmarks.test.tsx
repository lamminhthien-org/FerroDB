import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultScriptFileName } from "../utils/scriptFiles";
import { useAppStore } from "../store/useAppStore";
import { SqlEditorTab } from "../components/editors/SqlEditorTab";
import { DataGridTab } from "../components/editors/DataGridTab";
import { LeftSidebar } from "../components/layout/LeftSidebar";
import type { ConnectionConfig, SchemaMetadata } from "../types";

const mockOpenDialog = vi.fn();
const mockSaveDialog = vi.fn();

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: (...args: unknown[]) => mockOpenDialog(...args),
  save: (...args: unknown[]) => mockSaveDialog(...args),
}));

vi.mock("@monaco-editor/react", () => ({
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (val: string | undefined) => void;
  }) => (
    <textarea
      data-testid="monaco-sql-editor"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

const mockSaveTmpScriptFile = vi.fn();
const mockWriteScriptFile = vi.fn();
const mockReadScriptFile = vi.fn();
const mockListScriptBookmarks = vi.fn();
const mockSaveScriptBookmark = vi.fn();
const mockDeleteScriptBookmark = vi.fn();
const mockRevealInFileManager = vi.fn();
const mockGetSchemaMetadata = vi.fn();
const mockQueryTableData = vi.fn();

vi.mock("../api/tauri", () => ({
  api: {
    listConnections: vi.fn().mockResolvedValue([]),
    getSchemaMetadata: (...args: unknown[]) => mockGetSchemaMetadata(...args),
    queryTableData: (...args: unknown[]) => mockQueryTableData(...args),
    saveTmpScriptFile: (...args: unknown[]) => mockSaveTmpScriptFile(...args),
    writeScriptFile: (...args: unknown[]) => mockWriteScriptFile(...args),
    readScriptFile: (...args: unknown[]) => mockReadScriptFile(...args),
    listScriptBookmarks: (...args: unknown[]) => mockListScriptBookmarks(...args),
    saveScriptBookmark: (...args: unknown[]) => mockSaveScriptBookmark(...args),
    deleteScriptBookmark: (...args: unknown[]) => mockDeleteScriptBookmark(...args),
    revealInFileManager: (...args: unknown[]) => mockRevealInFileManager(...args),
  },
}));

const sampleConn: ConnectionConfig = {
  id: "conn-1",
  name: "Stage PG",
  folder: "",
  engine: "postgres",
  driverId: "postgres",
  host: "db.stage.local",
  port: 5432,
  database: "analytics",
  savePassword: true,
};

const sampleSchema: SchemaMetadata = {
  connectionId: "conn-1",
  engine: "postgres",
  databaseName: "analytics",
  tables: ["events"],
  views: [],
  indexes: [],
  sequences: [],
  triggers: [],
  dataTypes: [],
  extensions: [],
  schemas: [
    {
      name: "public",
      tables: ["events"],
      foreignTables: [],
      views: [],
      materializedViews: [],
      indexes: [],
      functions: [],
      sequences: [],
      triggers: [],
      dataTypes: [],
      aggregateFunctions: [],
    },
  ],
};

describe("SQL script tmp files, save/save-as/open, and Scripts tree bookmarks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSchemaMetadata.mockResolvedValue(sampleSchema);
    mockSaveTmpScriptFile.mockImplementation(
      async (fileName: string) => `/tmp/.db-client/tmp-scripts/${fileName}`
    );
    mockWriteScriptFile.mockImplementation(async (path: string) => path);
    mockReadScriptFile.mockResolvedValue("SELECT * FROM events;");
    mockListScriptBookmarks.mockResolvedValue([]);
    mockSaveScriptBookmark.mockImplementation(async (bm) => ({
      ...bm,
      id: bm.id || "bm-1",
      createdAt: bm.createdAt || "2026-12-25T14:54:41.000Z",
    }));
    mockDeleteScriptBookmark.mockResolvedValue(undefined);
    mockRevealInFileManager.mockResolvedValue(undefined);

    useAppStore.setState({
      connections: [sampleConn],
      folders: [],
      activeConnectionId: "conn-1",
      connectedIds: ["conn-1"],
      connectingIds: [],
      connectionErrors: {},
      schemas: { "conn-1": sampleSchema },
      tableMetadataCache: {},
      scriptBookmarks: [],
      tabs: [],
      layout: {
        type: "leaf",
        id: "pane-main",
        tabIds: [],
        activeTabId: null,
      },
      activePaneId: "pane-main",
      statusMessage: null,
    });
  });

  it("formats default tmp script filename as db_host_db_name_date_time using browser local time", () => {
    const fixedLocalDate = new Date(2026, 11, 25, 21, 5, 9);
    const name = buildDefaultScriptFileName({
      host: "db.stage.local",
      databaseName: "analytics",
      now: fixedLocalDate,
    });
    expect(name).toBe("db.stage.local_analytics_2026-12-25_21-05-09.sql");

    const sqliteName = buildDefaultScriptFileName({
      host: undefined,
      databaseName: "/Users/me/data/app.sqlite",
      now: fixedLocalDate,
    });
    expect(sqliteName).toBe("local_app.sqlite_2026-12-25_21-05-09.sql");
  });

  it("auto-saves new SQL scripts to a tmp file with host_db_datetime filename", async () => {
    useAppStore.getState().openSqlTab("conn-1", "SELECT 1;");

    const tab = useAppStore.getState().tabs[0];
    expect(tab).toBeDefined();
    expect(tab.isTempFile).toBe(true);
    expect(tab.title).toMatch(
      /^db\.stage\.local_analytics_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.sql$/
    );

    await waitFor(() => {
      expect(mockSaveTmpScriptFile).toHaveBeenCalledWith(tab.title, "SELECT 1;");
      expect(useAppStore.getState().tabs[0].filePath).toBe(
        `/tmp/.db-client/tmp-scripts/${tab.title}`
      );
    });
  });

  it("supports Save, Save As, Open SQL File, and Bookmark buttons in SqlEditorTab", async () => {
    const user = userEvent.setup();
    useAppStore.getState().openSqlTab("conn-1", "SELECT 42;");

    await waitFor(() => {
      expect(useAppStore.getState().tabs[0].filePath).toBeTruthy();
    });

    const initialTab = useAppStore.getState().tabs[0];
    const { rerender } = render(<SqlEditorTab tab={initialTab} />);

    // Edit SQL and click Save
    const editor = screen.getByTestId("monaco-sql-editor");
    await user.clear(editor);
    await user.type(editor, "SELECT 99;");

    await user.click(screen.getByTitle(/Save Script \(Cmd\/Ctrl\+S\)/i));
    await waitFor(() => {
      expect(mockWriteScriptFile).toHaveBeenCalledWith(
        initialTab.filePath,
        "SELECT 99;"
      );
      expect(mockSaveScriptBookmark).toHaveBeenCalledWith(
        expect.objectContaining({
          name: initialTab.title,
          filePath: initialTab.filePath,
          connectionId: "conn-1",
          databaseName: "analytics",
        })
      );
      expect(useAppStore.getState().scriptBookmarks).toHaveLength(1);
    });

    // Click Save As -> updates the script bookmark to the new file path & name
    mockSaveDialog.mockResolvedValue("/Users/me/scripts/my_query.sql");
    await user.click(screen.getByTitle(/Save Script As/i));
    await waitFor(() => {
      expect(mockWriteScriptFile).toHaveBeenCalledWith(
        "/Users/me/scripts/my_query.sql",
        "SELECT 99;"
      );
      const updated = useAppStore.getState().tabs[0];
      expect(updated.title).toBe("my_query.sql");
      expect(updated.filePath).toBe("/Users/me/scripts/my_query.sql");
      expect(updated.isTempFile).toBe(false);
      expect(useAppStore.getState().scriptBookmarks).toHaveLength(1);
      expect(useAppStore.getState().scriptBookmarks[0]).toMatchObject({
        name: "my_query.sql",
        filePath: "/Users/me/scripts/my_query.sql",
        connectionId: "conn-1",
        databaseName: "analytics",
      });
    });

    // Re-render with updated tab: already bookmarked from Save/Save As; clicking removes, clicking again re-bookmarks
    rerender(<SqlEditorTab tab={useAppStore.getState().tabs[0]} />);
    await user.click(screen.getByTitle(/Bookmarked in Scripts folder/i));
    await waitFor(() => {
      expect(mockDeleteScriptBookmark).toHaveBeenCalledWith("bm-1");
      expect(useAppStore.getState().scriptBookmarks).toHaveLength(0);
    });

    rerender(<SqlEditorTab tab={useAppStore.getState().tabs[0]} />);
    await user.click(screen.getByTitle(/Bookmark script to Scripts folder/i));
    await waitFor(() => {
      expect(useAppStore.getState().scriptBookmarks).toHaveLength(1);
      expect(useAppStore.getState().scriptBookmarks[0]).toMatchObject({
        name: "my_query.sql",
        filePath: "/Users/me/scripts/my_query.sql",
        connectionId: "conn-1",
        databaseName: "analytics",
      });
    });

    // Click Open SQL File
    mockOpenDialog.mockResolvedValue("/Users/me/scripts/opened.sql");
    mockReadScriptFile.mockResolvedValue("SELECT * FROM opened_table;");
    await user.click(screen.getByTitle(/Open SQL File/i));
    await waitFor(() => {
      const openedTab = useAppStore
        .getState()
        .tabs.find((t) => t.filePath === "/Users/me/scripts/opened.sql");
      expect(openedTab).toBeDefined();
      expect(openedTab?.title).toBe("opened.sql");
      expect(openedTab?.sqlContent).toBe("SELECT * FROM opened_table;");
      expect(openedTab?.isTempFile).toBe(false);
    });
  });

  it("shows bookmarked scripts inside the Scripts folder of the database tree in LeftSidebar", async () => {
    const user = userEvent.setup();
    useAppStore.setState({
      scriptBookmarks: [
        {
          id: "bm-1",
          name: "daily_report.sql",
          filePath: "/Users/me/scripts/daily_report.sql",
          connectionId: "conn-1",
          databaseName: "analytics",
          createdAt: "2026-12-25T14:54:41.000Z",
        },
      ],
    });

    render(<LeftSidebar />);

    // Double-click connection to expand database tree
    await user.dblClick(screen.getByText("Stage PG"));

    // Expand Scripts folder under the database tree
    const scriptsBranch = await screen.findByText("Scripts");
    await user.click(scriptsBranch);

    // Bookmarked script appears and opens when clicked
    const bookmarkItem = await screen.findByText("daily_report.sql");
    await user.click(bookmarkItem);

    await waitFor(() => {
      expect(mockReadScriptFile).toHaveBeenCalledWith(
        "/Users/me/scripts/daily_report.sql"
      );
      const tab = useAppStore
        .getState()
        .tabs.find((t) => t.filePath === "/Users/me/scripts/daily_report.sql");
      expect(tab).toBeDefined();
      expect(tab?.title).toBe("daily_report.sql");
    });

    // Right-click bookmarked script -> Open in Finder
    fireEvent.contextMenu(bookmarkItem);
    const openInFinderItem = await screen.findByText("Open in Finder");
    await user.click(openInFinderItem);
    await waitFor(() => {
      expect(mockRevealInFileManager).toHaveBeenCalledWith(
        "/Users/me/scripts/daily_report.sql"
      );
    });

    // Right-click bookmarked script -> Save as File...
    mockSaveDialog.mockResolvedValue("/Users/me/exports/daily_report_v2.sql");
    fireEvent.contextMenu(bookmarkItem);
    const saveAsFileItem = await screen.findByText("Save as File...");
    await user.click(saveAsFileItem);
    await waitFor(() => {
      expect(mockWriteScriptFile).toHaveBeenCalledWith(
        "/Users/me/exports/daily_report_v2.sql",
        "SELECT * FROM events;"
      );
      expect(useAppStore.getState().scriptBookmarks[0]).toMatchObject({
        id: "bm-1",
        name: "daily_report_v2.sql",
        filePath: "/Users/me/exports/daily_report_v2.sql",
      });
      const updatedTab = useAppStore
        .getState()
        .tabs.find((t) => t.filePath === "/Users/me/exports/daily_report_v2.sql");
      expect(updatedTab).toBeDefined();
      expect(updatedTab?.title).toBe("daily_report_v2.sql");
    });

    // Click Import Script File button on Scripts folder -> adds bookmark to Scripts
    mockOpenDialog.mockResolvedValue(["/Users/me/scripts/imported_migration.sql"]);
    mockSaveScriptBookmark.mockResolvedValueOnce({
      id: "bm-2",
      name: "imported_migration.sql",
      filePath: "/Users/me/scripts/imported_migration.sql",
      connectionId: "conn-1",
      databaseName: "analytics",
      createdAt: "2026-12-25T15:00:00.000Z",
    });
    await user.click(screen.getByTitle("Import Script File to Bookmarks"));
    await waitFor(() => {
      expect(useAppStore.getState().scriptBookmarks).toHaveLength(2);
      expect(
        useAppStore
          .getState()
          .scriptBookmarks.some(
            (b) =>
              b.name === "imported_migration.sql" &&
              b.filePath === "/Users/me/scripts/imported_migration.sql"
          )
      ).toBe(true);
    });
    expect(await screen.findByText("imported_migration.sql")).toBeInTheDocument();
  });

  it("opens the displayed query from DataGridTab Show SQL as a new script file", async () => {
    const user = userEvent.setup();
    mockQueryTableData.mockResolvedValue({
      columns: [{ name: "id", dataType: "integer", isPrimaryKey: true }],
      rows: [[1]],
      rowCount: 1,
      durationMs: 4,
      sql: 'SELECT * FROM "events" LIMIT 50 OFFSET 0',
      hasMore: false,
      totalCount: 1,
    });

    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="events"
        metadata={null}
      />
    );

    // Wait for initial data query to load
    await waitFor(() => {
      expect(mockQueryTableData).toHaveBeenCalled();
    });

    // Click "Show SQL"
    await user.click(screen.getByTitle("Show current SQL"));

    // Click "Open as Script"
    await user.click(screen.getByTitle("Open query as new SQL script file"));

    await waitFor(() => {
      const tab = useAppStore.getState().tabs[0];
      expect(tab).toBeDefined();
      expect(tab.type).toBe("sql");
      expect(tab.sqlContent).toBe('SELECT * FROM "events" LIMIT 50 OFFSET 0');
      expect(tab.isTempFile).toBe(true);
      expect(mockSaveTmpScriptFile).toHaveBeenCalledWith(
        tab.title,
        'SELECT * FROM "events" LIMIT 50 OFFSET 0'
      );
    });
  });
});
