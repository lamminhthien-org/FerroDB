import type { ColumnInfo, SchemaMetadata, TableMetadata } from "../types";

export const SQL_KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "CREATE",
  "TABLE",
  "ALTER",
  "DROP",
  "INDEX",
  "VIEW",
  "JOIN",
  "INNER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "FULL OUTER JOIN",
  "CROSS JOIN",
  "ON",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS NULL",
  "IS NOT NULL",
  "LIKE",
  "ILIKE",
  "BETWEEN",
  "GROUP BY",
  "ORDER BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "DISTINCT",
  "UNION",
  "UNION ALL",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
  "CAST",
  "EXISTS",
  "WITH",
  "EXPLAIN",
  "ANALYZE",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
];

const RESERVED_ALIAS_WORDS = new Set([
  "WHERE",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "OUTER",
  "CROSS",
  "ON",
  "GROUP",
  "ORDER",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "UNION",
  "SET",
  "VALUES",
  "RETURNING",
  "INTO",
  "SELECT",
  "FROM",
  "AND",
  "OR",
  "AS",
  "USING",
  "NATURAL",
  "FETCH",
  "FOR",
]);

export interface TableReference {
  schema?: string;
  table: string;
  alias?: string;
}

export interface SqlCompletionSuggestion {
  label: string;
  kind:
    | "keyword"
    | "schema"
    | "table"
    | "view"
    | "column"
    | "function"
    | "sequence";
  insertText: string;
  detail: string;
  documentation?: string;
  sortText: string;
}

function stripQuotes(ident: string): string {
  const trimmed = ident.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("`") && trimmed.endsWith("`"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Extract the SQL statement around a cursor offset (delimited by `;`).
 */
export function extractCurrentStatement(fullSql: string, offset: number): string {
  const before = fullSql.slice(0, offset);
  const after = fullSql.slice(offset);
  const startIdx = before.lastIndexOf(";") + 1;
  const nextSemi = after.indexOf(";");
  const endIdx = nextSemi === -1 ? fullSql.length : offset + nextSemi;
  return fullSql.slice(startIdx, endIdx);
}

/**
 * Extract table references and optional aliases from a SQL statement.
 * Supports FROM, JOIN, UPDATE, INSERT INTO, with optional schema qualification.
 */
export function extractTableReferences(sql: string): TableReference[] {
  const refs: TableReference[] = [];
  const seen = new Set<string>();

  // Remove line & block comments and string literals to avoid false positives
  const cleaned = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, "''");

  const ident = `(?:"[^"]+"|\`[^\`]+\`|[A-Za-z_][A-Za-z0-9_$]*)`;
  const qualified = `(${ident})(?:\\s*\\.\\s*(${ident}))?`;
  const aliasPart = `(?:\\s+(?:AS\\s+)?(${ident}))?`;

  const pattern = new RegExp(
    `\\b(?:FROM|JOIN|UPDATE|INTO)\\s+${qualified}${aliasPart}`,
    "gi"
  );

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned)) !== null) {
    const first = stripQuotes(match[1]);
    const second = match[2] ? stripQuotes(match[2]) : undefined;
    const rawAlias = match[3] ? stripQuotes(match[3]) : undefined;

    const schema = second ? first : undefined;
    const table = second ?? first;

    if (!table || RESERVED_ALIAS_WORDS.has(table.toUpperCase())) continue;

    const alias =
      rawAlias && !RESERVED_ALIAS_WORDS.has(rawAlias.toUpperCase())
        ? rawAlias
        : undefined;

    const key = `${(schema ?? "").toLowerCase()}.${table.toLowerCase()}::${(
      alias ?? ""
    ).toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({ schema, table, alias });
    }
  }

  return refs;
}

/**
 * Determine the effective active schema name for a SchemaMetadata object.
 */
export function resolveActiveSchemaName(
  meta: SchemaMetadata | null,
  activeSchema?: string
): string | undefined {
  if (!meta) return activeSchema;
  if (activeSchema && meta.schemas?.some((s) => s.name === activeSchema)) {
    return activeSchema;
  }
  if (meta.schemas && meta.schemas.length > 0) {
    return (
      meta.schemas.find((s) => s.name === "public")?.name ??
      meta.schemas[0].name
    );
  }
  return activeSchema;
}

/**
 * Format a column's detail string for completion UI.
 */
function formatColumnDetail(col: ColumnInfo, tableName: string): string {
  const tags: string[] = [];
  if (col.isPrimaryKey) tags.push("PK");
  if (col.isForeignKey) tags.push("FK");
  if (col.notNull) tags.push("NOT NULL");
  const suffix = tags.length > 0 ? ` [${tags.join(", ")}]` : "";
  return `${tableName}.${col.name} : ${col.dataType}${suffix}`;
}

/**
 * Build schema- and column-aware SQL completion suggestions.
 */
export async function buildSqlCompletions(params: {
  fullSql: string;
  textBeforeCursor: string;
  cursorOffset: number;
  schemaMetadata: SchemaMetadata | null;
  activeSchema?: string;
  getTableMetadata: (tableKey: string) => Promise<TableMetadata | null>;
}): Promise<SqlCompletionSuggestion[]> {
  const {
    fullSql,
    textBeforeCursor,
    cursorOffset,
    schemaMetadata,
    activeSchema,
    getTableMetadata,
  } = params;

  const effectiveSchema = resolveActiveSchemaName(schemaMetadata, activeSchema);
  const currentStmt = extractCurrentStatement(fullSql, cursorOffset);
  const tableRefs = extractTableReferences(currentStmt);

  const suggestions: SqlCompletionSuggestion[] = [];
  const addedKeys = new Set<string>();
  const pushUnique = (item: SqlCompletionSuggestion) => {
    const k = `${item.kind}:${item.label.toLowerCase()}:${item.detail.toLowerCase()}`;
    if (!addedKeys.has(k)) {
      addedKeys.add(k);
      suggestions.push(item);
    }
  };

  // 1. Check for dot completion: `schema.table.` or `identifier.`
  const dotMatch = textBeforeCursor.match(
    /(?:("[^"]+"|`[^`]+`|[A-Za-z_][A-Za-z0-9_$]*)\s*\.\s*)?("[^"]+"|`[^`]+`|[A-Za-z_][A-Za-z0-9_$]*)\s*\.\s*[A-Za-z0-9_$"]*$/
  );

  if (dotMatch) {
    const outerIdent = dotMatch[1] ? stripQuotes(dotMatch[1]) : undefined;
    const innerIdent = stripQuotes(dotMatch[2]);

    // Case A: `schema.` (no outerIdent, and innerIdent matches a schema name)
    if (!outerIdent && schemaMetadata?.schemas) {
      const matchedSchema = schemaMetadata.schemas.find(
        (s) => s.name.toLowerCase() === innerIdent.toLowerCase()
      );
      if (matchedSchema) {
        for (const t of matchedSchema.tables ?? []) {
          pushUnique({
            label: t,
            kind: "table",
            insertText: t,
            detail: `Table (${matchedSchema.name}@${schemaMetadata.databaseName})`,
            sortText: `0_${t}`,
          });
        }
        for (const ft of matchedSchema.foreignTables ?? []) {
          pushUnique({
            label: ft,
            kind: "table",
            insertText: ft,
            detail: `Foreign Table (${matchedSchema.name}@${schemaMetadata.databaseName})`,
            sortText: `0_${ft}`,
          });
        }
        for (const v of matchedSchema.views ?? []) {
          pushUnique({
            label: v,
            kind: "view",
            insertText: v,
            detail: `View (${matchedSchema.name}@${schemaMetadata.databaseName})`,
            sortText: `1_${v}`,
          });
        }
        for (const mv of matchedSchema.materializedViews ?? []) {
          pushUnique({
            label: mv,
            kind: "view",
            insertText: mv,
            detail: `Materialized View (${matchedSchema.name}@${schemaMetadata.databaseName})`,
            sortText: `1_${mv}`,
          });
        }
        for (const fn of matchedSchema.functions ?? []) {
          pushUnique({
            label: fn,
            kind: "function",
            insertText: fn,
            detail: `Function (${matchedSchema.name})`,
            sortText: `2_${fn}`,
          });
        }
        for (const seq of matchedSchema.sequences ?? []) {
          const seqName = typeof seq === "string" ? seq : seq.name;
          pushUnique({
            label: seqName,
            kind: "sequence",
            insertText: seqName,
            detail: `Sequence (${matchedSchema.name})`,
            sortText: `3_${seqName}`,
          });
        }
        return suggestions;
      }
    }

    // Case B: `alias.` or `table.` or `schema.table.` -> suggest columns/properties!
    let targetSchema = outerIdent;
    let targetTable = innerIdent;

    if (!outerIdent) {
      const aliasRef = tableRefs.find(
        (r) =>
          (r.alias && r.alias.toLowerCase() === innerIdent.toLowerCase()) ||
          r.table.toLowerCase() === innerIdent.toLowerCase()
      );
      if (aliasRef) {
        targetSchema = aliasRef.schema ?? effectiveSchema;
        targetTable = aliasRef.table;
      } else {
        targetSchema = effectiveSchema;
      }
    }

    const tableKey =
      targetSchema &&
      (schemaMetadata?.engine === "postgres" ||
        schemaMetadata?.engine === "redshift")
        ? `${targetSchema}.${targetTable}`
        : targetTable;

    const tableMeta = await getTableMetadata(tableKey);
    if (tableMeta && tableMeta.columns.length > 0) {
      for (const col of tableMeta.columns) {
        pushUnique({
          label: col.name,
          kind: "column",
          insertText: col.name,
          detail: formatColumnDetail(col, targetTable),
          documentation: col.description ?? undefined,
          sortText: `0_${String(col.ordinal).padStart(4, "0")}_${col.name}`,
        });
      }
      return suggestions;
    }
  }

  // 2. Detect whether cursor is in a table-name position (FROM / JOIN / INTO / UPDATE / TABLE)
  const beforeWord = textBeforeCursor.replace(/[A-Za-z0-9_$"]*$/, "").trimEnd();
  const isTablePosition = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|TRUNCATE)\s*$/i.test(
    beforeWord
  );

  // 3. If NOT in table-only position and we have referenced tables, suggest their columns!
  if (!isTablePosition && tableRefs.length > 0) {
    const uniqueTargets = new Map<
      string,
      { tableKey: string; displayName: string }
    >();
    for (const ref of tableRefs) {
      const refSchema = ref.schema ?? effectiveSchema;
      const tableKey =
        refSchema &&
        (schemaMetadata?.engine === "postgres" ||
          schemaMetadata?.engine === "redshift")
          ? `${refSchema}.${ref.table}`
          : ref.table;
      if (!uniqueTargets.has(tableKey.toLowerCase())) {
        uniqueTargets.set(tableKey.toLowerCase(), {
          tableKey,
          displayName: ref.alias ?? ref.table,
        });
      }
    }

    const loadedMetas = await Promise.all(
      Array.from(uniqueTargets.values()).map(async (t) => ({
        displayName: t.displayName,
        meta: await getTableMetadata(t.tableKey),
      }))
    );

    for (const { displayName, meta } of loadedMetas) {
      if (!meta) continue;
      for (const col of meta.columns) {
        pushUnique({
          label: col.name,
          kind: "column",
          insertText: col.name,
          detail: formatColumnDetail(col, displayName),
          documentation: col.description ?? undefined,
          sortText: `0_${col.name}`,
        });
      }
    }
  }

  // 4. Add tables, views, schemas, sequences, functions from SchemaMetadata
  if (schemaMetadata) {
    const dbLabel = schemaMetadata.databaseName;
    const schemaGroups = schemaMetadata.schemas ?? [];

    if (schemaGroups.length > 0) {
      const activeGroup = schemaGroups.find((s) => s.name === effectiveSchema);

      // Active schema objects get top priority
      if (activeGroup) {
        const prefix = isTablePosition ? "0_" : "1_";
        for (const t of activeGroup.tables ?? []) {
          pushUnique({
            label: t,
            kind: "table",
            insertText: t,
            detail: `Table (${activeGroup.name}@${dbLabel})`,
            sortText: `${prefix}a_${t}`,
          });
        }
        for (const ft of activeGroup.foreignTables ?? []) {
          pushUnique({
            label: ft,
            kind: "table",
            insertText: ft,
            detail: `Foreign Table (${activeGroup.name}@${dbLabel})`,
            sortText: `${prefix}a_${ft}`,
          });
        }
        for (const v of activeGroup.views ?? []) {
          pushUnique({
            label: v,
            kind: "view",
            insertText: v,
            detail: `View (${activeGroup.name}@${dbLabel})`,
            sortText: `${prefix}b_${v}`,
          });
        }
        for (const mv of activeGroup.materializedViews ?? []) {
          pushUnique({
            label: mv,
            kind: "view",
            insertText: mv,
            detail: `Materialized View (${activeGroup.name}@${dbLabel})`,
            sortText: `${prefix}b_${mv}`,
          });
        }
        if (!isTablePosition) {
          for (const fn of activeGroup.functions ?? []) {
            pushUnique({
              label: fn,
              kind: "function",
              insertText: fn,
              detail: `Function (${activeGroup.name}@${dbLabel})`,
              sortText: `3_${fn}`,
            });
          }
          for (const seq of activeGroup.sequences ?? []) {
            const seqName = typeof seq === "string" ? seq : seq.name;
            pushUnique({
              label: seqName,
              kind: "sequence",
              insertText: seqName,
              detail: `Sequence (${activeGroup.name}@${dbLabel})`,
              sortText: `3_${seqName}`,
            });
          }
        }
      }

      // Suggest schema names (for schema.table qualification)
      for (const sc of schemaGroups) {
        pushUnique({
          label: sc.name,
          kind: "schema",
          insertText: sc.name,
          detail: `Schema (${dbLabel})`,
          sortText: `${isTablePosition ? "1_" : "2_"}_${sc.name}`,
        });
      }

      // Suggest tables from other schemas as schema.table
      for (const sc of schemaGroups) {
        if (sc.name === effectiveSchema) continue;
        for (const t of sc.tables ?? []) {
          const qualified = `${sc.name}.${t}`;
          pushUnique({
            label: qualified,
            kind: "table",
            insertText: qualified,
            detail: `Table (${sc.name}@${dbLabel})`,
            sortText: `2_${qualified}`,
          });
        }
        for (const v of sc.views ?? []) {
          const qualified = `${sc.name}.${v}`;
          pushUnique({
            label: qualified,
            kind: "view",
            insertText: qualified,
            detail: `View (${sc.name}@${dbLabel})`,
            sortText: `2_${qualified}`,
          });
        }
      }
    } else {
      // Flat schema (SQLite / MySQL)
      const prefix = isTablePosition ? "0_" : "1_";
      for (const t of schemaMetadata.tables ?? []) {
        pushUnique({
          label: t,
          kind: "table",
          insertText: t,
          detail: `Table (${dbLabel})`,
          sortText: `${prefix}a_${t}`,
        });
      }
      for (const v of schemaMetadata.views ?? []) {
        pushUnique({
          label: v,
          kind: "view",
          insertText: v,
          detail: `View (${dbLabel})`,
          sortText: `${prefix}b_${v}`,
        });
      }
      if (!isTablePosition) {
        for (const seq of schemaMetadata.sequences ?? []) {
          pushUnique({
            label: seq.name,
            kind: "sequence",
            insertText: seq.name,
            detail: `Sequence (${dbLabel})`,
            sortText: `3_${seq.name}`,
          });
        }
      }
    }
  }

  // 5. SQL Keywords
  for (const kw of SQL_KEYWORDS) {
    pushUnique({
      label: kw,
      kind: "keyword",
      insertText: kw,
      detail: "SQL Keyword",
      sortText: `4_${kw}`,
    });
  }

  return suggestions;
}
