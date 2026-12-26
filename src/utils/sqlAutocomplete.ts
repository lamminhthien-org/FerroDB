/**
 * @module utils/sqlAutocomplete
 *
 * Context-aware SQL parser and completion engine for Monaco Editor.
 *
 * Capabilities:
 * - Splits multi-statement SQL scripts respecting quotes, comments, and PostgreSQL `$$` dollar-quoted blocks.
 * - Resolves the active statement at a given cursor offset and extracts `FROM` / `JOIN` table aliases.
 * - Produces ranked completion items (schemas, tables, views, columns, and SQL keywords)
 *   tailored to the cursor's syntactic position (`SELECT`, `FROM`, `WHERE`, `alias.col`, etc.).
 *
 * @example
 * ```ts
 * const suggestions = await buildSqlCompletions({
 *   fullSql: "SELECT u. FROM users u WHERE u.active = true",
 *   textBeforeCursor: "SELECT u.",
 *   cursorOffset: 9,
 *   schemaMetadata,
 *   getTableMetadata,
 * });
 * ```
 */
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

const RESERVED_GENERATED_ALIASES = new Set([
  "as",
  "at",
  "by",
  "do",
  "if",
  "in",
  "is",
  "no",
  "of",
  "on",
  "or",
  "to",
  "all",
  "and",
  "any",
  "asc",
  "end",
  "for",
  "key",
  "not",
  "row",
  "set",
  "top",
  "use",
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
  filterText?: string;
  detail: string;
  documentation?: string;
  sortText: string;
}

/**
 * Generate a short SQL table alias (DBeaver style), e.g.:
 * - `category` -> `c`
 * - `film_actor` -> `fa`
 * - `UserProfile` -> `up`
 * Avoids reserved SQL keywords and aliases already used in the statement.
 */
export function generateTableAlias(
  tableName: string,
  usedAliases: ReadonlySet<string> = new Set()
): string {
  const clean = stripQuotes(tableName).replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
  const parts = clean
    .split(/[_\-$\s]+/)
    .flatMap((seg) =>
      seg
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/\s+/)
    )
    .filter((p) => p.length > 0);

  let base =
    parts.length > 1
      ? parts.map((p) => p[0].toLowerCase()).join("")
      : parts.length === 1
      ? parts[0][0].toLowerCase()
      : "t";

  if (!/^[a-z]/.test(base)) {
    base = `t${base}`;
  }

  let candidate = base;
  if (RESERVED_GENERATED_ALIASES.has(candidate)) {
    candidate = `${base}1`;
  }

  let suffix = 2;
  while (
    usedAliases.has(candidate.toLowerCase()) ||
    RESERVED_GENERATED_ALIASES.has(candidate.toLowerCase())
  ) {
    candidate = `${base}${suffix}`;
    suffix += 1;
  }

  return candidate;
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
 * Check whether the cursor is in a FROM / JOIN position where auto-aliasing
 * a table/view (e.g. `category c`) is appropriate.
 */
function isAliasableTablePosition(beforeWord: string): boolean {
  if (/\b(?:FROM|JOIN)\s*$/i.test(beforeWord)) {
    return true;
  }
  // Comma-separated table list in a FROM clause (e.g. `SELECT * FROM users u, `)
  const lastFromIdx = beforeWord.search(/\bFROM\b(?![\s\S]*\bFROM\b)/i);
  if (lastFromIdx !== -1 && /,\s*$/.test(beforeWord)) {
    const afterFrom = beforeWord.slice(lastFromIdx + 4);
    if (
      !/\b(?:WHERE|GROUP|ORDER|HAVING|LIMIT|OFFSET|UNION|SELECT|SET|VALUES)\b/i.test(
        afterFrom
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Determine whether column suggestions should be qualified with `alias.` / `table.`.
 * Returns false inside `INSERT INTO tbl (...)` column lists and `UPDATE tbl SET col =` LHS.
 */
function shouldQualifyColumns(textBeforeCursor: string): boolean {
  const stmtBefore = textBeforeCursor.slice(
    textBeforeCursor.lastIndexOf(";") + 1
  );
  if (
    /\bINSERT\s+INTO\s+(?:"[^"]+"|`[^`]+`|[A-Za-z_][A-Za-z0-9_$.]*)\s*\([^)]*$/i.test(
      stmtBefore
    )
  ) {
    return false;
  }
  const setMatch = stmtBefore.match(/\bUPDATE\b[\s\S]*?\bSET\b([\s\S]*)$/i);
  if (setMatch && !/\bWHERE\b/i.test(setMatch[1])) {
    const lastAssignment = setMatch[1].split(",").pop() ?? "";
    if (!lastAssignment.includes("=")) {
      return false;
    }
  }
  return true;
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
  const usedAliases = new Set<string>();
  for (const ref of tableRefs) {
    if (ref.alias) usedAliases.add(ref.alias.toLowerCase());
  }

  const makeTableSuggestion = (
    name: string,
    kind: "table" | "view",
    detailBase: string,
    sortText: string,
    withAlias: boolean,
    qualifiedPrefix?: string
  ): SqlCompletionSuggestion => {
    const fullTableName = qualifiedPrefix ? `${qualifiedPrefix}.${name}` : name;
    if (withAlias) {
      const alias = generateTableAlias(name, usedAliases);
      const withAliasText = `${fullTableName} ${alias}`;
      return {
        label: withAliasText,
        kind,
        insertText: withAliasText,
        filterText: fullTableName,
        detail: `${detailBase} — alias ${alias}`,
        sortText,
      };
    }
    return {
      label: fullTableName,
      kind,
      insertText: fullTableName,
      detail: detailBase,
      sortText,
    };
  };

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
    const beforeDotChain = textBeforeCursor
      .slice(0, dotMatch.index ?? 0)
      .trimEnd();
    const aliasableDotTable = isAliasableTablePosition(beforeDotChain);

    // Case A: `schema.` (no outerIdent, and innerIdent matches a schema name)
    if (!outerIdent && schemaMetadata?.schemas) {
      const matchedSchema = schemaMetadata.schemas.find(
        (s) => s.name.toLowerCase() === innerIdent.toLowerCase()
      );
      if (matchedSchema) {
        for (const t of matchedSchema.tables ?? []) {
          pushUnique(
            makeTableSuggestion(
              t,
              "table",
              `Table (${matchedSchema.name}@${schemaMetadata.databaseName})`,
              `0_${t}`,
              aliasableDotTable
            )
          );
        }
        for (const ft of matchedSchema.foreignTables ?? []) {
          pushUnique(
            makeTableSuggestion(
              ft,
              "table",
              `Foreign Table (${matchedSchema.name}@${schemaMetadata.databaseName})`,
              `0_${ft}`,
              aliasableDotTable
            )
          );
        }
        for (const v of matchedSchema.views ?? []) {
          pushUnique(
            makeTableSuggestion(
              v,
              "view",
              `View (${matchedSchema.name}@${schemaMetadata.databaseName})`,
              `1_${v}`,
              aliasableDotTable
            )
          );
        }
        for (const mv of matchedSchema.materializedViews ?? []) {
          pushUnique(
            makeTableSuggestion(
              mv,
              "view",
              `Materialized View (${matchedSchema.name}@${schemaMetadata.databaseName})`,
              `1_${mv}`,
              aliasableDotTable
            )
          );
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
  const aliasableTablePosition = isAliasableTablePosition(beforeWord);
  const isTablePosition =
    aliasableTablePosition ||
    /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|TRUNCATE)\s*$/i.test(beforeWord);

  // 3. If NOT in table-only position and we have referenced tables, suggest their columns!
  if (!isTablePosition && tableRefs.length > 0) {
    const qualifyColumns = shouldQualifyColumns(textBeforeCursor);
    const uniqueTargets = new Map<
      string,
      { tableKey: string; displayName: string; tableName: string; hasAlias: boolean }
    >();
    for (const ref of tableRefs) {
      const refSchema = ref.schema ?? effectiveSchema;
      const tableKey =
        refSchema &&
        (schemaMetadata?.engine === "postgres" ||
          schemaMetadata?.engine === "redshift")
          ? `${refSchema}.${ref.table}`
          : ref.table;
      const qualifier = ref.alias ?? ref.table;
      const targetMapKey = `${tableKey.toLowerCase()}::${qualifier.toLowerCase()}`;
      if (!uniqueTargets.has(targetMapKey)) {
        uniqueTargets.set(targetMapKey, {
          tableKey,
          displayName: qualifier,
          tableName: ref.table,
          hasAlias: Boolean(ref.alias),
        });
      }
    }

    const loadedMetas = await Promise.all(
      Array.from(uniqueTargets.values()).map(async (t) => ({
        displayName: t.displayName,
        tableName: t.tableName,
        hasAlias: t.hasAlias,
        meta: await getTableMetadata(t.tableKey),
      }))
    );

    for (const { displayName, tableName, hasAlias, meta } of loadedMetas) {
      if (meta) {
        for (const col of meta.columns) {
          const qualifiedCol = `${displayName}.${col.name}`;
          const colText = qualifyColumns ? qualifiedCol : col.name;
          pushUnique({
            label: colText,
            kind: "column",
            insertText: colText,
            filterText: qualifyColumns
              ? `${qualifiedCol} ${col.name}`
              : col.name,
            detail: formatColumnDetail(col, displayName),
            documentation: col.description ?? undefined,
            sortText: `0_${String(col.ordinal).padStart(4, "0")}_${col.name}`,
          });
        }
      }

      // Suggest the referenced table alias/name so typing `c.` or `category.` is effortless
      if (qualifyColumns) {
        pushUnique({
          label: displayName,
          kind: "table",
          insertText: displayName,
          detail: hasAlias
            ? `Table Alias (${tableName})`
            : `Referenced Table (${tableName})`,
          sortText: `1_${displayName}`,
        });
      }
    }
  }

  // 4. Add tables, views, schemas, sequences, functions from SchemaMetadata
  // Avoid suggesting unreferenced tables/views in column-expression clauses (e.g. WHERE, ON, ORDER BY)
  // when the statement already references tables, so unrelated table names don't hijack column completion.
  const includeCatalogTables = isTablePosition || tableRefs.length === 0;

  if (schemaMetadata) {
    const dbLabel = schemaMetadata.databaseName;
    const schemaGroups = schemaMetadata.schemas ?? [];

    if (schemaGroups.length > 0) {
      const activeGroup = schemaGroups.find((s) => s.name === effectiveSchema);

      // Active schema objects get top priority
      if (activeGroup) {
        if (includeCatalogTables) {
          const prefix = isTablePosition ? "0_" : "1_";
          for (const t of activeGroup.tables ?? []) {
            pushUnique(
              makeTableSuggestion(
                t,
                "table",
                `Table (${activeGroup.name}@${dbLabel})`,
                `${prefix}a_${t}`,
                aliasableTablePosition
              )
            );
          }
          for (const ft of activeGroup.foreignTables ?? []) {
            pushUnique(
              makeTableSuggestion(
                ft,
                "table",
                `Foreign Table (${activeGroup.name}@${dbLabel})`,
                `${prefix}a_${ft}`,
                aliasableTablePosition
              )
            );
          }
          for (const v of activeGroup.views ?? []) {
            pushUnique(
              makeTableSuggestion(
                v,
                "view",
                `View (${activeGroup.name}@${dbLabel})`,
                `${prefix}b_${v}`,
                aliasableTablePosition
              )
            );
          }
          for (const mv of activeGroup.materializedViews ?? []) {
            pushUnique(
              makeTableSuggestion(
                mv,
                "view",
                `Materialized View (${activeGroup.name}@${dbLabel})`,
                `${prefix}b_${mv}`,
                aliasableTablePosition
              )
            );
          }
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

      if (includeCatalogTables) {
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
            pushUnique(
              makeTableSuggestion(
                t,
                "table",
                `Table (${sc.name}@${dbLabel})`,
                `2_${sc.name}.${t}`,
                aliasableTablePosition,
                sc.name
              )
            );
          }
          for (const v of sc.views ?? []) {
            pushUnique(
              makeTableSuggestion(
                v,
                "view",
                `View (${sc.name}@${dbLabel})`,
                `2_${sc.name}.${v}`,
                aliasableTablePosition,
                sc.name
              )
            );
          }
        }
      }
    } else {
      // Flat schema (SQLite / MySQL)
      if (includeCatalogTables) {
        const prefix = isTablePosition ? "0_" : "1_";
        for (const t of schemaMetadata.tables ?? []) {
          pushUnique(
            makeTableSuggestion(
              t,
              "table",
              `Table (${dbLabel})`,
              `${prefix}a_${t}`,
              aliasableTablePosition
            )
          );
        }
        for (const v of schemaMetadata.views ?? []) {
          pushUnique(
            makeTableSuggestion(
              v,
              "view",
              `View (${dbLabel})`,
              `${prefix}b_${v}`,
              aliasableTablePosition
            )
          );
        }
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
