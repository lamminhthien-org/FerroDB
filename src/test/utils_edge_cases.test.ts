import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildColumnIndexMap,
  ensureExtension,
  evaluateCondition,
  exportToExcelFile,
  exportToHtmlFile,
  resolveCellHighlight,
  sanitizeCssColor,
  sanitizeSheetName,
  toExcelArgb,
  type HighlightBlock,
} from "../utils/exportData";
import {
  evaluateWhereCondition,
  getMatchingWhereConditions,
  parseWhereConditions,
} from "../utils/whereHighlight";
import { buildSqlCompletions } from "../utils/sqlAutocomplete";
import {
  addTabToPane,
  createInitialLayout,
  splitPaneEmpty,
  splitPaneWithTab,
} from "../utils/layoutTree";
import type { LayoutNode, QueryColumn, SchemaMetadata } from "../types";

describe("utils/exportData edge cases", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sanitizes sheet names, CSS colors, Excel ARGBs, and file extensions", () => {
    expect(sanitizeSheetName("   ")).toBe("Sheet1");
    expect(sanitizeSheetName("History")).toBe("History_1");
    expect(sanitizeSheetName("'a/b*c?d:e[f]'")).toBe("a_b_c_d_e_f_");

    expect(sanitizeCssColor(123)).toBe("#FFFFFF");
    expect(sanitizeCssColor("#abc")).toBe("#AABBCC");
    expect(sanitizeCssColor("#aabbcc")).toBe("#AABBCC");
    expect(sanitizeCssColor("#FF112233")).toBe("#112233");
    expect(sanitizeCssColor("invalid")).toBe("#FFFFFF");

    expect(toExcelArgb(null)).toBe("FFFFFFFF");
    expect(toExcelArgb("#0f0")).toBe("FF00FF00");
    expect(toExcelArgb("#112233")).toBe("FF112233");
    expect(toExcelArgb("#80112233")).toBe("80112233");
    expect(toExcelArgb("xyz")).toBe("FFFFFFFF");

    expect(ensureExtension("report", "xlsx")).toBe("report.xlsx");
    expect(ensureExtension("report.xlsx", ".xlsx")).toBe("report.xlsx");
    expect(ensureExtension("", ".html")).toBe("export.html");
  });

  it("evaluates all condition operators across numbers, booleans, strings, dates, NaN, and empty targets", () => {
    expect(evaluateCondition(null, "=", "1")).toBe(false);
    expect(evaluateCondition(Number.NaN, "=", "1")).toBe(false);
    expect(evaluateCondition(10, ">", "")).toBe(false);
    expect(evaluateCondition(10, "between", "1", "")).toBe(false);
    expect(evaluateCondition(true, "=", "true")).toBe(true);
    expect(evaluateCondition(Infinity, "=", "Infinity")).toBe(true);

    // Numeric comparisons
    expect(evaluateCondition(10, ">", "5")).toBe(true);
    expect(evaluateCondition(10, ">=", "10")).toBe(true);
    expect(evaluateCondition(4, "<", "5")).toBe(true);
    expect(evaluateCondition(5, "<=", "5")).toBe(true);
    expect(evaluateCondition(5, "!=", "6")).toBe(true);
    expect(evaluateCondition(5, "between", "10", "1")).toBe(true);

    // Lexicographical comparisons (case-sensitive & case-insensitive)
    expect(evaluateCondition("2026-05-01", ">", "2026-04-01")).toBe(true);
    expect(evaluateCondition("2026-05-01", ">=", "2026-05-01")).toBe(true);
    expect(evaluateCondition("2026-03-01", "<", "2026-04-01")).toBe(true);
    expect(evaluateCondition("2026-03-01", "<=", "2026-03-01")).toBe(true);
    expect(evaluateCondition("B", ">", "A", undefined, true)).toBe(true);
    expect(evaluateCondition("2026-05-01", "between", "2026-06-01", "2026-04-01")).toBe(true);
    expect(evaluateCondition("B", "between", "A", "C", true)).toBe(true);

    // String equality & substring operators
    expect(evaluateCondition("Hello", "=", "hello", undefined, false)).toBe(true);
    expect(evaluateCondition("Hello", "=", "hello", undefined, true)).toBe(false);
    expect(evaluateCondition("Hello", "contains", "ELL")).toBe(true);
    expect(evaluateCondition("Hello", "not_contains", "xyz")).toBe(true);
    expect(evaluateCondition("Hello", "starts_with", "He", undefined, true)).toBe(true);
    expect(evaluateCondition("Hello", "ends_with", "lo")).toBe(true);
    expect(evaluateCondition("Hello", "unknown" as never, "x")).toBe(false);
  });

  it("resolves highlight blocks for duplicate columns, wildcard null checks, row scopes, and enum maps", () => {
    const columns: QueryColumn[] = [
      { name: "status", dataType: "text" },
      { name: "status", dataType: "text" },
      { name: "amount", dataType: "int" },
    ];
    const map = buildColumnIndexMap(columns);
    expect(map.get("status")).toEqual([0, 1]);

    expect(resolveCellHighlight(["OK", null, 5], 0, columns, [])).toBeNull();

    const blocks: HighlightBlock[] = [
      {
        id: "b0",
        type: "condition",
        enabled: false,
        column: "amount",
        operator: ">",
        value: "0",
        scope: "cell",
        style: { bgColor: "#111111", textColor: "#FFFFFF" },
      },
      {
        id: "b1",
        type: "condition",
        enabled: true,
        column: "missing_col",
        operator: ">",
        value: "0",
        scope: "cell",
        style: { bgColor: "#111111", textColor: "#FFFFFF" },
      },
      {
        id: "b2",
        type: "null_check",
        enabled: true,
        column: "*",
        mode: "is_null",
        scope: "row",
        style: { bgColor: "#222222", textColor: "#FFFFFF" },
      },
      {
        id: "b3",
        type: "null_check",
        enabled: true,
        column: "*",
        mode: "is_not_null",
        scope: "cell",
        style: { bgColor: "#333333", textColor: "#FFFFFF" },
      },
      {
        id: "b4",
        type: "null_check",
        enabled: true,
        column: "missing_col",
        mode: "is_null",
        scope: "cell",
        style: { bgColor: "#444444", textColor: "#FFFFFF" },
      },
      {
        id: "b5",
        type: "null_check",
        enabled: true,
        column: "status",
        mode: "is_null",
        scope: "row",
        style: { bgColor: "#555555", textColor: "#FFFFFF" },
      },
      {
        id: "b6",
        type: "enum_map",
        enabled: true,
        column: "status",
        scope: "row",
        caseSensitive: true,
        mappings: [
          { id: "m0", value: "", bgColor: "#000000", textColor: "#FFFFFF" },
          { id: "m1", value: "OK", bgColor: "#00FF00", textColor: "#000000", bold: true },
        ],
      },
    ];

    const style = resolveCellHighlight(["OK", null, 5], 2, columns, blocks);
    expect(style?.bgColor).toBe("#00FF00");
  });

  it("triggers browser downloads for exportToExcelFile and exportToHtmlFile", async () => {
    const createObjectURL = vi.fn().mockReturnValue("blob:dl");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const setTimeoutSpy = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((fn: () => void) => {
        fn();
        return 0 as unknown as ReturnType<typeof setTimeout>;
      }) as typeof setTimeout);
    const clickMock = vi.fn();
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") el.click = clickMock;
      return el;
    });

    const columns: QueryColumn[] = [{ name: "a", dataType: "int" }];
    await exportToExcelFile({
      columns,
      rows: [[1]],
      options: {
        fileName: "out",
        sheetName: "Data",
        includeHeaderStyle: true,
        freezeHeader: true,
        autoFilter: false,
        autoFitColumns: true,
        zebraStriping: false,
        blocks: [],
      },
    });
    exportToHtmlFile({
      fileName: "out",
      title: "Report",
      columns,
      rows: [[1]],
    });

    expect(clickMock).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    setTimeoutSpy.mockRestore();
  });
});

describe("utils/whereHighlight edge cases", () => {
  it("strips line/block comments, escaped quotes, double-quoted identifiers, and trailing clauses", () => {
    const sql = `
      -- Leading comment
      SELECT * FROM "orders"
      WHERE (("note" = 'it''s ok' /* block comment */ AND amount NOT BETWEEN 10 AND 20)
        OR (tag NOT LIKE 'pre_%' AND tag NOT ILIKE 'bad%' AND status NOT IN ('X', 'Y') AND flag = true AND score <> 0))
      GROUP BY id;
    `;
    const conds = parseWhereConditions(sql);
    expect(conds.length).toBeGreaterThanOrEqual(5);

    const notBetween = conds.find((c) => c.operator === "NOT BETWEEN")!;
    expect(evaluateWhereCondition(notBetween, 5)).toBe(true);
    expect(evaluateWhereCondition(notBetween, 15)).toBe(false);

    const notLike = conds.find((c) => c.operator === "NOT LIKE")!;
    expect(evaluateWhereCondition(notLike, "other")).toBe(true);
    expect(evaluateWhereCondition(notLike, "pre_1")).toBe(false);

    const notIlike = conds.find((c) => c.operator === "NOT ILIKE")!;
    expect(evaluateWhereCondition(notIlike, "GOOD")).toBe(true);
    expect(evaluateWhereCondition(notIlike, "BAD123")).toBe(false);

    const notIn = conds.find((c) => c.operator === "NOT IN")!;
    expect(evaluateWhereCondition(notIn, "Z")).toBe(true);
    expect(evaluateWhereCondition(notIn, "X")).toBe(false);

    const boolEq = conds.find((c) => c.column === "flag")!;
    expect(evaluateWhereCondition(boolEq, true)).toBe(true);
    expect(evaluateWhereCondition(boolEq, false)).toBe(false);

    const neq = conds.find((c) => c.operator === "<>")!;
    expect(evaluateWhereCondition(neq, 5)).toBe(true);
    expect(evaluateWhereCondition(neq, null)).toBe(false);

    // String comparison fallback & boolean false
    const falseCond = parseWhereConditions("SELECT * FROM t WHERE active = false AND name >= 'B' AND name <= 'D'");
    expect(evaluateWhereCondition(falseCond[0], false)).toBe(true);
    expect(evaluateWhereCondition(falseCond[1], "C")).toBe(true);
    expect(evaluateWhereCondition(falseCond[2], "C")).toBe(true);

    // Unknown operator default branch & empty conditions
    expect(
      evaluateWhereCondition({ ...neq, operator: "UNKNOWN" as never }, 1)
    ).toBe(false);
    expect(getMatchingWhereConditions("a", 1, [])).toEqual([]);
    expect(parseWhereConditions("SELECT 1")).toEqual([]);
    expect(parseWhereConditions("SELECT * FROM t WHERE (a = 1) AND (b = 2);")).toHaveLength(2);
  });
});

describe("utils/sqlAutocomplete edge cases", () => {
  it("suggests foreign tables, materialized views, functions, sequences, and flat schema sequences", async () => {
    const pgSchema: SchemaMetadata = {
      connectionId: "c1",
      engine: "postgres",
      databaseName: "app",
      tables: ["users"],
      views: [],
      sequences: [],
      indexes: [],
      triggers: [],
      dataTypes: [],
      extensions: [],
      schemas: [
        {
          name: "public",
          tables: ["users"],
          foreignTables: ["ext_feed"],
          views: ["v_users"],
          materializedViews: ["mv_stats"],
          indexes: [],
          functions: ["fn_calc"],
          triggers: [],
          sequences: [{ name: "users_id_seq" }],
          dataTypes: [],
          aggregateFunctions: [],
        },
        {
          name: "audit",
          tables: ["logs"],
          foreignTables: [],
          views: ["v_logs"],
          materializedViews: [],
          indexes: [],
          functions: [],
          triggers: [],
          sequences: [],
          dataTypes: [],
          aggregateFunctions: [],
        },
      ],
    };

    // Dot-completion on schema name
    const dotSchema = await buildSqlCompletions({
      fullSql: "SELECT * FROM public.",
      textBeforeCursor: "SELECT * FROM public.",
      cursorOffset: "SELECT * FROM public.".length,
      schemaMetadata: pgSchema,
      getTableMetadata: async () => null,
    });
    expect(dotSchema.some((s) => s.label.startsWith("ext_feed"))).toBe(true);
    expect(dotSchema.some((s) => s.label.startsWith("mv_stats"))).toBe(true);
    expect(dotSchema.some((s) => s.label === "fn_calc")).toBe(true);
    expect(dotSchema.some((s) => s.label === "users_id_seq")).toBe(true);

    // Non-table position includes functions and sequences
    const selectPos = await buildSqlCompletions({
      fullSql: "SELECT ",
      textBeforeCursor: "SELECT ",
      cursorOffset: 7,
      schemaMetadata: pgSchema,
      getTableMetadata: async () => null,
    });
    expect(selectPos.some((s) => s.label === "fn_calc")).toBe(true);
    expect(selectPos.some((s) => s.label === "users_id_seq")).toBe(true);
    expect(selectPos.some((s) => s.label.startsWith("audit.v_logs"))).toBe(true);

    // Flat schema (SQLite/MySQL) with sequences
    const flatSchema: SchemaMetadata = {
      connectionId: "c2",
      engine: "sqlite",
      databaseName: "local.db",
      schemas: [],
      tables: ["items"],
      views: ["v_items"],
      sequences: [{ name: "sqlite_sequence" }],
      indexes: [],
      triggers: [],
      dataTypes: [],
      extensions: [],
    };
    const flatSuggestions = await buildSqlCompletions({
      fullSql: "SELECT ",
      textBeforeCursor: "SELECT ",
      cursorOffset: 7,
      schemaMetadata: flatSchema,
      getTableMetadata: async () => null,
    });
    expect(flatSuggestions.some((s) => s.label === "sqlite_sequence")).toBe(true);
    expect(flatSuggestions.some((s) => s.label === "v_items")).toBe(true);
  });
});

describe("utils/layoutTree remaining splitPaneEmpty nested branch", () => {
  it("handles splitPaneEmpty when target leaf is nested inside a split", () => {
    let layout: LayoutNode = createInitialLayout();
    layout = addTabToPane(layout, "pane-main", "t1");
    layout = addTabToPane(layout, "pane-main", "t2");
    const s1 = splitPaneWithTab(layout, "pane-main", "t2", "right");
    const s2 = splitPaneEmpty(s1.layout, s1.newPaneId, "vertical");
    expect(s2.newPaneId).toBeTruthy();
  });
});
