import { invoke } from "@tauri-apps/api/core";
import type {
  CellEdit,
  ConnectionConfig,
  CreateEventTriggerRequest,
  CreateRoleRequest,
  CreateTablespaceRequest,
  DistinctValueCount,
  DriverInfo,
  ExtensionInfo,
  QueryHistoryEntry,
  QueryResult,
  RoleDetailInfo,
  RolePermissionEntry,
  RolePermissionUpdateRequest,
  SchemaMetadata,
  SearchHit,
  TableMetadata,
  TransactionMode,
  UpdateRoleRequest,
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
  executeSql: (connectionId: string, sql: string) =>
    invoke<QueryResult>("execute_sql", { connectionId, sql }),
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

  // Driver Manager (Download / Update)
  listDrivers: () => invoke<DriverInfo[]>("list_drivers"),
  checkDriverUpdates: () => invoke<DriverInfo[]>("check_driver_updates"),
  downloadOrUpdateDriver: (driverId: string) =>
    invoke<DriverInfo>("download_or_update_driver", { driverId }),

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
};
