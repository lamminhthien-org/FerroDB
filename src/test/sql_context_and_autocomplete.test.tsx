import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  buildSqlCompletions,
  extractTableReferences,
  generateTableAlias,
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

  it("generates DBeaver-style table aliases and avoids collisions and reserved words", () => {
    expect(generateTableAlias("category")).toBe("c");
    expect(generateTableAlias("film_actor")).toBe("fa");
    expect(generateTableAlias("UserProfile")).toBe("up");
    expect(generateTableAlias("__drizzle_migrations")).toBe("dm");
    expect(generateTableAlias("customer", new Set(["c"]))).toBe("c2");
    expect(generateTableAlias("order_notes")).toBe("on1");
  });

  it("suggests tables with auto-generated alias when typing schema. after FROM", async () => {
    const sql = "SELECT * FROM drizzle.";
    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql,
      cursorOffset: sql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata: async () => null,
    });
    expect(items.map((i) => i.label)).toContain("__drizzle_migrations dm");
    expect(items.map((i) => i.label)).not.toContain("users u");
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

  it("prioritizes active schema tables with auto-alias after FROM and qualifies other schemas", async () => {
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
    expect(labels).toContain("__drizzle_migrations dm");
    expect(labels).toContain("public.users u");
    const drizzleIdx = labels.indexOf("__drizzle_migrations dm");
    const publicUsersIdx = labels.indexOf("public.users u");
    expect(drizzleIdx).toBeLessThan(publicUsersIdx);
  });

  it("does not append alias for non-aliasable table positions like INSERT INTO", async () => {
    const sql = "INSERT INTO ";
    const items = await buildSqlCompletions({
      fullSql: sql,
      textBeforeCursor: sql,
      cursorOffset: sql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata: async () => null,
    });

    const labels = items.map((i) => i.label);
    expect(labels).toContain("users");
    expect(labels).not.toContain("users u");
  });

  it("suggests qualified columns of referenced tables in WHERE clause and omits unreferenced tables", async () => {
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
    expect(colItems.map((i) => i.label)).toEqual(["users.id", "users.email"]);
    expect(colItems[0].filterText).toBe("users.id id");
    // Unreferenced table "orders" must not pollute WHERE suggestions
    expect(items.map((i) => i.label)).not.toContain("orders");
  });

  it("suggests alias-qualified columns when table has an alias", async () => {
    const sql = "SELECT * FROM users u WHERE ";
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
    expect(colItems.map((i) => i.label)).toEqual(["u.id", "u.email"]);
    expect(colItems[1].filterText).toBe("u.email email");
    expect(items.map((i) => i.label)).toContain("u");
    expect(items.map((i) => i.label)).not.toContain("orders");
  });

  it("keeps columns unqualified in UPDATE SET and INSERT INTO column lists", async () => {
    const getTableMetadata = vi.fn().mockResolvedValue(usersTableMeta);

    const updateSql = "UPDATE users SET ";
    const updateItems = await buildSqlCompletions({
      fullSql: updateSql,
      textBeforeCursor: updateSql,
      cursorOffset: updateSql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata,
    });
    expect(
      updateItems.filter((i) => i.kind === "column").map((i) => i.label)
    ).toEqual(["id", "email"]);

    const insertSql = "INSERT INTO users (";
    const insertItems = await buildSqlCompletions({
      fullSql: insertSql,
      textBeforeCursor: insertSql,
      cursorOffset: insertSql.length,
      schemaMetadata: sampleSchemaMeta,
      activeSchema: "public",
      getTableMetadata,
    });
    expect(
      insertItems.filter((i) => i.kind === "column").map((i) => i.label)
    ).toEqual(["id", "email"]);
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
