import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  buildSqlCompletions,
  extractTableReferences,
} from "../utils/sqlAutocomplete";
import { ChooseDatabaseSchemaModal } from "../components/modals/ChooseDatabaseSchemaModal";
import type { SchemaMetadata, TableMetadata } from "../types";

const sampleSchemaMeta: SchemaMetadata = {
  connectionId: "conn-1::divvyup",
  engine: "postgres",
  databaseName: "divvyup",
  databases: ["abc_marketing", "divvyup", "fvreport"],
  tables: ["users", "orders"],
  views: ["active_users"],
  indexes: [],
  sequences: [{ name: "users_id_seq" }],
  triggers: [],
  dataTypes: [],
  extensions: [],
  schemas: [
    {
      name: "public",
      tables: ["users", "orders"],
      foreignTables: [],
      views: ["active_users"],
      materializedViews: [],
      indexes: [],
      functions: ["fn_audit"],
      sequences: [{ name: "users_id_seq" }],
      triggers: [],
      dataTypes: [],
      aggregateFunctions: [],
    },
    {
      name: "drizzle",
      tables: ["__drizzle_migrations"],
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

const usersTableMeta: TableMetadata = {
  name: "users",
  schema: "public",
  tableType: "TABLE",
  columns: [
    {
      name: "id",
      ordinal: 1,
      dataType: "integer",
      notNull: true,
      autoIncrement: true,
      isPrimaryKey: true,
      isForeignKey: false,
    },
    {
      name: "email",
      ordinal: 2,
      dataType: "varchar",
      notNull: true,
      autoIncrement: false,
      isPrimaryKey: false,
      isForeignKey: false,
    },
  ],
  keys: [],
  foreignKeys: [],
  indexes: [],
  references: [],
  triggers: [],
  ddl: "",
};

const mockSwitchDatabase = vi.fn().mockResolvedValue(true);
const mockConnect = vi.fn().mockResolvedValue(true);

const mockStore = {
  connections: [
    {
      id: "conn-1",
      name: "ABC Stage DB",
      folder: "Online",
      engine: "postgres" as const,
      driverId: "postgres",
      host: "stage.abc.internal",
      port: 5432,
      database: "divvyup",
      savePassword: true,
    },
  ],
  connectedIds: ["conn-1", "conn-1::divvyup"],
  schemas: {
    "conn-1": sampleSchemaMeta,
    "conn-1::divvyup": sampleSchemaMeta,
  },
  connect: mockConnect,
  switchDatabase: mockSwitchDatabase,
};

vi.mock("../store/useAppStore", () => ({
  useAppStore: (selector?: (s: typeof mockStore) => unknown) =>
    selector ? selector(mockStore) : mockStore,
  getBaseConnectionId: (id: string) =>
    id.includes("::") ? id.slice(0, id.indexOf("::")) : id,
  getScopedDatabaseName: (id: string) =>
    id.includes("::") ? id.slice(id.indexOf("::") + 2) : null,
  makeDbConnectionId: (id: string, db: string) => `${id}::${db}`,
}));

describe("SQL Autocomplete engine", () => {
  it("extracts tables, schemas, and aliases from SQL", () => {
    const refs = extractTableReferences(
      'SELECT u.id, m.hash FROM public.users u JOIN drizzle."__drizzle_migrations" AS m ON u.id = m.id'
    );
    expect(refs).toEqual([
      { schema: "public", table: "users", alias: "u" },
      { schema: "drizzle", table: "__drizzle_migrations", alias: "m" },
    ]);
  });

  it("suggests tables in schema when typing schema.", async () => {
    const sql = "SELECT * FROM drizzle.";
    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql,
      cursorOffset: sql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata: async () => null,
    });
    expect(items.map((i) => i.label)).toContain("__drizzle_migrations");
    expect(items.map((i) => i.label)).not.toContain("users");
  });

  it("suggests columns/properties when typing alias.", async () => {
    const sql = "SELECT u. FROM users u";
    const cursor = "SELECT u.".length;
    const getTableMetadata = vi.fn().mockResolvedValue(usersTableMeta);

    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql.slice(0, cursor),
      cursorOffset: cursor,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata,
    });

    expect(getTableMetadata).toHaveBeenCalledWith("public.users");
    expect(items.map((i) => i.label)).toEqual(["id", "email"]);
    expect(items[0].detail).toContain("PK");
    expect(items[0].detail).toContain("integer");
  });

  it("prioritizes active schema tables after FROM and qualifies other schemas", async () => {
    const sql = "SELECT * FROM ";
    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql,
      cursorOffset: sql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "drizzle",
      getTableMetadata: async () => null,
    });

    const labels = items.map((i) => i.label);
    expect(labels).toContain("__drizzle_migrations");
    expect(labels).toContain("public.users");
    const drizzleIdx = labels.indexOf("__drizzle_migrations");
    const publicUsersIdx = labels.indexOf("public.users");
    expect(drizzleIdx).toBeLessThan(publicUsersIdx);
  });

  it("suggests columns of referenced tables in WHERE clause", async () => {
    const sql = "SELECT * FROM users WHERE ";
    const getTableMetadata = vi.fn().mockResolvedValue(usersTableMeta);

    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql,
      cursorOffset: sql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata,
    });

    const colItems = items.filter((i) => i.kind === "column");
    expect(colItems.map((i) => i.label)).toEqual(["id", "email"]);
  });
});

describe("ChooseDatabaseSchemaModal (DBeaver style)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders databases on left, schemas on right, filters and applies selection", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();

    render(
      <ChooseDatabaseSchemaModal
        connectionId="conn-1::divvyup"
        currentSchema="public"
        onSelect={onSelect}
        onClose={onClose}
      />
    );

    expect(screen.getByText("Choose Database/Schema")).toBeInTheDocument();
    expect(screen.getByText("ABC Stage DB")).toBeInTheDocument();
    expect(screen.getByText("(stage.abc.internal:5432)")).toBeInTheDocument();

    // Databases on left
    expect(screen.getByText("abc_marketing")).toBeInTheDocument();
    expect(screen.getByText("fvreport")).toBeInTheDocument();

    // Schemas on right
    expect(screen.getByText("drizzle")).toBeInTheDocument();
    expect(screen.getAllByText("public").length).toBeGreaterThanOrEqual(1);

    // Select drizzle schema and click OK
    await user.click(screen.getByText("drizzle"));
    expect(screen.getByText("drizzle@divvyup")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /ok/i }));

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith("conn-1::divvyup", "drizzle");
      expect(onClose).toHaveBeenCalled();
    });
  });
});
