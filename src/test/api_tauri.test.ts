import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { api } from "../api/tauri";

describe("api/tauri IPC wrapper", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ ok: true });
  });

  it("invokes connection lifecycle commands", async () => {
    const cfg = {
      id: "c1",
      name: "Local PG",
      folder: "Local",
      engine: "postgres" as const,
      driverId: "postgres",
      database: "postgres",
      savePassword: false,
    };

    await api.listConnections();
    expect(invokeMock).toHaveBeenLastCalledWith("list_connections");

    await api.saveConnection(cfg);
    expect(invokeMock).toHaveBeenLastCalledWith("save_connection", { config: cfg });

    await api.deleteConnection("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("delete_connection", { connectionId: "c1" });

    await api.testConnection(cfg);
    expect(invokeMock).toHaveBeenLastCalledWith("test_connection", { config: cfg });

    await api.connectDb("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("connect_db", { connectionId: "c1" });

    await api.disconnectDb("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("disconnect_db", { connectionId: "c1" });

    await api.switchDatabase("c1", "analytics");
    expect(invokeMock).toHaveBeenLastCalledWith("switch_database", {
      connectionId: "c1",
      database: "analytics",
    });
  });

  it("invokes metadata, data query, edits, transactions, history, extensions, drivers, and search commands", async () => {
    await api.getSchemaMetadata("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("get_schema_metadata", { connectionId: "c1" });

    await api.getTableMetadata("c1", "users");
    expect(invokeMock).toHaveBeenLastCalledWith("get_table_metadata", {
      connectionId: "c1",
      tableName: "users",
    });

    const queryParams = {
      connectionId: "c1",
      tableName: "users",
      whereClause: "id > 0",
      orderBy: "id ASC",
      limit: 50,
      offset: 0,
    };
    await api.queryTableData(queryParams);
    expect(invokeMock).toHaveBeenLastCalledWith("query_table_data", queryParams);

    await api.getDistinctValues("c1", "users", "status");
    expect(invokeMock).toHaveBeenLastCalledWith("get_distinct_values", {
      connectionId: "c1",
      tableName: "users",
      columnName: "status",
    });

    await api.executeSql("c1", "SELECT 1");
    expect(invokeMock).toHaveBeenLastCalledWith("execute_sql", {
      connectionId: "c1",
      sql: "SELECT 1",
    });

    await api.executeSql("c1", "SELECT 1", "public");
    expect(invokeMock).toHaveBeenLastCalledWith("execute_sql", {
      connectionId: "c1",
      sql: "SELECT 1",
      schema: "public",
    });

    await api.applyTableEdits("c1", "users", [], [{ id: 1 }], [{ id: 2 }]);
    expect(invokeMock).toHaveBeenLastCalledWith("apply_table_edits", {
      connectionId: "c1",
      tableName: "users",
      edits: [],
      inserts: [{ id: 1 }],
      deletes: [{ id: 2 }],
    });

    await api.setTransactionMode("c1", "manual");
    expect(invokeMock).toHaveBeenLastCalledWith("set_transaction_mode", {
      connectionId: "c1",
      mode: "manual",
    });

    await api.commitTransaction("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("commit_transaction", { connectionId: "c1" });

    await api.rollbackTransaction("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("rollback_transaction", { connectionId: "c1" });

    await api.getQueryHistory("c1", "SELECT");
    expect(invokeMock).toHaveBeenLastCalledWith("get_query_history", {
      connectionId: "c1",
      search: "SELECT",
    });

    await api.listExtensions("c1");
    expect(invokeMock).toHaveBeenLastCalledWith("list_extensions", { connectionId: "c1" });

    await api.installExtension("c1", "pg_trgm", "public");
    expect(invokeMock).toHaveBeenLastCalledWith("install_extension", {
      connectionId: "c1",
      name: "pg_trgm",
      schema: "public",
    });

    await api.updateExtension("c1", "pg_trgm");
    expect(invokeMock).toHaveBeenLastCalledWith("update_extension", {
      connectionId: "c1",
      name: "pg_trgm",
    });

    await api.dropExtension("c1", "pg_trgm");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_extension", {
      connectionId: "c1",
      name: "pg_trgm",
    });

    await api.listDrivers();
    expect(invokeMock).toHaveBeenLastCalledWith("list_drivers");

    const searchParams = {
      connectionIds: ["c1"],
      query: "users",
      mode: "metadata" as const,
      maxRows: 100,
      caseSensitive: false,
    };
    await api.searchDatabase(searchParams);
    expect(invokeMock).toHaveBeenLastCalledWith("search_database", searchParams);
  });

  it("invokes PostgreSQL admin, DDL, replication, and script file commands", async () => {
    await api.getRoleDetails("c1", "analyst");
    expect(invokeMock).toHaveBeenLastCalledWith("get_role_details", {
      connectionId: "c1",
      roleName: "analyst",
    });

    const createRoleReq = {
      name: "analyst",
      isUser: true,
      canLogin: true,
      isSuperuser: false,
      createDb: false,
      createRole: false,
      inherit: true,
      replication: false,
      bypassRls: false,
    };
    await api.createRole("c1", createRoleReq);
    expect(invokeMock).toHaveBeenLastCalledWith("create_role", {
      connectionId: "c1",
      req: createRoleReq,
    });

    const updateRoleReq = {
      name: "analyst",
      canLogin: false,
      isSuperuser: false,
      inherit: true,
      createRole: false,
      createDb: false,
      replication: false,
      bypassRls: false,
      connLimit: -1,
    };
    await api.updateRole("c1", updateRoleReq);
    expect(invokeMock).toHaveBeenLastCalledWith("update_role", {
      connectionId: "c1",
      req: updateRoleReq,
    });

    await api.dropRole("c1", "analyst");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_role", {
      connectionId: "c1",
      roleName: "analyst",
    });

    await api.setRoleMembership("c1", "readonly", "analyst", true);
    expect(invokeMock).toHaveBeenLastCalledWith("set_role_membership", {
      connectionId: "c1",
      roleName: "readonly",
      memberName: "analyst",
      grant: true,
    });

    await api.getRolePermissions("c1", "analyst", "public", "users", "TABLE");
    expect(invokeMock).toHaveBeenLastCalledWith("get_role_permissions", {
      connectionId: "c1",
      roleName: "analyst",
      schema: "public",
      objectName: "users",
      objectType: "TABLE",
    });

    const permReq = {
      roleName: "analyst",
      schema: "public",
      objectName: "users",
      objectType: "table" as const,
      grants: [{ privilege: "SELECT", withGrant: false }],
      revokes: [],
    };
    await api.updateRolePermissions("c1", permReq);
    expect(invokeMock).toHaveBeenLastCalledWith("update_role_permissions", {
      connectionId: "c1",
      req: permReq,
    });

    await api.createTablespace("c1", { name: "ts1", location: "/tmp/ts1" });
    expect(invokeMock).toHaveBeenLastCalledWith("create_tablespace", {
      connectionId: "c1",
      req: { name: "ts1", location: "/tmp/ts1" },
    });

    await api.dropTablespace("c1", "ts1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_tablespace", {
      connectionId: "c1",
      name: "ts1",
    });

    await api.createEventTrigger("c1", {
      name: "et1",
      event: "ddl_command_start",
      functionName: "fn_audit",
    });
    expect(invokeMock).toHaveBeenLastCalledWith("create_event_trigger", {
      connectionId: "c1",
      req: { name: "et1", event: "ddl_command_start", functionName: "fn_audit" },
    });

    await api.dropEventTrigger("c1", "et1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_event_trigger", {
      connectionId: "c1",
      name: "et1",
    });

    const fnReq = {
      name: "fn1",
      language: "sql",
      parameters: "",
      returnType: "int",
      body: "SELECT 1",
      replace: true,
    };
    await api.createFunction("c1", fnReq);
    expect(invokeMock).toHaveBeenLastCalledWith("create_function", {
      connectionId: "c1",
      req: fnReq,
    });

    await api.dropFunction("c1", "fn1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_function", {
      connectionId: "c1",
      schema: null,
      name: "fn1",
      cascade: false,
    });

    await api.dropFunction("c1", "fn1", "public", true);
    expect(invokeMock).toHaveBeenLastCalledWith("drop_function", {
      connectionId: "c1",
      schema: "public",
      name: "fn1",
      cascade: true,
    });

    const trigReq = {
      tableName: "users",
      name: "trg1",
      timing: "BEFORE",
      events: ["INSERT"],
      forEach: "ROW",
    };
    await api.createTrigger("c1", trigReq);
    expect(invokeMock).toHaveBeenLastCalledWith("create_trigger", {
      connectionId: "c1",
      req: trigReq,
    });

    await api.dropTrigger("c1", "users", "trg1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_trigger", {
      connectionId: "c1",
      schema: null,
      tableName: "users",
      name: "trg1",
      cascade: false,
    });

    await api.dropTrigger("c1", "users", "trg1", "public", true);
    expect(invokeMock).toHaveBeenLastCalledWith("drop_trigger", {
      connectionId: "c1",
      schema: "public",
      tableName: "users",
      name: "trg1",
      cascade: true,
    });

    await api.createView("c1", { name: "v_users", query: "SELECT * FROM users", replace: true });
    expect(invokeMock).toHaveBeenLastCalledWith("create_view", {
      connectionId: "c1",
      req: { name: "v_users", query: "SELECT * FROM users", replace: true },
    });

    await api.getViewDefinition("c1", "v_users");
    expect(invokeMock).toHaveBeenLastCalledWith("get_view_definition", {
      connectionId: "c1",
      schema: null,
      name: "v_users",
    });

    await api.getViewDefinition("c1", "v_users", "public");
    expect(invokeMock).toHaveBeenLastCalledWith("get_view_definition", {
      connectionId: "c1",
      schema: "public",
      name: "v_users",
    });

    await api.dropView("c1", "v_users");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_view", {
      connectionId: "c1",
      schema: null,
      name: "v_users",
      cascade: false,
    });

    await api.dropView("c1", "v_users", "public", true);
    expect(invokeMock).toHaveBeenLastCalledWith("drop_view", {
      connectionId: "c1",
      schema: "public",
      name: "v_users",
      cascade: true,
    });

    const pubReq = {
      name: "pub1",
      allTables: true,
      publishInsert: true,
      publishUpdate: true,
      publishDelete: true,
      publishTruncate: true,
    };
    await api.createPublication("c1", pubReq);
    expect(invokeMock).toHaveBeenLastCalledWith("create_publication", {
      connectionId: "c1",
      req: pubReq,
    });

    await api.dropPublication("c1", "pub1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_publication", {
      connectionId: "c1",
      name: "pub1",
      cascade: false,
    });

    await api.dropPublication("c1", "pub1", true);
    expect(invokeMock).toHaveBeenLastCalledWith("drop_publication", {
      connectionId: "c1",
      name: "pub1",
      cascade: true,
    });

    await api.getPublicationDdl("c1", "pub1");
    expect(invokeMock).toHaveBeenLastCalledWith("get_publication_ddl", {
      connectionId: "c1",
      name: "pub1",
    });

    const subReq = {
      name: "sub1",
      connectionInfo: "host=localhost",
      publications: ["pub1"],
      enabled: true,
      copyData: true,
      createSlot: true,
    };
    await api.createSubscription("c1", subReq);
    expect(invokeMock).toHaveBeenLastCalledWith("create_subscription", {
      connectionId: "c1",
      req: subReq,
    });

    await api.updateSubscription("c1", { name: "sub1", enabled: false });
    expect(invokeMock).toHaveBeenLastCalledWith("update_subscription", {
      connectionId: "c1",
      req: { name: "sub1", enabled: false },
    });

    await api.dropSubscription("c1", "sub1");
    expect(invokeMock).toHaveBeenLastCalledWith("drop_subscription", {
      connectionId: "c1",
      name: "sub1",
      cascade: false,
    });

    await api.dropSubscription("c1", "sub1", true);
    expect(invokeMock).toHaveBeenLastCalledWith("drop_subscription", {
      connectionId: "c1",
      name: "sub1",
      cascade: true,
    });

    await api.setSubscriptionEnabled("c1", "sub1", true);
    expect(invokeMock).toHaveBeenLastCalledWith("set_subscription_enabled", {
      connectionId: "c1",
      name: "sub1",
      enabled: true,
    });

    await api.getSubscriptionDdl("c1", "sub1");
    expect(invokeMock).toHaveBeenLastCalledWith("get_subscription_ddl", {
      connectionId: "c1",
      name: "sub1",
    });

    await api.saveTmpScriptFile("q.sql", "SELECT 1;");
    expect(invokeMock).toHaveBeenLastCalledWith("save_tmp_script_file", {
      fileName: "q.sql",
      content: "SELECT 1;",
    });

    await api.writeScriptFile("/tmp/q.sql", "SELECT 1;");
    expect(invokeMock).toHaveBeenLastCalledWith("write_script_file", {
      path: "/tmp/q.sql",
      content: "SELECT 1;",
    });

    await api.readScriptFile("/tmp/q.sql");
    expect(invokeMock).toHaveBeenLastCalledWith("read_script_file", {
      path: "/tmp/q.sql",
    });

    await api.listScriptBookmarks();
    expect(invokeMock).toHaveBeenLastCalledWith("list_script_bookmarks");

    const bm = {
      id: "b1",
      name: "q.sql",
      filePath: "/tmp/q.sql",
      connectionId: "c1",
      databaseName: "postgres",
      createdAt: "2026-01-01",
    };
    await api.saveScriptBookmark(bm);
    expect(invokeMock).toHaveBeenLastCalledWith("save_script_bookmark", { bookmark: bm });

    await api.deleteScriptBookmark("b1");
    expect(invokeMock).toHaveBeenLastCalledWith("delete_script_bookmark", { bookmarkId: "b1" });

    await api.revealInFileManager("/tmp/q.sql");
    expect(invokeMock).toHaveBeenLastCalledWith("reveal_in_file_manager", { path: "/tmp/q.sql" });
  });
});
