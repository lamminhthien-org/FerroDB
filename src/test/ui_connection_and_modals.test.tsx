import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewConnectionWizard } from "../components/modals/NewConnectionWizard";
import { CreateTablespaceModal } from "../components/modals/CreateTablespaceModal";
import { CreateEventTriggerModal } from "../components/modals/CreateEventTriggerModal";
import { GlobalSearchModal } from "../components/modals/GlobalSearchModal";
import { TransactionLogModal } from "../components/modals/TransactionLogModal";
import { LeftSidebar } from "../components/layout/LeftSidebar";
import { api } from "../api/tauri";
import type { ConnectionConfig, SchemaMetadata } from "../types";

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
}));

const mockSetModal = vi.fn();
const mockLoadConnections = vi.fn().mockResolvedValue(undefined);
const mockConnect = vi.fn().mockResolvedValue(true);
const mockDisconnect = vi.fn().mockResolvedValue(undefined);
const mockRefreshSchema = vi.fn().mockResolvedValue(undefined);
const mockSetStatusMessage = vi.fn();
const mockOpenTableTab = vi.fn();
const mockOpenSqlTab = vi.fn();
const mockOpenDatabaseTab = vi.fn();
const mockOpenRoleTab = vi.fn();
const mockOpenExtensionsTab = vi.fn();
const mockOpenNewConnectionModal = vi.fn();
const mockOpenEditConnectionModal = vi.fn();
const mockOpenInstallExtensionsModal = vi.fn();
const mockOpenCreateRoleModal = vi.fn();
const mockOpenCreateTablespaceModal = vi.fn();
const mockOpenCreateEventTriggerModal = vi.fn();
const mockSetActiveConnectionId = vi.fn();
const mockSwitchDatabase = vi.fn().mockResolvedValue(true);
const mockDeleteConnection = vi.fn().mockResolvedValue(undefined);
const mockLoadTableMetadata = vi.fn().mockResolvedValue(undefined);
const mockCreateFolder = vi.fn().mockReturnValue(true);
const mockRenameFolder = vi.fn().mockResolvedValue(true);
const mockDeleteFolder = vi.fn().mockResolvedValue(undefined);
const mockMoveConnectionToFolder = vi.fn().mockResolvedValue(undefined);

const pgConnection: ConnectionConfig = {
  id: "pg-1",
  name: "Local Postgres",
  folder: "",
  engine: "postgres",
  driverId: "postgres",
  host: "localhost",
  port: 5432,
  database: "appdb",
  username: "postgres",
  savePassword: true,
};

const mysqlConnection: ConnectionConfig = {
  id: "mysql-1",
  name: "Local MySQL",
  folder: "",
  engine: "mysql",
  driverId: "mysql",
  host: "127.0.0.1",
  port: 3306,
  database: "shop",
  username: "root",
  savePassword: true,
};

const pgSchema: SchemaMetadata = {
  connectionId: "pg-1",
  engine: "postgres",
  databaseName: "appdb",
  databases: ["appdb"],
  tables: ["users", "orders"],
  views: ["active_users"],
  indexes: [],
  sequences: [],
  triggers: [],
  dataTypes: [],
  extensions: [],
  roles: [
    { name: "postgres", isSuperuser: true, canLogin: true },
    { name: "app_owner", isSuperuser: false, canLogin: true },
  ],
  tablespaces: ["pg_default"],
  eventTriggers: ["audit_ddl"],
  subscriptions: ["sub_orders"],
  subscriptionDetails: [
    {
      name: "sub_orders",
      enabled: true,
      connectionInfo: "host=primary port=5432 dbname=appdb user=rep",
      slotName: "sub_orders_slot",
      publications: ["pub_main"],
      owner: "postgres",
      syncCommit: "off",
    },
  ],
  schemas: [
    {
      name: "public",
      tables: ["users", "orders"],
      foreignTables: [],
      views: ["active_users"],
      materializedViews: [],
      indexes: [],
      triggers: [],
      functions: [],
      sequences: [],
      dataTypes: [],
      aggregateFunctions: [],
    },
  ],
};

const mysqlSchema: SchemaMetadata = {
  connectionId: "mysql-1",
  engine: "mysql",
  databaseName: "shop",
  databases: ["shop"],
  tables: ["products", "invoices"],
  views: [],
  indexes: [],
  sequences: [],
  triggers: [],
  dataTypes: [],
  extensions: [],
};

const mockStoreState = {
  connections: [pgConnection, mysqlConnection] as ConnectionConfig[],
  folders: ["Production"] as string[],
  newConnectionDefaultFolder: "",
  editingConnection: null as ConnectionConfig | null,
  activeConnectionId: "pg-1" as string | null,
  connectedIds: ["pg-1", "mysql-1"] as string[],
  connectingIds: [] as string[],
  schemas: {
    "pg-1": pgSchema,
    "mysql-1": mysqlSchema,
  } as Record<string, SchemaMetadata>,
  tableMetadataCache: {} as Record<string, any>,
  setModal: mockSetModal,
  loadConnections: mockLoadConnections,
  connect: mockConnect,
  disconnect: mockDisconnect,
  refreshSchema: mockRefreshSchema,
  setStatusMessage: mockSetStatusMessage,
  openTableTab: mockOpenTableTab,
  openSqlTab: mockOpenSqlTab,
  openDatabaseTab: mockOpenDatabaseTab,
  openRoleTab: mockOpenRoleTab,
  openExtensionsTab: mockOpenExtensionsTab,
  openNewConnectionModal: mockOpenNewConnectionModal,
  openEditConnectionModal: mockOpenEditConnectionModal,
  openInstallExtensionsModal: mockOpenInstallExtensionsModal,
  openCreateRoleModal: mockOpenCreateRoleModal,
  openCreateTablespaceModal: mockOpenCreateTablespaceModal,
  openCreateEventTriggerModal: mockOpenCreateEventTriggerModal,
  setActiveConnectionId: mockSetActiveConnectionId,
  switchDatabase: mockSwitchDatabase,
  deleteConnection: mockDeleteConnection,
  loadTableMetadata: mockLoadTableMetadata,
  createFolder: mockCreateFolder,
  renameFolder: mockRenameFolder,
  deleteFolder: mockDeleteFolder,
  moveConnectionToFolder: mockMoveConnectionToFolder,
};

vi.mock("../store/useAppStore", () => ({
  useAppStore: () => mockStoreState,
  getBaseConnectionId: (id: string) => id.split("::")[0],
  getScopedDatabaseName: (id: string) =>
    id.includes("::") ? id.slice(id.indexOf("::") + 2) : null,
  makeDbConnectionId: (baseId: string, dbName: string) => `${baseId}::${dbName}`,
}));

vi.mock("../api/tauri", () => ({
  api: {
    listDrivers: vi.fn(),
    testConnection: vi.fn(),
    saveConnection: vi.fn(),
    createTablespace: vi.fn(),
    createEventTrigger: vi.fn(),
    searchDatabase: vi.fn(),
    getQueryHistory: vi.fn(),
  },
}));

describe("Connection Wizard, Sidebar, and Modals UI E2E", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.connections = [pgConnection, mysqlConnection];
    mockStoreState.connectedIds = ["pg-1", "mysql-1"];
    mockStoreState.connectingIds = [];
    mockStoreState.activeConnectionId = "pg-1";
    mockStoreState.editingConnection = null;
    mockStoreState.schemas = {
      "pg-1": pgSchema,
      "mysql-1": mysqlSchema,
    };
    vi.mocked(api.listDrivers).mockResolvedValue([]);
  });

  describe("NewConnectionWizard", () => {
    it("selects PostgreSQL, fills settings, tests connection (success & error), and saves/connects", async () => {
      const user = userEvent.setup();
      vi.mocked(api.testConnection)
        .mockRejectedValueOnce(new Error("password authentication failed"))
        .mockResolvedValueOnce("Connected to PostgreSQL 16");
      vi.mocked(api.saveConnection).mockImplementation(async (cfg) => cfg);

      render(<NewConnectionWizard />);

      // Step 1: Select PostgreSQL and go to Step 2 -> Step 3
      await user.click(screen.getByText("PostgreSQL"));
      await user.click(screen.getByRole("button", { name: /Next/i }));
      expect(screen.getByText(/Select the driver for/i)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /Next/i }));

      // Step 3: Fill host, port, database, username, password
      const nameInput = screen.getByLabelText("Connection Name");
      const hostInput = screen.getByRole("textbox", { name: "Host" });
      const portInput = screen.getByLabelText("Port");
      const dbInput = screen.getByLabelText("Database");
      const userInput = screen.getByLabelText("Username");
      const passInput = screen.getByLabelText("Password");

      await user.clear(nameInput);
      await user.type(nameInput, "Prod PG");
      await user.clear(hostInput);
      await user.type(hostInput, "db.example.com");
      await user.clear(portInput);
      await user.type(portInput, "5433");
      await user.clear(dbInput);
      await user.type(dbInput, "analytics");
      await user.clear(userInput);
      await user.type(userInput, "pgadmin");
      await user.type(passInput, "secret123");

      // Test connection - error state
      await user.click(screen.getByRole("button", { name: /Test Connection/i }));
      expect(
        await screen.findByText(/password authentication failed/i)
      ).toBeInTheDocument();

      // Test connection - success state
      await user.click(screen.getByRole("button", { name: /Test Connection/i }));
      expect(
        await screen.findByText("Connected to PostgreSQL 16")
      ).toBeInTheDocument();

      // Save & connect
      await user.click(screen.getByRole("button", { name: /Finish/i }));

      await waitFor(() => {
        expect(api.saveConnection).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "Prod PG",
            engine: "postgres",
            host: "db.example.com",
            port: 5433,
            database: "analytics",
            username: "pgadmin",
            password: "secret123",
          })
        );
      });
      expect(mockLoadConnections).toHaveBeenCalled();
      expect(mockSetModal).toHaveBeenCalledWith("newConnection", false);
      expect(mockConnect).toHaveBeenCalled();
    });

    it("selects MySQL engine and pre-populates MySQL defaults (port 3306, user root, db mysql)", async () => {
      const user = userEvent.setup();
      vi.mocked(api.saveConnection).mockImplementation(async (cfg) => cfg);

      render(<NewConnectionWizard />);

      // Double-click MySQL tile to advance directly to Step 2
      await user.dblClick(screen.getByText("MySQL"));
      await user.click(screen.getByRole("button", { name: /Next/i }));

      expect(screen.getByLabelText("Port")).toHaveValue("3306");
      expect(screen.getByLabelText("Username")).toHaveValue("root");
      expect(screen.getByLabelText("Database")).toHaveValue("mysql");

      await user.click(screen.getByRole("button", { name: /Finish/i }));
      await waitFor(() => {
        expect(api.saveConnection).toHaveBeenCalledWith(
          expect.objectContaining({
            engine: "mysql",
            port: 3306,
            username: "root",
            database: "mysql",
          })
        );
      });
    });
  });

  describe("CreateTablespaceModal", () => {
    it("fills name, location, owner and submits", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      vi.mocked(api.createTablespace).mockResolvedValue("ok");

      render(<CreateTablespaceModal connectionId="pg-1" onClose={onClose} />);

      const submitBtn = screen.getByRole("button", { name: "OK" });
      expect(submitBtn).toBeDisabled();

      await user.type(screen.getByPlaceholderText("my_tablespace"), "fast_ssd");
      await user.type(
        screen.getByPlaceholderText("/path/to/tablespace"),
        "/mnt/ssd/pgdata"
      );
      const ownerSelect = screen.getByRole("combobox");
      await user.selectOptions(ownerSelect, "app_owner");

      expect(submitBtn).toBeEnabled();
      await user.click(submitBtn);

      await waitFor(() => {
        expect(api.createTablespace).toHaveBeenCalledWith("pg-1", {
          name: "fast_ssd",
          location: "/mnt/ssd/pgdata",
          owner: "app_owner",
        });
      });
      expect(mockRefreshSchema).toHaveBeenCalledWith("pg-1");
      expect(mockSetStatusMessage).toHaveBeenCalledWith(
        'Created tablespace "fast_ssd"'
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe("CreateEventTriggerModal", () => {
    it("fills trigger name, event, function, tags and submits", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      vi.mocked(api.createEventTrigger).mockResolvedValue("ok");

      render(<CreateEventTriggerModal connectionId="pg-1" onClose={onClose} />);

      const submitBtn = screen.getByRole("button", { name: "OK" });
      expect(submitBtn).toBeDisabled();

      await user.type(
        screen.getByPlaceholderText("my_event_trigger"),
        "log_ddl_changes"
      );
      await user.selectOptions(screen.getByRole("combobox"), "ddl_command_end");
      await user.type(
        screen.getByPlaceholderText("public.my_event_trigger_fn"),
        "public.fn_log_ddl"
      );
      await user.type(
        screen.getByPlaceholderText("CREATE TABLE, ALTER TABLE"),
        "CREATE TABLE, DROP TABLE"
      );

      expect(submitBtn).toBeEnabled();
      await user.click(submitBtn);

      await waitFor(() => {
        expect(api.createEventTrigger).toHaveBeenCalledWith("pg-1", {
          name: "log_ddl_changes",
          event: "ddl_command_end",
          functionName: "public.fn_log_ddl",
          tags: ["CREATE TABLE", "DROP TABLE"],
        });
      });
      expect(mockRefreshSchema).toHaveBeenCalledWith("pg-1");
      expect(mockSetStatusMessage).toHaveBeenCalledWith(
        'Created event trigger "log_ddl_changes"'
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe("GlobalSearchModal", () => {
    it("searches database metadata and opens the selected result", async () => {
      const user = userEvent.setup();
      vi.mocked(api.searchDatabase).mockResolvedValue([
        {
          connectionId: "pg-1",
          connectionName: "Local Postgres",
          objectType: "table",
          objectName: "orders",
          tableName: "orders",
          snippet: "public.orders",
        },
        {
          connectionId: "mysql-1",
          connectionName: "Local MySQL",
          objectType: "table",
          objectName: "order_items",
          tableName: "order_items",
          snippet: "shop.order_items",
        },
      ]);

      render(<GlobalSearchModal />);

      const searchInput = screen.getByPlaceholderText(
        "Search tables, columns, views, indexes..."
      );
      await user.type(searchInput, "order");
      await user.click(screen.getByRole("button", { name: /^Search$/i }));

      await waitFor(() => {
        expect(api.searchDatabase).toHaveBeenCalledWith({
          connectionIds: ["pg-1", "mysql-1"],
          query: "order",
          mode: "metadata",
          maxRows: 100,
          caseSensitive: false,
        });
      });

      const ordersHit = await screen.findByText("orders");
      expect(screen.getByText("order_items")).toBeInTheDocument();

      await user.click(ordersHit);
      expect(mockOpenTableTab).toHaveBeenCalledWith("pg-1", "orders");
      expect(mockSetModal).toHaveBeenCalledWith("globalSearch", false);
    });
  });

  describe("TransactionLogModal", () => {
    it("renders logged queries, filters by search text, and toggles Show all queries", async () => {
      const user = userEvent.setup();
      vi.mocked(api.getQueryHistory).mockResolvedValue([
        {
          id: "q-1",
          connectionId: "pg-1",
          time: "2026-12-25 10:00:00",
          queryType: "SELECT",
          sql: "SELECT * FROM users LIMIT 10;",
          durationMs: 12,
          rows: 10,
          result: "Success",
        },
        {
          id: "q-2",
          connectionId: "mysql-1",
          time: "2026-12-25 10:01:00",
          queryType: "INSERT",
          sql: "INSERT INTO products VALUES (1, 'Book');",
          durationMs: 5,
          rows: 1,
          result: "Error: duplicate key",
        },
      ]);

      render(<TransactionLogModal />);

      expect(
        await screen.findByText("SELECT * FROM users LIMIT 10;")
      ).toBeInTheDocument();
      expect(
        screen.getByText("INSERT INTO products VALUES (1, 'Book');")
      ).toBeInTheDocument();
      expect(screen.getByText("2 entries")).toBeInTheDocument();

      // Filter by search text
      const searchInput = screen.getByPlaceholderText(
        "Type query part to search in query history"
      );
      await user.type(searchInput, "users");

      await waitFor(() => {
        expect(api.getQueryHistory).toHaveBeenLastCalledWith(undefined, "users");
      });

      // Uncheck "Show all queries" to scope to activeConnectionId ("pg-1")
      const showAllCheckbox = screen.getByLabelText("Show all queries");
      await user.click(showAllCheckbox);

      await waitFor(() => {
        expect(api.getQueryHistory).toHaveBeenLastCalledWith("pg-1", "users");
      });
    });
  });

  describe("LeftSidebar", () => {
    it("renders Postgres & MySQL connections, expands schemas/tables, opens tables, and triggers context actions", async () => {
      const user = userEvent.setup();
      render(<LeftSidebar />);

      const pgNode = screen.getByText("Local Postgres");
      const mysqlNode = screen.getByText("Local MySQL");
      expect(pgNode).toBeInTheDocument();
      expect(mysqlNode).toBeInTheDocument();

      // Expand Postgres connection (already connected)
      fireEvent.doubleClick(pgNode);
      // Expand public schema -> Tables -> click "users"
      const publicSchemaBtn = await screen.findByRole("button", {
        name: /^public$/i,
      });
      await user.click(publicSchemaBtn);
      const pgTablesBtn = await screen.findByRole("button", {
        name: /Tables\s*2/i,
      });
      await user.click(pgTablesBtn);

      const usersItem = await screen.findByText("users");
      await user.click(usersItem);
      expect(mockOpenTableTab).toHaveBeenCalledWith("pg-1", "users");

      // Expand MySQL connection -> Tables -> click "products"
      fireEvent.doubleClick(mysqlNode);
      const allTablesBtns = await screen.findAllByRole("button", {
        name: /Tables\s*2/i,
      });
      await user.click(allTablesBtns[allTablesBtns.length - 1]);

      const productsItem = await screen.findByText("products");
      await user.click(productsItem);
      expect(mockOpenTableTab).toHaveBeenCalledWith("mysql-1", "products");

      // Right-click Postgres connection, open "SQL Editor" submenu, and trigger "New SQL script"
      fireEvent.contextMenu(pgNode);
      const sqlEditorBtn = await screen.findByRole("button", {
        name: /SQL Editor/i,
      });
      fireEvent.mouseEnter(sqlEditorBtn.parentElement!);
      const newSqlBtn = await screen.findByRole("button", {
        name: /New SQL script/i,
      });
      fireEvent.click(newSqlBtn);
      expect(mockOpenSqlTab).toHaveBeenCalledWith("pg-1");

      // Right-click Event Triggers in Postgres tree and trigger "Create New Event Trigger"
      const eventTriggersBtn = screen.getByRole("button", {
        name: /Event Triggers/i,
      });
      fireEvent.contextMenu(eventTriggersBtn);
      const createEtBtn = await screen.findByRole("button", {
        name: /Create New Event Trigger/i,
      });
      await user.click(createEtBtn);
      expect(mockOpenCreateEventTriggerModal).toHaveBeenCalledWith("pg-1");

      // Expand Event Triggers and click an event trigger item to view its details
      await user.click(eventTriggersBtn);
      const auditDdlItem = await screen.findByText("audit_ddl");
      await user.click(auditDdlItem);
      expect(mockOpenDatabaseTab).toHaveBeenCalledWith(
        "pg-1",
        "eventTriggers",
        undefined,
        { highlightedTriggerName: "audit_ddl" }
      );

      // Expand Subscriptions, click a subscription to open details, and right-click for Edit/Drop menu
      const subscriptionsBtn = screen.getByRole("button", {
        name: /Subscriptions/i,
      });
      await user.click(subscriptionsBtn);
      const subItem = await screen.findByText("sub_orders");
      await user.click(subItem);
      expect(mockOpenDatabaseTab).toHaveBeenCalledWith(
        "pg-1",
        "subscriptions",
        undefined,
        { highlightedSubscriptionName: "sub_orders" }
      );

      fireEvent.contextMenu(subItem);
      expect(
        await screen.findByRole("button", { name: /View Details/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /Edit Subscription/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /^Drop Subscription$/i })
      ).toBeInTheDocument();
    });
  });
});
