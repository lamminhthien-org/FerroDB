/**
 * @module types
 *
 * Shared TypeScript domain models mirrored with the Rust backend (`src-tauri/src/models.rs`).
 * All IPC request/response payloads use camelCase JSON serialization (`#[serde(rename_all = "camelCase")]`).
 */

/** Supported database engine identifiers. */
export type DbEngine =
  | "postgres"
  | "mysql"
  | "sqlite"
  | "redshift"
  | "mongodb"
  | "documentdb";

export type TransactionMode = "auto" | "manual" | "smart";

export interface ConnectionConfig {
  id: string;
  name: string;
  folder: string; // e.g. "Local", "Online"
  engine: DbEngine;
  driverId: string;
  host?: string;
  port?: number;
  database: string; // file path for sqlite, db name for pg/mysql/redshift
  username?: string;
  password?: string;
  savePassword: boolean;
  hasPassword?: boolean;
  sslMode?: string;
  readOnly?: boolean;
  advanced?: {
    sessionRole?: string;
    localClient?: string;
    showAllDatabases?: boolean;
    showTemplateDatabases?: boolean;
    usePreparedStatements?: boolean;
  };
  driverProperties?: Record<string, string>;
}

export interface ColumnInfo {
  name: string;
  ordinal: number;
  dataType: string;
  length?: number | null;
  notNull: boolean;
  autoIncrement: boolean;
  defaultValue?: string | null;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  description?: string | null;
}

export interface KeyInfo {
  name: string;
  keyType: string; // PRIMARY, UNIQUE
  columns: string[];
}

export interface ForeignKeyInfo {
  name: string;
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
  onUpdate?: string | null;
  onDelete?: string | null;
}

export interface IndexInfo {
  name: string;
  tableName: string;
  unique: boolean;
  columns: string[];
}

export interface TriggerInfo {
  name: string;
  tableName: string;
  timing?: string | null;
  event?: string | null;
  definition?: string | null;
}

export interface EventTriggerInfo {
  name: string;
  event?: string | null;
  functionName?: string | null;
  owner?: string | null;
  enabled?: string | null;
  tags: string[];
}

export interface SubscriptionInfo {
  name: string;
  enabled: boolean;
  connectionInfo?: string | null;
  slotName?: string | null;
  publications: string[];
  owner?: string | null;
  syncCommit?: string | null;
}

export interface SequenceInfo {
  name: string;
  currentValue?: number | null;
}

export interface DataTypeInfo {
  name: string;
  category: "number" | "string" | "binary" | "date" | "boolean" | "other";
}

export interface TableMetadata {
  name: string;
  schema?: string | null;
  tableType: string; // TABLE, VIEW
  description?: string | null;
  columns: ColumnInfo[];
  keys: KeyInfo[];
  foreignKeys: ForeignKeyInfo[];
  indexes: IndexInfo[];
  references: ForeignKeyInfo[];
  triggers: TriggerInfo[];
  ddl: string;
}

export interface ExtensionInfo {
  name: string;
  installed: boolean;
  installedVersion?: string | null;
  defaultVersion?: string | null;
  schema?: string | null;
  status?: string | null; // ACTIVE / DISABLED for MySQL
  extensionType?: string | null; // PLUGIN / COMPONENT / EXTENSION
  library?: string | null;
  license?: string | null;
  description?: string | null;
  relocatable?: boolean | null;
}

export interface DatabasePropertiesInfo {
  name: string;
  description?: string | null;
  dba?: string | null;
  defaultTablespace?: string | null;
  encoding?: string | null;
  collate?: string | null;
  ctype?: string | null;
  isTemplate: boolean;
  allowConnect: boolean;
  connectionLimit: number;
}

export interface SchemaObjectGroup {
  name: string;
  tables: string[];
  foreignTables: string[];
  views: string[];
  materializedViews: string[];
  indexes: IndexInfo[];
  functions: string[];
  sequences: SequenceInfo[];
  triggers: TriggerInfo[];
  dataTypes: DataTypeInfo[];
  aggregateFunctions: string[];
}

export interface DbSettingInfo {
  name: string;
  value: string;
  category?: string | null;
}

export interface DbRoleInfo {
  name: string;
  isSuperuser: boolean;
  canLogin: boolean;
}

export interface RoleDetailInfo {
  oid: number;
  name: string;
  description?: string | null;
  isSuperuser: boolean;
  inherit: boolean;
  createRole: boolean;
  createDb: boolean;
  canLogin: boolean;
  replication: boolean;
  bypassRls: boolean;
  connLimit: number;
  validUntil?: string | null;
  members: string[];
  roles: string[];
  ddl: string;
}

export interface RolePermissionEntry {
  privilege: string;
  granted: boolean;
  withGrant: boolean;
  withHierarchy: boolean;
}

export interface CreateRoleRequest {
  name: string;
  password?: string | null;
  isUser: boolean;
}

export interface UpdateRoleRequest {
  name: string;
  description?: string | null;
  isSuperuser: boolean;
  inherit: boolean;
  createRole: boolean;
  createDb: boolean;
  canLogin: boolean;
  replication: boolean;
  bypassRls: boolean;
  connLimit: number;
  validUntil?: string | null;
  password?: string | null;
}

export interface RolePermissionUpdateRequest {
  roleName: string;
  schema: string;
  objectName: string;
  objectType:
    | "table"
    | "foreignTable"
    | "view"
    | "materializedView"
    | "function"
    | "sequence";
  grants: { privilege: string; withGrant: boolean }[];
  revokes: string[];
}

export interface CreateTablespaceRequest {
  name: string;
  location: string;
  owner?: string | null;
}

export interface CreateEventTriggerRequest {
  name: string;
  event: string;
  functionName: string;
  tags?: string[] | null;
}

export interface CreateFunctionRequest {
  schema?: string | null;
  name: string;
  parameters: string;
  returnType: string;
  language: string;
  body: string;
  replace: boolean;
}

export interface CreateTriggerRequest {
  schema?: string | null;
  tableName: string;
  name: string;
  timing: string;
  events: string[];
  forEach: string;
  functionName?: string | null;
  body?: string | null;
  whenCondition?: string | null;
}

export interface CreateViewRequest {
  schema?: string | null;
  name: string;
  query: string;
  replace: boolean;
}

export interface SchemaMetadata {
  connectionId: string;
  engine: DbEngine;
  databaseName: string;
  databases?: string[];
  tables: string[];
  views: string[];
  indexes: IndexInfo[];
  sequences: SequenceInfo[];
  triggers: TriggerInfo[];
  dataTypes: DataTypeInfo[];
  extensions: ExtensionInfo[];
  schemas?: SchemaObjectGroup[];
  eventTriggers?: string[];
  eventTriggerDetails?: EventTriggerInfo[];
  publications?: string[];
  subscriptions?: string[];
  subscriptionDetails?: SubscriptionInfo[];
  tablespaces?: string[];
  foreignDataWrappers?: string[];
  foreignServers?: string[];
  settings?: DbSettingInfo[];
  roles?: DbRoleInfo[];
  databaseProperties?: DatabasePropertiesInfo | null;
}

export interface QueryColumn {
  name: string;
  dataType: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
}

export interface QueryResult {
  columns: QueryColumn[];
  rows: (string | number | boolean | null)[][];
  rowCount: number;
  affectedRows?: number | null;
  durationMs: number;
  sql: string;
  hasMore?: boolean;
  totalCount?: number | null;
}

export interface DistinctValueCount {
  value: string | null;
  count: number;
}

export interface CellEdit {
  rowPrimaryKey: Record<string, string | number | boolean | null>;
  column: string;
  newValue: string | number | boolean | null;
}

export interface QueryHistoryEntry {
  id: string;
  connectionId: string;
  time: string;
  queryType: string;
  sql: string;
  durationMs: number;
  rows: number;
  result: string; // "Success" or error message
}

export interface DriverInfo {
  id: string;
  name: string;
  engine: DbEngine;
  category: string;
  description: string;
  crateName: string;
  version: string;
  status: "built_in";
  defaultPort?: number | null;
  builtInNative: boolean;
}

export interface SearchHit {
  connectionId: string;
  connectionName: string;
  objectType: string; // Table, Column, View, Index, Row
  objectName: string;
  tableName?: string | null;
  snippet?: string | null;
}

export type SplitDirection = "horizontal" | "vertical";
export type DropPosition = "left" | "right" | "top" | "bottom" | "center";

export interface LeafNode {
  type: "leaf";
  id: string;
  tabIds: string[];
  activeTabId: string | null;
}

export interface SplitNode {
  type: "split";
  id: string;
  direction: SplitDirection;
  ratio: number; // 0.15 .. 0.85
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = LeafNode | SplitNode;

export type TableSubTab = "properties" | "data" | "diagram";

export type TablePropSection =
  | "columns"
  | "keys"
  | "foreignKeys"
  | "indexes"
  | "references"
  | "triggers"
  | "ddl"
  | "virtual";

export type DatabasePropSection =
  | "schemas"
  | "eventTriggers"
  | "publications"
  | "subscriptions"
  | "extensions"
  | "storage"
  | "systemInfo"
  | "roles";

export interface ScriptBookmark {
  id: string;
  name: string;
  filePath: string;
  connectionId: string;
  databaseName: string;
  createdAt: string;
}

export interface EditorTab {
  id: string;
  type: "table" | "sql" | "extensions" | "database" | "role";
  title: string;
  connectionId: string;
  activeSchema?: string;
  tableName?: string;
  roleName?: string;
  sqlContent?: string;
  sqlResult?: QueryResult | null;
  sqlExecutedSql?: string;
  sqlScriptSummary?: string | null;
  sqlError?: string | null;
  filePath?: string;
  isTempFile?: boolean;
  dirty?: boolean;
  initialSubTab?: TableSubTab;
  initialPropSection?: TablePropSection;
  initialDbSection?: DatabasePropSection;
  highlightedIndexName?: string;
  highlightedTriggerName?: string;
  highlightedSubscriptionName?: string;
  navNonce?: number;
}

export interface CreatePublicationRequest {
  name: string;
  allTables: boolean;
  tables?: string[] | null;
  publishInsert: boolean;
  publishUpdate: boolean;
  publishDelete: boolean;
  publishTruncate: boolean;
}

export interface CreateSubscriptionRequest {
  name: string;
  connectionInfo: string;
  publications: string[];
  enabled?: boolean | null;
  copyData?: boolean | null;
  createSlot?: boolean | null;
  slotName?: string | null;
}

export interface UpdateSubscriptionRequest {
  name: string;
  newName?: string | null;
  connectionInfo?: string | null;
  publications?: string[] | null;
  enabled?: boolean | null;
  slotName?: string | null;
  clearSlotName?: boolean | null;
  refreshPublication?: boolean | null;
}
