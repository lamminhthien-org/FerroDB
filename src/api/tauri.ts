/**
 * @module api/tauri
 *
 * Typed IPC wrapper around Tauri's `invoke` bridge.
 * Every method maps 1-to-1 to a `#[tauri::command]` handler registered in
 * `src-tauri/src/commands/mod.rs` and `src-tauri/src/lib.rs`.
 *
 * @example
 * ```ts
 * import { api } from "../api/tauri";
 *
 * const connections = await api.listConnections();
 * const schema = await api.connectDb(connections[0].id);
 * const result = await api.executeSql(connections[0].id, "SELECT 1;");
 * ```
 */
import { invoke } from "@tauri-apps/api/core";
import type {
  CellEdit,
  ConnectionConfig,
  CreateEventTriggerRequest,
  CreateFunctionRequest,
  CreatePublicationRequest,
  CreateRoleRequest,
  CreateSubscriptionRequest,
  CreateTablespaceRequest,
  CreateTriggerRequest,
  CreateViewRequest,
  DistinctValueCount,
  DriverInfo,
  ExtensionInfo,
  QueryHistoryEntry,
  QueryResult,
  RoleDetailInfo,
  RolePermissionEntry,
  RolePermissionUpdateRequest,
  SchemaMetadata,
  ScriptBookmark,
  SearchHit,
  TableMetadata,
  TransactionMode,
  UpdateRoleRequest,
  UpdateSubscriptionRequest,
} from "../types";

export const api = {
  // Connections
  listConnections: () => invoke<ConnectionConfig[]>("list_connections"),
  saveConnection: (config: ConnectionConfig) =>
    invoke<ConnectionConfig>("save_connection", { config }),
  deleteConnection: (connectionId: string) =>
    invoke<void>("delete_connection", { connectionId }),
  testConnection: (config: ConnectionConfig) =>
    invoke<string>("test_connection", { config }),
  connectDb: (connectionId: string) =>
    invoke<SchemaMetadata>("connect_db", { connectionId }),
  disconnectDb: (connectionId: string) =>
    invoke<void>("disconnect_db", { connectionId }),
  switchDatabase: (connectionId: string, database: string) =>
    invoke<SchemaMetadata>("switch_database", { connectionId, database }),

  // Metadata
  getSchemaMetadata: (connectionId: string) =>
    invoke<SchemaMetadata>("get_schema_metadata", { connectionId }),
  getTableMetadata: (connectionId: string, tableName: string) =>
    invoke<TableMetadata>("get_table_metadata", { connectionId, tableName }),

  // Data & Queries
  queryTableData: (params: {
    connectionId: string;
    tableName: string;
    whereClause?: string;
    orderBy?: string;
    limit: number;
    offset: number;
  }) => invoke<QueryResult>("query_table_data", params),
  getDistinctValues: (
    connectionId: string,
    tableName: string,
    columnName: string
  ) =>
    invoke<DistinctValueCount[]>("get_distinct_values", {
      connectionId,
      tableName,
      columnName,
    }),
  executeSql: (connectionId: string, sql: string, schema?: string) =>
    invoke<QueryResult>(
      "execute_sql",
      schema ? { connectionId, sql, schema } : { connectionId, sql }
    ),
  applyTableEdits: (
    connectionId: string,
    tableName: string,
    edits: CellEdit[],
    inserts: Record<string, string | number | boolean | null>[],
    deletes: Record<string, string | number | boolean | null>[]
  ) =>
    invoke<string[]>("apply_table_edits", {
      connectionId,
      tableName,
      edits,
      inserts,
      deletes,
    }),

  // Transactions & History
  setTransactionMode: (connectionId: string, mode: TransactionMode) =>
    invoke<void>("set_transaction_mode", { connectionId, mode }),
  commitTransaction: (connectionId: string) =>
    invoke<void>("commit_transaction", { connectionId }),
  rollbackTransaction: (connectionId: string) =>
    invoke<void>("rollback_transaction", { connectionId }),
  getQueryHistory: (connectionId?: string, search?: string) =>
    invoke<QueryHistoryEntry[]>("get_query_history", { connectionId, search }),

  // Extensions (PostgreSQL & MySQL)
  listExtensions: (connectionId: string) =>
    invoke<ExtensionInfo[]>("list_extensions", { connectionId }),
  installExtension: (connectionId: string, name: string, schema?: string) =>
    invoke<string>("install_extension", { connectionId, name, schema }),
  updateExtension: (connectionId: string, name: string) =>
    invoke<string>("update_extension", { connectionId, name }),
  dropExtension: (connectionId: string, name: string) =>
    invoke<string>("drop_extension", { connectionId, name }),

  // Built-in Native Rust Drivers
  listDrivers: () => invoke<DriverInfo[]>("list_drivers"),

  // Search
  searchDatabase: (params: {
    connectionIds: string[];
    query: string;
    mode: "metadata" | "fulltext";
    maxRows: number;
    caseSensitive: boolean;
  }) => invoke<SearchHit[]>("search_database", params),

  // PostgreSQL Roles
  getRoleDetails: (connectionId: string, roleName: string) =>
    invoke<RoleDetailInfo>("get_role_details", { connectionId, roleName }),
  createRole: (connectionId: string, req: CreateRoleRequest) =>
    invoke<string>("create_role", { connectionId, req }),
  updateRole: (connectionId: string, req: UpdateRoleRequest) =>
    invoke<string>("update_role", { connectionId, req }),
  dropRole: (connectionId: string, roleName: string) =>
    invoke<string>("drop_role", { connectionId, roleName }),
  setRoleMembership: (
    connectionId: string,
    roleName: string,
    memberName: string,
    grant: boolean
  ) =>
    invoke<string>("set_role_membership", {
      connectionId,
      roleName,
      memberName,
      grant,
    }),
  getRolePermissions: (
    connectionId: string,
    roleName: string,
    schema: string,
    objectName: string,
    objectType: string
  ) =>
    invoke<RolePermissionEntry[]>("get_role_permissions", {
      connectionId,
      roleName,
      schema,
      objectName,
      objectType,
    }),
  updateRolePermissions: (
    connectionId: string,
    req: RolePermissionUpdateRequest
  ) => invoke<string>("update_role_permissions", { connectionId, req }),

  // PostgreSQL Tablespaces
  createTablespace: (connectionId: string, req: CreateTablespaceRequest) =>
    invoke<string>("create_tablespace", { connectionId, req }),
  dropTablespace: (connectionId: string, name: string) =>
    invoke<string>("drop_tablespace", { connectionId, name }),

  // PostgreSQL Event Triggers
  createEventTrigger: (connectionId: string, req: CreateEventTriggerRequest) =>
    invoke<string>("create_event_trigger", { connectionId, req }),
  dropEventTrigger: (connectionId: string, name: string) =>
    invoke<string>("drop_event_trigger", { connectionId, name }),

  // Stored Functions & Table Triggers
  createFunction: (connectionId: string, req: CreateFunctionRequest) =>
    invoke<string>("create_function", { connectionId, req }),
  dropFunction: (
    connectionId: string,
    name: string,
    schema?: string | null,
    cascade?: boolean
  ) =>
    invoke<string>("drop_function", {
      connectionId,
      schema: schema ?? null,
      name,
      cascade: cascade ?? false,
    }),
  createTrigger: (connectionId: string, req: CreateTriggerRequest) =>
    invoke<string>("create_trigger", { connectionId, req }),
  dropTrigger: (
    connectionId: string,
    tableName: string,
    name: string,
    schema?: string | null,
    cascade?: boolean
  ) =>
    invoke<string>("drop_trigger", {
      connectionId,
      schema: schema ?? null,
      tableName,
      name,
      cascade: cascade ?? false,
    }),

  // Views
  createView: (connectionId: string, req: CreateViewRequest) =>
    invoke<string>("create_view", { connectionId, req }),
  getViewDefinition: (
    connectionId: string,
    name: string,
    schema?: string | null
  ) =>
    invoke<string>("get_view_definition", {
      connectionId,
      schema: schema ?? null,
      name,
    }),
  dropView: (
    connectionId: string,
    name: string,
    schema?: string | null,
    cascade?: boolean
  ) =>
    invoke<string>("drop_view", {
      connectionId,
      schema: schema ?? null,
      name,
      cascade: cascade ?? false,
    }),

  // PostgreSQL Publications & Subscriptions
  createPublication: (connectionId: string, req: CreatePublicationRequest) =>
    invoke<string>("create_publication", { connectionId, req }),
  dropPublication: (connectionId: string, name: string, cascade?: boolean) =>
    invoke<string>("drop_publication", {
      connectionId,
      name,
      cascade: cascade ?? false,
    }),
  getPublicationDdl: (connectionId: string, name: string) =>
    invoke<string>("get_publication_ddl", { connectionId, name }),
  createSubscription: (connectionId: string, req: CreateSubscriptionRequest) =>
    invoke<string>("create_subscription", { connectionId, req }),
  updateSubscription: (connectionId: string, req: UpdateSubscriptionRequest) =>
    invoke<string>("update_subscription", { connectionId, req }),
  dropSubscription: (connectionId: string, name: string, cascade?: boolean) =>
    invoke<string>("drop_subscription", {
      connectionId,
      name,
      cascade: cascade ?? false,
    }),
  setSubscriptionEnabled: (
    connectionId: string,
    name: string,
    enabled: boolean
  ) =>
    invoke<string>("set_subscription_enabled", {
      connectionId,
      name,
      enabled,
    }),
  getSubscriptionDdl: (connectionId: string, name: string) =>
    invoke<string>("get_subscription_ddl", { connectionId, name }),

  // SQL Script Files & Bookmarks
  saveTmpScriptFile: (fileName: string, content: string) =>
    invoke<string>("save_tmp_script_file", { fileName, content }),
  writeScriptFile: (path: string, content: string) =>
    invoke<string>("write_script_file", { path, content }),
  readScriptFile: (path: string) =>
    invoke<string>("read_script_file", { path }),
  listScriptBookmarks: () =>
    invoke<ScriptBookmark[]>("list_script_bookmarks"),
  saveScriptBookmark: (bookmark: ScriptBookmark) =>
    invoke<ScriptBookmark>("save_script_bookmark", { bookmark }),
  deleteScriptBookmark: (bookmarkId: string) =>
    invoke<void>("delete_script_bookmark", { bookmarkId }),
  revealInFileManager: (path: string) =>
    invoke<void>("reveal_in_file_manager", { path }),
};
