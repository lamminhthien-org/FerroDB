/**
 * @module utils/whereHighlight
 *
 * Parses SQL `WHERE` clauses into structured condition predicates and evaluates them
 * against query result rows to highlight matching cells with distinct accent colors.
 *
 * Supports comparison operators (`=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`), `IN (...)`,
 * `NOT IN (...)`, `BETWEEN ... AND ...`, `LIKE` / `ILIKE` / `NOT LIKE`, and
 * `IS NULL` / `IS NOT NULL`, as well as nested `AND` / `OR` boolean groups.
 *
 * @example
 * ```ts
 * const conditions = extractWhereConditions("SELECT * FROM trades WHERE pnl < 0 AND sector = 'Tech'");
 * const match = evaluateCellWhereHighlight(row, columnIndex, columns, conditions);
 * ```
 */
export interface WhereHighlightColor {
  name: string;
  /** Semi-transparent cell background */
  cellBg: string;
  /** Left accent border on highlighted cell */
  cellBorder: string;
  /** Badge background in legend */
  badgeBg: string;
  /** Badge border in legend */
  badgeBorder: string;
  /** Badge text color in legend */
  badgeText: string;
  /** Solid dot color */
  dot: string;
}

export const WHERE_HIGHLIGHT_PALETTE: WhereHighlightColor[] = [
  {
    name: "sky",
    cellBg: "rgba(56, 189, 248, 0.18)",
    cellBorder: "#38bdf8",
    badgeBg: "rgba(56, 189, 248, 0.15)",
    badgeBorder: "rgba(56, 189, 248, 0.45)",
    badgeText: "#7dd3fc",
    dot: "#38bdf8",
  },
  {
    name: "emerald",
    cellBg: "rgba(52, 211, 153, 0.18)",
    cellBorder: "#34d399",
    badgeBg: "rgba(52, 211, 153, 0.15)",
    badgeBorder: "rgba(52, 211, 153, 0.45)",
    badgeText: "#6ee7b7",
    dot: "#34d399",
  },
  {
    name: "amber",
    cellBg: "rgba(251, 191, 36, 0.18)",
    cellBorder: "#fbbf24",
    badgeBg: "rgba(251, 191, 36, 0.15)",
    badgeBorder: "rgba(251, 191, 36, 0.45)",
    badgeText: "#fcd34d",
    dot: "#fbbf24",
  },
  {
    name: "violet",
    cellBg: "rgba(167, 139, 250, 0.20)",
    cellBorder: "#a78bfa",
    badgeBg: "rgba(167, 139, 250, 0.16)",
    badgeBorder: "rgba(167, 139, 250, 0.45)",
    badgeText: "#c4b5fd",
    dot: "#a78bfa",
  },
  {
    name: "rose",
    cellBg: "rgba(251, 113, 133, 0.18)",
    cellBorder: "#fb7185",
    badgeBg: "rgba(251, 113, 133, 0.15)",
    badgeBorder: "rgba(251, 113, 133, 0.45)",
    badgeText: "#fda4af",
    dot: "#fb7185",
  },
  {
    name: "cyan",
    cellBg: "rgba(34, 211, 238, 0.18)",
    cellBorder: "#22d3ee",
    badgeBg: "rgba(34, 211, 238, 0.15)",
    badgeBorder: "rgba(34, 211, 238, 0.45)",
    badgeText: "#67e8f9",
    dot: "#22d3ee",
  },
  {
    name: "orange",
    cellBg: "rgba(251, 146, 60, 0.18)",
    cellBorder: "#fb923c",
    badgeBg: "rgba(251, 146, 60, 0.15)",
    badgeBorder: "rgba(251, 146, 60, 0.45)",
    badgeText: "#fdba74",
    dot: "#fb923c",
  },
  {
    name: "lime",
    cellBg: "rgba(163, 230, 53, 0.18)",
    cellBorder: "#a3e635",
    badgeBg: "rgba(163, 230, 53, 0.15)",
    badgeBorder: "rgba(163, 230, 53, 0.45)",
    badgeText: "#bef264",
    dot: "#a3e635",
  },
];

export type WhereOperator =
  | "="
  | "!="
  | "<>"
  | ">"
  | ">="
  | "<"
  | "<="
  | "LIKE"
  | "ILIKE"
  | "NOT LIKE"
  | "NOT ILIKE"
  | "IN"
  | "NOT IN"
  | "BETWEEN"
  | "NOT BETWEEN"
  | "IS NULL"
  | "IS NOT NULL";

export interface WhereCondition {
  id: string;
  /** Original condition text, e.g. "age >= 18" */
  raw: string;
  /** Normalized column name (without table alias or quotes, lowercased) */
  column: string;
  operator: WhereOperator;
  /** Parsed right-hand-side values */
  values: string[];
  /** Assigned highlight color */
  color: WhereHighlightColor;
}

/**
 * Strip SQL line comments (-- ...) and block comments (/* ... *\/) while preserving string literals.
 */
function stripSqlComments(sql: string): string {
  let out = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }

    if (inDouble) {
      out += ch;
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      out += ch;
      i++;
      continue;
    }

    // Line comment
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Extract the top-level WHERE clause body from a SQL statement.
 */
function extractWhereClause(sql: string): string | null {
  const cleaned = stripSqlComments(sql);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let whereStart = -1;

  const isWordChar = (c: string | undefined) =>
    c !== undefined && /[a-zA-Z0-9_$]/.test(c);

  const matchKeywordAt = (pos: number, kw: string): boolean => {
    const slice = cleaned.slice(pos, pos + kw.length);
    if (slice.toUpperCase() !== kw) return false;
    if (isWordChar(cleaned[pos - 1])) return false;
    if (isWordChar(cleaned[pos + kw.length])) return false;
    return true;
  };

  const endKeywords = [
    "GROUP BY",
    "ORDER BY",
    "HAVING",
    "LIMIT",
    "OFFSET",
    "FETCH",
    "FOR UPDATE",
    "UNION",
    "INTERSECT",
    "EXCEPT",
    "RETURNING",
  ];

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inSingle) {
      if (ch === "'" && cleaned[i + 1] === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }

    if (ch === "(") {
      depth++;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth !== 0) continue;

    if (whereStart === -1) {
      if (matchKeywordAt(i, "WHERE")) {
        whereStart = i + 5;
        i += 4;
      }
    } else {
      if (ch === ";") {
        return cleaned.slice(whereStart, i).trim();
      }
      for (const kw of endKeywords) {
        if (matchKeywordAt(i, kw)) {
          return cleaned.slice(whereStart, i).trim();
        }
      }
    }
  }

  if (whereStart !== -1) {
    return cleaned.slice(whereStart).trim();
  }
  return null;
}

/**
 * Strip outer balanced parentheses from an expression, e.g. "((a = 1))" -> "a = 1".
 */
function stripOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let inSingle = false;
    let balanced = true;
    for (let i = 0; i < s.length - 1; i++) {
      const ch = s[i];
      if (inSingle) {
        if (ch === "'" && s[i + 1] === "'") {
          i++;
        } else if (ch === "'") {
          inSingle = false;
        }
        continue;
      }
      if (ch === "'") {
        inSingle = true;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          balanced = false;
          break;
        }
      }
    }
    if (!balanced) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Split a WHERE expression by top-level AND / OR (respecting parentheses, strings, and BETWEEN ... AND ...).
 * Recursively splits parenthesized sub-expressions.
 */
function splitConditions(expr: string): string[] {
  const s = stripOuterParens(expr);
  if (!s) return [];

  const parts: string[] = [];
  let currentStart = 0;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let pendingBetween = false;

  const isWordChar = (c: string | undefined) =>
    c !== undefined && /[a-zA-Z0-9_$]/.test(c);

  const matchKw = (pos: number, kw: string): boolean => {
    if (s.slice(pos, pos + kw.length).toUpperCase() !== kw) return false;
    if (isWordChar(s[pos - 1])) return false;
    if (isWordChar(s[pos + kw.length])) return false;
    return true;
  };

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];

    if (inSingle) {
      if (ch === "'" && s[i + 1] === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }

    if (ch === "(") {
      depth++;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth !== 0) continue;

    if (matchKw(i, "BETWEEN")) {
      pendingBetween = true;
      i += 6;
      continue;
    }

    if (matchKw(i, "AND")) {
      if (pendingBetween) {
        pendingBetween = false;
        i += 2;
        continue;
      }
      const segment = s.slice(currentStart, i).trim();
      if (segment) parts.push(segment);
      i += 2;
      currentStart = i + 1;
      continue;
    }

    if (matchKw(i, "OR")) {
      pendingBetween = false;
      const segment = s.slice(currentStart, i).trim();
      if (segment) parts.push(segment);
      i += 1;
      currentStart = i + 1;
      continue;
    }
  }

  const tail = s.slice(currentStart).trim();
  if (tail) parts.push(tail);

  // If we split into multiple parts, recursively split each part in case it had outer parens
  if (parts.length > 1) {
    return parts.flatMap((p) => splitConditions(p));
  }

  return parts;
}

/**
 * Normalize a column identifier from LHS of a WHERE condition.
 * Examples:
 *  - `u.age` -> `age`
 *  - `"user_name"` -> `user_name`
 *  - `` `gender` `` -> `gender`
 *  - `LOWER(u.name)` -> `name`
 */
function extractColumnName(lhs: string): string | null {
  let s = lhs.trim();

  // Unwrap simple single-argument functions like LOWER(name), TRIM(u.name), UPPER("name")
  const fnMatch = s.match(/^[a-zA-Z_][a-zA-Z0-9_]*\s*\(\s*([^(),]+)\s*\)$/);
  if (fnMatch) {
    s = fnMatch[1].trim();
  }

  // Handle schema.table.column or alias.column -> take last segment
  const dotParts = s.split(".");
  let col = dotParts[dotParts.length - 1].trim();

  // Strip identifier quotes: "...", `...`, [...]
  if (
    (col.startsWith('"') && col.endsWith('"')) ||
    (col.startsWith("`") && col.endsWith("`")) ||
    (col.startsWith("[") && col.endsWith("]"))
  ) {
    col = col.slice(1, -1).trim();
  }

  if (!col || !/^[a-zA-Z0-9_\u00C0-\u024F$ ]+$/.test(col)) {
    return null;
  }

  return col.toLowerCase();
}

/**
 * Unquote a SQL literal value (single-quoted string or raw token).
 */
function unquoteLiteral(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

/**
 * Split a comma-separated list inside IN (...), respecting single-quoted strings.
 */
function splitInList(inner: string): string[] {
  const items: string[] = [];
  let start = 0;
  let inSingle = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (inSingle) {
      if (ch === "'" && inner[i + 1] === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === ",") {
      items.push(unquoteLiteral(inner.slice(start, i)));
      start = i + 1;
    }
  }
  const last = inner.slice(start).trim();
  if (last) {
    items.push(unquoteLiteral(last));
  }
  return items;
}

/**
 * Parse a single atomic WHERE condition into a structured WhereCondition.
 */
function parseSingleCondition(
  raw: string,
  index: number
): WhereCondition | null {
  const trimmed = stripOuterParens(raw);
  if (!trimmed) return null;

  const color =
    WHERE_HIGHLIGHT_PALETTE[index % WHERE_HIGHLIGHT_PALETTE.length];
  const id = `where-${index}`;

  // 1. IS NOT NULL / IS NULL
  const isNullMatch = trimmed.match(/^(.+?)\s+IS\s+(NOT\s+)?NULL$/i);
  if (isNullMatch) {
    const col = extractColumnName(isNullMatch[1]);
    if (!col) return null;
    return {
      id,
      raw: trimmed,
      column: col,
      operator: isNullMatch[2] ? "IS NOT NULL" : "IS NULL",
      values: [],
      color,
    };
  }

  // 2. [NOT] BETWEEN a AND b
  const betweenMatch = trimmed.match(
    /^(.+?)\s+(NOT\s+)?BETWEEN\s+(.+?)\s+AND\s+(.+)$/i
  );
  if (betweenMatch) {
    const col = extractColumnName(betweenMatch[1]);
    if (!col) return null;
    return {
      id,
      raw: trimmed,
      column: col,
      operator: betweenMatch[2] ? "NOT BETWEEN" : "BETWEEN",
      values: [
        unquoteLiteral(betweenMatch[3]),
        unquoteLiteral(betweenMatch[4]),
      ],
      color,
    };
  }

  // 3. [NOT] IN (...)
  const inMatch = trimmed.match(/^(.+?)\s+(NOT\s+)?IN\s*\((.+)\)$/i);
  if (inMatch) {
    const col = extractColumnName(inMatch[1]);
    if (!col) return null;
    return {
      id,
      raw: trimmed,
      column: col,
      operator: inMatch[2] ? "NOT IN" : "IN",
      values: splitInList(inMatch[3]),
      color,
    };
  }

  // 4. [NOT] LIKE / ILIKE
  const likeMatch = trimmed.match(
    /^(.+?)\s+(NOT\s+)?(I?LIKE)\s+(.+)$/i
  );
  if (likeMatch) {
    const col = extractColumnName(likeMatch[1]);
    if (!col) return null;
    const isNot = Boolean(likeMatch[2]);
    const isIlike = likeMatch[3].toUpperCase() === "ILIKE";
    const operator: WhereOperator = isNot
      ? isIlike
        ? "NOT ILIKE"
        : "NOT LIKE"
      : isIlike
      ? "ILIKE"
      : "LIKE";
    return {
      id,
      raw: trimmed,
      column: col,
      operator,
      values: [unquoteLiteral(likeMatch[4])],
      color,
    };
  }

  // 5. Standard comparison operators: >=, <=, !=, <>, =, >, <
  const cmpMatch = trimmed.match(/^(.+?)\s*(>=|<=|!=|<>|=|>|<)\s*(.+)$/);
  if (cmpMatch) {
    const col = extractColumnName(cmpMatch[1]);
    if (!col) return null;
    return {
      id,
      raw: trimmed,
      column: col,
      operator: cmpMatch[2] as WhereOperator,
      values: [unquoteLiteral(cmpMatch[3])],
      color,
    };
  }

  return null;
}

/**
 * Parse all WHERE conditions from a SQL query string and assign each a distinct highlight color.
 */
export function parseWhereConditions(sql: string): WhereCondition[] {
  if (!sql || !sql.trim()) return [];
  const whereBody = extractWhereClause(sql);
  if (!whereBody) return [];

  const rawParts = splitConditions(whereBody);
  const conditions: WhereCondition[] = [];

  for (const part of rawParts) {
    const parsed = parseSingleCondition(part, conditions.length);
    if (parsed) {
      conditions.push(parsed);
    }
  }

  return conditions;
}

function toNumberIfNumeric(val: unknown): number | null {
  if (typeof val === "number" && !Number.isNaN(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val.trim());
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

function sqlLikeToRegex(pattern: string, caseInsensitive: boolean): RegExp {
  let regexStr = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "%") {
      regexStr += "[\\s\\S]*";
    } else if (ch === "_") {
      regexStr += "[\\s\\S]";
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  regexStr += "$";
  return new RegExp(regexStr, caseInsensitive ? "i" : "");
}

function compareValues(cell: string | number | boolean, target: string): number {
  const numCell = toNumberIfNumeric(cell);
  const numTarget = toNumberIfNumeric(target);
  if (numCell !== null && numTarget !== null) {
    return numCell - numTarget;
  }
  const sCell = String(cell);
  return sCell.localeCompare(target);
}

function valuesEqual(cell: string | number | boolean, target: string): boolean {
  if (typeof cell === "boolean") {
    const t = target.toLowerCase();
    if (t === "true" || t === "1") return cell === true;
    if (t === "false" || t === "0") return cell === false;
  }
  const numCell = toNumberIfNumeric(cell);
  const numTarget = toNumberIfNumeric(target);
  if (numCell !== null && numTarget !== null) {
    return numCell === numTarget;
  }
  return String(cell).toLowerCase() === target.toLowerCase();
}

/**
 * Evaluate whether a single cell value satisfies a parsed WhereCondition.
 */
export function evaluateWhereCondition(
  condition: WhereCondition,
  cellValue: string | number | boolean | null | undefined
): boolean {
  const isNull = cellValue === null || cellValue === undefined;

  if (condition.operator === "IS NULL") return isNull;
  if (condition.operator === "IS NOT NULL") return !isNull;

  if (isNull) return false;

  switch (condition.operator) {
    case "=":
      return valuesEqual(cellValue, condition.values[0] ?? "");
    case "!=":
    case "<>":
      return !valuesEqual(cellValue, condition.values[0] ?? "");
    case ">":
      return compareValues(cellValue, condition.values[0] ?? "") > 0;
    case ">=":
      return compareValues(cellValue, condition.values[0] ?? "") >= 0;
    case "<":
      return compareValues(cellValue, condition.values[0] ?? "") < 0;
    case "<=":
      return compareValues(cellValue, condition.values[0] ?? "") <= 0;
    case "LIKE":
      return sqlLikeToRegex(condition.values[0] ?? "", false).test(
        String(cellValue)
      );
    case "NOT LIKE":
      return !sqlLikeToRegex(condition.values[0] ?? "", false).test(
        String(cellValue)
      );
    case "ILIKE":
      return sqlLikeToRegex(condition.values[0] ?? "", true).test(
        String(cellValue)
      );
    case "NOT ILIKE":
      return !sqlLikeToRegex(condition.values[0] ?? "", true).test(
        String(cellValue)
      );
    case "IN":
      return condition.values.some((v) => valuesEqual(cellValue, v));
    case "NOT IN":
      return !condition.values.some((v) => valuesEqual(cellValue, v));
    case "BETWEEN": {
      const low = condition.values[0] ?? "";
      const high = condition.values[1] ?? "";
      return (
        compareValues(cellValue, low) >= 0 &&
        compareValues(cellValue, high) <= 0
      );
    }
    case "NOT BETWEEN": {
      const low = condition.values[0] ?? "";
      const high = condition.values[1] ?? "";
      return (
        compareValues(cellValue, low) < 0 ||
        compareValues(cellValue, high) > 0
      );
    }
    default:
      return false;
  }
}

/**
 * Find all active WHERE conditions that match a given column name and cell value.
 */
export function getMatchingWhereConditions(
  columnName: string,
  cellValue: string | number | boolean | null | undefined,
  conditions: WhereCondition[]
): WhereCondition[] {
  if (conditions.length === 0) return [];
  const normCol = columnName.toLowerCase();
  const matched: WhereCondition[] = [];
  for (const cond of conditions) {
    if (cond.column === normCol && evaluateWhereCondition(cond, cellValue)) {
      matched.push(cond);
    }
  }
  return matched;
}
