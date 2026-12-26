import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SqlEditorTab } from "../components/editors/SqlEditorTab";
import { DataGridTab } from "../components/editors/DataGridTab";
import { TablePropertiesTab } from "../components/editors/TablePropertiesTab";
import { DatabasePropertiesTab } from "../components/editors/DatabasePropertiesTab";
import { CreateSubscriptionModal } from "../components/modals/CreateSubscriptionModal";
import { api } from "../api/tauri";
import type { EditorTab, QueryResult, TableMetadata } from "../types";

// Mock Monaco editor cleanly for jsdom
vi.mock("@monaco-editor/react", () => ({
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (val: string | undefined) => void;
  }) => (
    <textarea
      data-testid="monaco-editor"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

const mockRefreshSchema = vi.fn().mockResolvedValue(undefined);
const mockOpenInstallExtensionsModal = vi.fn();
const mockOpenCreateRoleModal = vi.fn();
const mockOpenCreateTablespaceModal = vi.fn();
const mockOpenCreateEventTriggerModal = vi.fn();
const mockOpenCreateSubscriptionModal = vi.fn();
const mockOpenRoleTab = vi.fn();
const mockOpenSqlTab = vi.fn();
const mockSetStatusMessage = vi.fn();

const mockStoreState = {
  themeId: "dark",
  customThemes: [],
  schemas: {
    "conn-1": {
      databaseName: "app_db",
      databases: ["app_db"],
      tables: ["users", "orders"],
      views: ["active_users"],
      sequences: [{ name: "users_id_seq" }],
      databaseProperties: {
        name: "app_db",
        description: "Primary application database",
        dba: "postgres",
        defaultTablespace: "pg_default",
        encoding: "UTF8",
        collate: "en_US.UTF-8",
        ctype: "en_US.UTF-8",
        isTemplate: false,
        allowConnect: true,
        connectionLimit: 100,
      },
      extensions: [
        {
          name: "pgcrypto",
          defaultVersion: "1.3",
          installedVersion: "1.3",
          installed: true,
          relocatable: true,
          schema: "public",
          description: "cryptographic functions",
        },
      ],
      schemas: [
        {
          name: "public",
          tables: ["users", "orders"],
          foreignTables: [],
          views: ["active_users"],
          materializedViews: [],
          indexes: ["idx_users_email"],
          functions: ["fn_audit"],
          sequences: ["users_id_seq"],
          extensions: ["pgcrypto"],
        },
      ],
      eventTriggers: ["trg_ddl_audit"],
      eventTriggerDetails: [
        {
          name: "trg_ddl_audit",
          event: "ddl_command_end",
          functionName: "public.log_ddl",
          owner: "postgres",
          enabled: "Enabled",
          tags: ["CREATE TABLE", "DROP TABLE"],
        },
      ],
      publications: ["pub_main"],
      subscriptions: ["sub_orders"],
      subscriptionDetails: [
        {
          name: "sub_orders",
          enabled: true,
          connectionInfo: "host=primary port=5432 dbname=app_db user=rep",
          slotName: "sub_orders_slot",
          publications: ["pub_main"],
          owner: "postgres",
          syncCommit: "off",
        },
      ],
      tablespaces: ["pg_default", "pg_global"],
      settings: [
        { name: "max_connections", value: "100", category: "Connections" },
        { name: "shared_buffers", value: "128MB", category: "Resource Usage" },
      ],
      roles: [
        { name: "postgres", oid: 10, isSuperuser: true, canLogin: true },
        { name: "app_user", oid: 100, isSuperuser: false, canLogin: true },
      ],
    },
  },
  refreshSchema: mockRefreshSchema,
  openInstallExtensionsModal: mockOpenInstallExtensionsModal,
  openCreateRoleModal: mockOpenCreateRoleModal,
  openCreateTablespaceModal: mockOpenCreateTablespaceModal,
  openCreateEventTriggerModal: mockOpenCreateEventTriggerModal,
  openCreateSubscriptionModal: mockOpenCreateSubscriptionModal,
  openRoleTab: mockOpenRoleTab,
  openSqlTab: mockOpenSqlTab,
  setStatusMessage: mockSetStatusMessage,
};

vi.mock("../store/useAppStore", () => ({
  useAppStore: (selector?: (s: typeof mockStoreState) => unknown) =>
    selector ? selector(mockStoreState) : mockStoreState,
}));

vi.mock("../api/tauri", () => ({
  api: {
    getSchemaMetadata: vi.fn(),
    executeSql: vi.fn(),
    queryTableData: vi.fn(),
    applyTableEdits: vi.fn(),
    getDistinctValues: vi.fn(),
    dropExtension: vi.fn(),
    dropRole: vi.fn(),
    dropTablespace: vi.fn(),
    dropEventTrigger: vi.fn(),
    dropSubscription: vi.fn(),
    setSubscriptionEnabled: vi.fn(),
    getSubscriptionDdl: vi.fn(),
    updateSubscription: vi.fn(),
  },
}));

const sampleTableMetadata: TableMetadata = {
  name: "users",
  schema: "public",
  tableType: "TABLE",
  description: "Registered application users",
  columns: [
    {
      ordinal: 1,
      name: "id",
      dataType: "integer",
      notNull: true,
      autoIncrement: true,
      defaultValue: "nextval('users_id_seq')",
      isPrimaryKey: true,
      isForeignKey: false,
    },
    {
      ordinal: 2,
      name: "email",
      dataType: "varchar",
      length: 255,
      notNull: true,
      autoIncrement: false,
      defaultValue: null,
      isPrimaryKey: false,
      isForeignKey: false,
    },
    {
      ordinal: 3,
      name: "org_id",
      dataType: "integer",
      notNull: false,
      autoIncrement: false,
      defaultValue: null,
      isPrimaryKey: false,
      isForeignKey: true,
    },
  ],
  keys: [
    { name: "users_pkey", keyType: "PRIMARY", columns: ["id"] },
    { name: "users_email_key", keyType: "UNIQUE", columns: ["email"] },
  ],
  foreignKeys: [
    {
      name: "fk_users_org",
      columns: ["org_id"],
      referencedTable: "organizations",
      referencedColumns: ["id"],
      onUpdate: "NO ACTION",
      onDelete: "CASCADE",
    },
  ],
  indexes: [
    { name: "idx_users_email", tableName: "users", unique: true, columns: ["email"] },
  ],
  references: [
    {
      name: "fk_orders_user",
      columns: ["user_id"],
      referencedTable: "orders",
      referencedColumns: ["id"],
    },
  ],
  triggers: [
    {
      name: "trg_users_updated",
      tableName: "users",
      timing: "BEFORE",
      event: "UPDATE",
      definition: "EXECUTE FUNCTION set_updated_at()",
    },
  ],
  ddl: 'CREATE TABLE "public"."users" (\n  "id" SERIAL PRIMARY KEY,\n  "email" VARCHAR(255) NOT NULL\n);',
};

describe("SqlEditorTab UI E2E", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSchemaMetadata).mockResolvedValue(
      mockStoreState.schemas["conn-1"] as any
    );
  });

  it("executes a SQL query, displays result rows/columns, and shows execution stats", async () => {
    const user = userEvent.setup();
    const queryResult: QueryResult = {
      columns: [
        { name: "id", dataType: "int4" },
        { name: "username", dataType: "text" },
      ],
      rows: [
        [1, "alice"],
        [2, "bob"],
      ],
      rowCount: 2,
      durationMs: 14,
      sql: "SELECT id, username FROM users;",
    };
    vi.mocked(api.executeSql).mockResolvedValue(queryResult);

    const tab: EditorTab = {
      id: "sql-1",
      type: "sql",
      title: "Query 1",
      connectionId: "conn-1",
      sqlContent: "SELECT id, username FROM users;",
    };

    render(<SqlEditorTab tab={tab} />);

    const editor = screen.getByTestId("monaco-editor");
    expect(editor).toHaveValue("SELECT id, username FROM users;");

    await user.click(screen.getByTitle("Execute SQL Statement (Cmd/Ctrl+Enter)"));

    await waitFor(() => {
      expect(api.executeSql).toHaveBeenCalledWith(
        "conn-1",
        "SELECT id, username FROM users;"
      );
    });

    // Columns & rows
    expect(await screen.findByText("username")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("bob")).toBeInTheDocument();

    // Execution stats
    expect(screen.getByText("2 rows")).toBeInTheDocument();
    expect(screen.getByText("14 ms")).toBeInTheDocument();
  });

  it("executes a multi-statement SQL script and shows summary", async () => {
    const user = userEvent.setup();
    vi.mocked(api.executeSql)
      .mockResolvedValueOnce({
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRows: 1,
        durationMs: 5,
        sql: "DELETE FROM temp_tbl;",
      })
      .mockResolvedValueOnce({
        columns: [{ name: "cnt", dataType: "int8" }],
        rows: [[42]],
        rowCount: 1,
        durationMs: 7,
        sql: "SELECT count(*) AS cnt FROM users;",
      });

    const tab: EditorTab = {
      id: "sql-2",
      type: "sql",
      title: "Script",
      connectionId: "conn-1",
      sqlContent: "DELETE FROM temp_tbl; SELECT count(*) AS cnt FROM users;",
    };

    render(<SqlEditorTab tab={tab} />);

    await user.click(screen.getByTitle("Execute SQL Script (all statements)"));

    await waitFor(() => {
      expect(api.executeSql).toHaveBeenCalledTimes(2);
    });
    expect(api.executeSql).toHaveBeenNthCalledWith(1, "conn-1", "DELETE FROM temp_tbl");
    expect(api.executeSql).toHaveBeenNthCalledWith(
      2,
      "conn-1",
      "SELECT count(*) AS cnt FROM users"
    );

    expect(await screen.findByText("Executed 2 statements in 12 ms")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
  });

  it("displays SQL execution errors and allows dismissing the error banner", async () => {
    const user = userEvent.setup();
    vi.mocked(api.executeSql).mockRejectedValue(
      new Error('ERROR: relation "missing_tbl" does not exist')
    );

    const tab: EditorTab = {
      id: "sql-3",
      type: "sql",
      title: "Bad Query",
      connectionId: "conn-1",
      sqlContent: "SELECT * FROM missing_tbl;",
    };

    render(<SqlEditorTab tab={tab} />);

    await user.click(screen.getByTitle("Execute SQL Statement (Cmd/Ctrl+Enter)"));

    expect(
      await screen.findByText('ERROR: relation "missing_tbl" does not exist')
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(
      screen.queryByText('ERROR: relation "missing_tbl" does not exist')
    ).not.toBeInTheDocument();
  });
});

describe("DataGridTab UI E2E", () => {
  const initialGridResult: QueryResult = {
    columns: [
      { name: "id", dataType: "integer", isPrimaryKey: true },
      { name: "email", dataType: "varchar" },
    ],
    rows: [
      [1, "alice@example.com"],
      [2, "bob@example.com"],
    ],
    rowCount: 2,
    totalCount: 4,
    hasMore: true,
    durationMs: 9,
    sql: 'SELECT * FROM "users" LIMIT 50 OFFSET 0',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.queryTableData).mockResolvedValue(initialGridResult);
    vi.mocked(api.applyTableEdits).mockResolvedValue(["ok"]);
  });

  it("loads table data, displays rows and stats, and refreshes on click", async () => {
    const user = userEvent.setup();
    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    expect(await screen.findByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();
    expect(screen.getByText(/records \(9 ms\)/)).toBeInTheDocument();

    expect(api.queryTableData).toHaveBeenCalledTimes(1);
    expect(api.queryTableData).toHaveBeenCalledWith({
      connectionId: "conn-1",
      tableName: "users",
      whereClause: undefined,
      orderBy: undefined,
      limit: 50,
      offset: 0,
    });

    await user.click(screen.getByTitle("Refresh data"));

    await waitFor(() => {
      expect(api.queryTableData).toHaveBeenCalledTimes(2);
    });
  });

  it("loads more rows via pagination button when hasMore is true", async () => {
    const user = userEvent.setup();
    vi.mocked(api.queryTableData)
      .mockResolvedValueOnce(initialGridResult)
      .mockResolvedValueOnce({
        columns: initialGridResult.columns,
        rows: [
          [3, "carol@example.com"],
          [4, "dave@example.com"],
        ],
        rowCount: 2,
        totalCount: 4,
        hasMore: false,
        durationMs: 6,
        sql: 'SELECT * FROM "users" LIMIT 50 OFFSET 2',
      });

    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    expect(await screen.findByText("alice@example.com")).toBeInTheDocument();

    const loadMoreBtn = screen.getByRole("button", { name: "Load more" });
    await user.click(loadMoreBtn);

    expect(await screen.findByText("carol@example.com")).toBeInTheDocument();
    expect(screen.getByText("dave@example.com")).toBeInTheDocument();

    expect(api.queryTableData).toHaveBeenNthCalledWith(2, {
      connectionId: "conn-1",
      tableName: "users",
      whereClause: undefined,
      orderBy: undefined,
      limit: 50,
      offset: 2,
    });
  });

  it("filters rows using WHERE input and sorts by column header", async () => {
    const user = userEvent.setup();
    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    await screen.findByText("alice@example.com");

    const filterInput = screen.getByPlaceholderText(
      "Enter a SQL expression to filter results (use Ctrl+Space)"
    );
    await user.type(filterInput, "id > 1");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(api.queryTableData).toHaveBeenLastCalledWith(
        expect.objectContaining({
          connectionId: "conn-1",
          tableName: "users",
          whereClause: "id > 1",
        })
      );
    });

    // Click column header "email" to sort ASC
    const emailHeader = screen.getByText("email");
    await user.click(emailHeader);

    await waitFor(() => {
      expect(api.queryTableData).toHaveBeenLastCalledWith(
        expect.objectContaining({
          whereClause: "id > 1",
          orderBy: '"email" ASC',
        })
      );
    });
  });

  it("supports inline cell editing and saving changes", async () => {
    const user = userEvent.setup();
    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    const aliceCell = await screen.findByText("alice@example.com");
    fireEvent.doubleClick(aliceCell);

    const cellInput = await screen.findByDisplayValue("alice@example.com");
    await user.clear(cellInput);
    await user.type(cellInput, "alice.new@example.com{Enter}");

    expect(screen.getByText("alice.new@example.com")).toBeInTheDocument();

    const saveBtn = screen.getByRole("button", { name: "Save" });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(api.applyTableEdits).toHaveBeenCalledWith(
        "conn-1",
        "users",
        [
          {
            rowPrimaryKey: { id: 1 },
            column: "email",
            newValue: "alice.new@example.com",
          },
        ],
        [],
        []
      );
    });
  });

  it("supports adding a new row and deleting an existing row, then saving", async () => {
    const user = userEvent.setup();
    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    await screen.findByText("bob@example.com");

    // Select row 2 (bob) and delete it
    await user.click(screen.getByText("bob@example.com"));
    await user.click(screen.getByTitle("Delete selected row(s)"));

    // Add a new blank row
    await user.click(screen.getByTitle("Add row"));
    expect(screen.getByText("+")).toBeInTheDocument();

    // Save both the insert and delete
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(api.applyTableEdits).toHaveBeenCalledWith(
        "conn-1",
        "users",
        [],
        [{ id: null, email: null }],
        [{ id: 2 }]
      );
    });
  });

  it("clamps column header dropdown and cell context menu within the viewport near the right edge", async () => {
    const origInnerWidth = window.innerWidth;
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 500, configurable: true });

    try {
      const user = userEvent.setup();
      render(
        <DataGridTab
          connectionId="conn-1"
          tableName="users"
          metadata={sampleTableMetadata}
        />
      );

      await screen.findByText("bob@example.com");

      // Click the last column's filter button positioned near the right edge
      const filterButtons = screen.getAllByTitle("Column options");
      const lastFilterBtn = filterButtons[filterButtons.length - 1];
      vi.spyOn(lastFilterBtn, "getBoundingClientRect").mockReturnValue({
        left: 560,
        right: 580,
        top: 100,
        bottom: 120,
        width: 20,
        height: 20,
        x: 560,
        y: 100,
        toJSON: () => ({}),
      });

      await user.click(lastFilterBtn);

      const orderAscBtn = await screen.findByRole("button", {
        name: /Order by email ASC/i,
      });
      const headerMenuEl = orderAscBtn.parentElement as HTMLElement;
      const leftPx = parseFloat(headerMenuEl.style.left);
      // Menu width is 224px (w-56); with viewport 600px, left + 224 must stay <= 592
      expect(leftPx).toBeLessThanOrEqual(600 - 224 - 8);
      expect(leftPx).toBeGreaterThanOrEqual(8);

      // Right-click a cell near the right edge and verify context menu clamping & left-opening submenu
      const cell = screen.getByText("bob@example.com");
      fireEvent.contextMenu(cell, { clientX: 570, clientY: 120 });

      const copyBtn = await screen.findByRole("button", { name: /^Copy$/i });
      const ctxMenuEl = copyBtn.parentElement as HTMLElement;
      const ctxLeftPx = parseFloat(ctxMenuEl.style.left);
      // Context menu width is 208px (w-52); left + 208 must stay <= 592
      expect(ctxLeftPx).toBeLessThanOrEqual(600 - 208 - 8);
      expect(ctxLeftPx).toBeGreaterThanOrEqual(8);

      // Hover "Filter" submenu and verify it opens to the left (right-full)
      fireEvent.mouseEnter(screen.getByText("Filter").parentElement as HTMLElement);
      const filterSubItem = await screen.findByRole("button", {
        name: /Filter by value\.\.\./i,
      });
      expect(filterSubItem.parentElement?.className).toContain("right-full");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        value: origInnerWidth,
        configurable: true,
      });
      Object.defineProperty(window, "innerHeight", {
        value: origInnerHeight,
        configurable: true,
      });
    }
  });

  it("filters a column by selected cell value and by clipboard value", async () => {
    const user = userEvent.setup();
    const readTextMock = vi.fn().mockResolvedValue("alice@example.com");
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
        readText: readTextMock,
      },
      configurable: true,
    });
    render(
      <DataGridTab
        connectionId="conn-1"
        tableName="users"
        metadata={sampleTableMetadata}
      />
    );

    const bobCell = await screen.findByText("bob@example.com");
    // Select the cell
    await user.click(bobCell);

    // Open the email column filter menu
    const filterButtons = screen.getAllByTitle("Column options");
    const emailFilterBtn = filterButtons[filterButtons.length - 1];
    await user.click(emailFilterBtn);

    // Filter by currently selected cell value
    const cellEqBtn = await screen.findByRole("button", {
      name: /email = 'bob@example\.com'/i,
    });
    await user.click(cellEqBtn);

    const whereInput = screen.getByPlaceholderText(
      /Enter a SQL expression to filter results/i
    ) as HTMLInputElement;
    expect(whereInput.value).toBe(`"email" = 'bob@example.com'`);

    // Re-open the email column filter menu and filter by clipboard value
    const updatedFilterButtons = screen.getAllByTitle("Column options");
    await user.click(updatedFilterButtons[updatedFilterButtons.length - 1]);
    const clipEqBtn = await screen.findByRole("button", {
      name: /email = 'alice@example\.com'/i,
    });
    await user.click(clipEqBtn);

    expect(whereInput.value).toBe(`"email" = 'alice@example.com'`);
  });
});

describe("TablePropertiesTab UI E2E", () => {
  it("renders loading and error states with Retry callback", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    const { rerender } = render(
      <TablePropertiesTab
        metadata={null}
        loading={true}
        error={null}
        onRefresh={onRefresh}
      />
    );
    expect(screen.getByText("Loading table metadata...")).toBeInTheDocument();

    rerender(
      <TablePropertiesTab
        metadata={null}
        loading={false}
        error="Connection lost"
        onRefresh={onRefresh}
      />
    );
    expect(
      screen.getByText("Failed to load metadata: Connection lost")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("displays columns, foreign keys, indexes, and DDL across sections", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    render(
      <TablePropertiesTab
        metadata={sampleTableMetadata}
        loading={false}
        error={null}
        onRefresh={onRefresh}
      />
    );

    // Header
    expect(screen.getByText("public.users")).toBeInTheDocument();
    expect(screen.getByText("Registered application users")).toBeInTheDocument();

    // Columns section (default)
    expect(screen.getByText("email")).toBeInTheDocument();
    expect(screen.getByText("varchar")).toBeInTheDocument();
    expect(screen.getByText("PK")).toBeInTheDocument();
    expect(screen.getByText("FK")).toBeInTheDocument();

    // Foreign Keys section
    await user.click(screen.getByRole("button", { name: /Foreign Keys/ }));
    expect(screen.getByText("fk_users_org")).toBeInTheDocument();
    expect(screen.getByText("organizations")).toBeInTheDocument();
    expect(screen.getByText("CASCADE")).toBeInTheDocument();

    // Indexes section
    await user.click(screen.getByRole("button", { name: /Indexes/ }));
    expect(screen.getByText("idx_users_email")).toBeInTheDocument();

    // DDL section
    await user.click(screen.getByRole("button", { name: /DDL/ }));
    expect(screen.getByText("Generated DDL Statement")).toBeInTheDocument();
    expect(screen.getByText('"public"')).toBeInTheDocument();
    expect(screen.getByText("PRIMARY")).toBeInTheDocument();

    // Refresh button
    await user.click(screen.getAllByTitle("Refresh metadata")[0]);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("opens trigger detail panel when clicking a trigger row", async () => {
    const user = userEvent.setup();
    render(
      <TablePropertiesTab
        metadata={sampleTableMetadata}
        loading={false}
        error={null}
        onRefresh={vi.fn()}
        initialSection="triggers"
      />
    );

    const triggerCell = screen.getByText("trg_users_updated");
    await user.click(triggerCell);

    expect(
      screen.getByText("Trigger: trg_users_updated")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Copy Definition/i })
    ).toBeInTheDocument();
  });
});

describe("DatabasePropertiesTab UI E2E", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.dropExtension).mockResolvedValue("ok");
  });

  it("displays database properties form and switches between extensions, schemas, system info, and roles", async () => {
    const user = userEvent.setup();
    const tab: EditorTab = {
      id: "db-props-1",
      type: "database",
      title: "app_db",
      connectionId: "conn-1",
      initialDbSection: "extensions",
    };

    render(<DatabasePropertiesTab tab={tab} />);

    // Top properties form
    expect(screen.getByDisplayValue("app_db")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Primary application database")
    ).toBeInTheDocument();
    expect(screen.getByText("UTF8")).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("en_US.UTF-8")).toHaveLength(2);
    expect(screen.getByDisplayValue("100")).toBeInTheDocument();

    // Default section: Extensions
    const pgcryptoCell = screen.getByText("pgcrypto");
    expect(pgcryptoCell).toBeInTheDocument();

    // Select extension and drop it
    await user.click(pgcryptoCell);
    await user.click(screen.getByRole("button", { name: "Drop" }));

    await waitFor(() => {
      expect(api.dropExtension).toHaveBeenCalledWith("conn-1", "pgcrypto");
    });
    expect(mockRefreshSchema).toHaveBeenCalledWith("conn-1");

    // Switch to Schemas section
    await user.click(screen.getByRole("button", { name: "Schemas" }));
    expect(screen.getByText("public")).toBeInTheDocument();

    // Switch to System Info (settings) section
    await user.click(screen.getByRole("button", { name: "System Info" }));
    expect(screen.getByText("max_connections")).toBeInTheDocument();
    expect(screen.getByText("shared_buffers")).toBeInTheDocument();
    expect(screen.getByText("128MB")).toBeInTheDocument();

    // Switch to Roles section
    await user.click(screen.getByRole("button", { name: "Roles" }));
    const rolesTable = screen.getByRole("table");
    expect(within(rolesTable).getByText("postgres")).toBeInTheDocument();
    expect(within(rolesTable).getByText("app_user")).toBeInTheDocument();
  });

  it("displays event trigger details and DDL when an event trigger is highlighted or clicked", async () => {
    const tab: EditorTab = {
      id: "db-props-et",
      type: "database",
      title: "app_db",
      connectionId: "conn-1",
      initialDbSection: "eventTriggers",
      highlightedTriggerName: "trg_ddl_audit",
    };

    render(<DatabasePropertiesTab tab={tab} />);

    expect(screen.getByText("trg_ddl_audit")).toBeInTheDocument();
    expect(screen.getAllByText("ddl_command_end").length).toBeGreaterThan(0);
    expect(screen.getAllByText("public.log_ddl").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Event Trigger: trg_ddl_audit")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/CREATE EVENT TRIGGER "trg_ddl_audit"/)
    ).toBeInTheDocument();
  });

  it("displays subscription details, supports context menu actions, editing, and dropping", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.dropSubscription).mockResolvedValue(
      'DROP SUBSCRIPTION IF EXISTS "sub_orders"'
    );

    const tab: EditorTab = {
      id: "db-props-sub",
      type: "database",
      title: "app_db",
      connectionId: "conn-1",
      initialDbSection: "subscriptions",
      highlightedSubscriptionName: "sub_orders",
    };

    render(<DatabasePropertiesTab tab={tab} />);

    expect(screen.getByText("sub_orders")).toBeInTheDocument();
    expect(screen.getByText("Subscription: sub_orders")).toBeInTheDocument();
    expect(screen.getAllByText("sub_orders_slot").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/CREATE SUBSCRIPTION "sub_orders"/)
    ).toBeInTheDocument();

    // Right-click subscription row to open context menu
    const subRow = screen.getByText("sub_orders").closest("tr")!;
    fireEvent.contextMenu(subRow);

    expect(
      await screen.findByRole("button", { name: /View Details/i })
    ).toBeInTheDocument();
    const editMenuItems = screen.getAllByRole("button", {
      name: /Edit Subscription/i,
    });
    // Click Edit Subscription from the context menu (last one is in the floating menu)
    await user.click(editMenuItems[editMenuItems.length - 1]);
    expect(mockOpenCreateSubscriptionModal).toHaveBeenCalledWith(
      "conn-1",
      expect.objectContaining({
        name: "sub_orders",
        slotName: "sub_orders_slot",
      })
    );

    // Re-open context menu and drop subscription
    fireEvent.contextMenu(subRow);
    const dropMenuItems = await screen.findAllByRole("button", {
      name: /^Drop Subscription$/i,
    });
    await user.click(dropMenuItems[dropMenuItems.length - 1]);
    await waitFor(() => {
      expect(api.dropSubscription).toHaveBeenCalledWith(
        "conn-1",
        "sub_orders",
        false
      );
    });
    expect(mockRefreshSchema).toHaveBeenCalledWith("conn-1");
    confirmSpy.mockRestore();
  });

  it("edits an existing subscription via CreateSubscriptionModal with ALTER SUBSCRIPTION preview", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(api.updateSubscription).mockResolvedValue(
      'ALTER SUBSCRIPTION "sub_orders" SET PUBLICATION "pub_main", "pub_extra" WITH (refresh = false)'
    );

    render(
      <CreateSubscriptionModal
        connectionId="conn-1"
        editingSubscription={{
          name: "sub_orders",
          enabled: true,
          connectionInfo: "host=primary port=5432 dbname=app_db user=rep",
          slotName: "sub_orders_slot",
          publications: ["pub_main"],
          owner: "postgres",
          syncCommit: "off",
        }}
        onClose={onClose}
      />
    );

    expect(screen.getByText("Edit Subscription")).toBeInTheDocument();
    const pubsInput = screen.getByPlaceholderText("pub_main, pub_analytics");
    await user.clear(pubsInput);
    await user.type(pubsInput, "pub_main, pub_extra");

    expect(
      screen.getByText(
        /ALTER SUBSCRIPTION "sub_orders" SET PUBLICATION "pub_main", "pub_extra"/
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Save Changes/i }));
    await waitFor(() => {
      expect(api.updateSubscription).toHaveBeenCalledWith(
        "conn-1",
        expect.objectContaining({
          name: "sub_orders",
          publications: ["pub_main", "pub_extra"],
          enabled: true,
        })
      );
    });
    expect(mockRefreshSchema).toHaveBeenCalledWith("conn-1");
    expect(onClose).toHaveBeenCalled();
  });
});
