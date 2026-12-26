import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ExcelJS from "exceljs";
import type { QueryColumn } from "../types";
import {
  buildExcelWorkbookBuffer,
  buildHtmlExport,
  evaluateCondition,
  parseHighlightBlocksJson,
  resolveCellHighlight,
  resolveColumnHeader,
  sanitizeCssColor,
  sanitizeSheetName,
  toExcelArgb,
  type HighlightBlock,
} from "../utils/exportData";
import { ExcelExportModal } from "../components/modals/ExcelExportModal";

const studentColumns: QueryColumn[] = [
  { name: "id", dataType: "integer" },
  { name: "name", dataType: "text" },
  { name: "age", dataType: "integer" },
  { name: "status", dataType: "text" },
  { name: "note", dataType: "text" },
];

const studentRows: (string | number | boolean | null)[][] = [
  [1, "Alice", 10, "ACTIVE", "Honor roll"],
  [2, "Bob", 6, "PENDING", null],
  [3, "Charlie", 8, "INACTIVE", "Transfer"],
  [4, "Dana", null, "ACTIVE", null],
];

describe("exportData engine (ExcelJS + HTML + Highlight Blocks)", () => {
  it("evaluates condition, null_check, and enum_map blocks with precedence", () => {
    const blocks: HighlightBlock[] = [
      {
        id: "b1",
        type: "condition",
        enabled: true,
        column: "age",
        operator: ">",
        value: "7",
        scope: "row",
        style: { bgColor: "#FEF08A", textColor: "#713F12", bold: false },
      },
      {
        id: "b2",
        type: "null_check",
        enabled: true,
        column: "note",
        mode: "is_not_null",
        scope: "cell",
        style: { bgColor: "#BFDBFE", textColor: "#1E3A8A", bold: true },
      },
      {
        id: "b3",
        type: "enum_map",
        enabled: true,
        column: "status",
        scope: "cell",
        mappings: [
          { id: "m1", value: "ACTIVE", bgColor: "#BBF7D0", textColor: "#14532D", bold: true },
          { id: "m2", value: "INACTIVE", bgColor: "#FECACA", textColor: "#7F1D1D", bold: true },
        ],
      },
    ];

    // Row 0 (Alice, age 10 > 7, status ACTIVE, note "Honor roll"):
    // name cell gets row highlight from age > 7
    expect(resolveCellHighlight(studentRows[0], 1, studentColumns, blocks)).toEqual({
      bgColor: "#FEF08A",
      textColor: "#713F12",
      bold: false,
    });
    // status cell overridden by enum_map ACTIVE
    expect(resolveCellHighlight(studentRows[0], 3, studentColumns, blocks)?.bgColor).toBe(
      "#BBF7D0"
    );
    // note cell overridden by is_not_null
    expect(resolveCellHighlight(studentRows[0], 4, studentColumns, blocks)?.bgColor).toBe(
      "#BFDBFE"
    );

    // Row 1 (Bob, age 6 <= 7, status PENDING, note null): no highlights match
    expect(resolveCellHighlight(studentRows[1], 1, studentColumns, blocks)).toBeNull();
    expect(resolveCellHighlight(studentRows[1], 3, studentColumns, blocks)).toBeNull();
    expect(resolveCellHighlight(studentRows[1], 4, studentColumns, blocks)).toBeNull();

    // Row 3 (Dana, age null): age > 7 does not match null, but status ACTIVE matches enum_map
    expect(resolveCellHighlight(studentRows[3], 2, studentColumns, blocks)).toBeNull();
    expect(resolveCellHighlight(studentRows[3], 3, studentColumns, blocks)?.bgColor).toBe(
      "#BBF7D0"
    );
  });

  it("builds a valid .xlsx workbook via ExcelJS with applied fill and font styles", async () => {
    const blocks: HighlightBlock[] = [
      {
        id: "cond1",
        type: "condition",
        enabled: true,
        column: "age",
        operator: ">",
        value: "7",
        scope: "row",
        style: { bgColor: "#FEF08A", textColor: "#713F12", bold: true },
      },
      {
        id: "enum1",
        type: "enum_map",
        enabled: true,
        column: "status",
        scope: "cell",
        mappings: [
          { id: "m1", value: "ACTIVE", bgColor: "#BBF7D0", textColor: "#14532D", bold: true },
        ],
      },
    ];

    const bytes = await buildExcelWorkbookBuffer({
      columns: studentColumns,
      rows: studentRows,
      options: {
        fileName: "students.xlsx",
        sheetName: "Students",
        includeHeaderStyle: true,
        freezeHeader: true,
        autoFilter: true,
        autoFitColumns: true,
        zebraStriping: false,
        blocks,
      },
    });

    expect(bytes.byteLength).toBeGreaterThan(0);

    // Read back with ExcelJS to verify structure & cell formatting
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(bytes.buffer as ArrayBuffer);

    const sheet = loaded.getWorksheet("Students");
    expect(sheet).toBeDefined();
    expect(sheet!.rowCount).toBe(5); // 1 header + 4 data rows

    // Row 2 = Alice (age 10 > 7)
    const aliceNameCell = sheet!.getRow(2).getCell(2);
    expect(aliceNameCell.value).toBe("Alice");
    expect((aliceNameCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFEF08A");
    expect(aliceNameCell.font?.bold).toBe(true);

    // Alice status cell overridden by ACTIVE enum map
    const aliceStatusCell = sheet!.getRow(2).getCell(4);
    expect(aliceStatusCell.value).toBe("ACTIVE");
    expect((aliceStatusCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFBBF7D0");

    // Row 3 = Bob (age 6 <= 7, status PENDING) -> no highlight fill
    const bobNameCell = sheet!.getRow(3).getCell(2);
    expect(bobNameCell.value).toBe("Bob");
    expect((bobNameCell.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb).toBeUndefined();
  });

  it("builds a standalone HTML export with escaped values and highlight inline styles", () => {
    const blocks: HighlightBlock[] = [
      {
        id: "n1",
        type: "null_check",
        enabled: true,
        column: "note",
        mode: "is_not_null",
        scope: "cell",
        style: { bgColor: "#BBF7D0", textColor: "#14532D", bold: true },
      },
    ];

    const html = buildHtmlExport({
      title: "students",
      columns: studentColumns,
      rows: [[1, "<script>alert(1)</script>", 10, "ACTIVE", "Good"]],
      blocks,
    });

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("background-color:#BBF7D0");
    expect(html).toContain("font-weight:700");
  });

  it("handles security, sheet names, whitespace, empty targets, reversed dates, duplicate columns, and JSONB objects", async () => {
    // 1. CSS/XSS injection via style colors is sanitized
    const maliciousBlocks: HighlightBlock[] = [
      {
        id: "xss",
        type: "condition",
        enabled: true,
        column: "name",
        operator: "=",
        value: "Alice",
        scope: "cell",
        style: {
          bgColor: 'red" onmouseover="alert(1)',
          textColor: 'blue"><script>alert(1)</script>',
        },
      },
    ];
    const html = buildHtmlExport({
      title: "test",
      columns: studentColumns,
      rows: studentRows,
      blocks: maliciousBlocks,
    });
    expect(html).not.toContain("onmouseover=");
    expect(html).not.toContain("<script>");

    // 2. Sheet name sanitization handles quotes and reserved "History"
    expect(sanitizeSheetName("'Orders'")).toBe("Orders");
    expect(sanitizeSheetName("History")).toBe("History_1");
    expect(sanitizeSheetName("a/b:c*d?e[f]")).toBe("a_b_c_d_e_f_");

    // 3. 3-digit hex & non-string colors
    expect(toExcelArgb("#F0A")).toBe("FFFF00AA");
    expect(sanitizeCssColor("#0f0")).toBe("#00FF00");
    expect(toExcelArgb(undefined)).toBe("FFFFFFFF");

    // 4. Whitespace does NOT coerce to 0, empty target does NOT match ordering ops, reversed ISO-date between works
    expect(evaluateCondition("   ", "=", "0")).toBe(false);
    expect(evaluateCondition(10, ">", "")).toBe(false);
    expect(evaluateCondition("hello", "contains", "")).toBe(false);
    expect(evaluateCondition("2023-06-15", "between", "2023-12-31", "2022-01-01")).toBe(
      true
    );

    // 5. Duplicate column names from JOINs still highlight first matching column
    const dupCols: QueryColumn[] = [
      { name: "id", dataType: "integer" },
      { name: "id", dataType: "integer" },
    ];
    const dupBlocks: HighlightBlock[] = [
      {
        id: "dup1",
        type: "condition",
        enabled: true,
        column: "id",
        operator: ">",
        value: "10",
        scope: "cell",
        style: { bgColor: "#FEF08A", textColor: "#713F12" },
      },
    ];
    expect(resolveCellHighlight([99, 1], 0, dupCols, dupBlocks)?.bgColor).toBe("#FEF08A");
    expect(resolveCellHighlight([99, 1], 1, dupCols, dupBlocks)).toBeNull();

    // 6. Ragged short rows with null_check "*" row scope
    const nullAllBlocks: HighlightBlock[] = [
      {
        id: "na1",
        type: "null_check",
        enabled: true,
        column: "*",
        mode: "is_null",
        scope: "row",
        style: { bgColor: "#FECACA", textColor: "#7F1D1D" },
      },
    ];
    expect(resolveCellHighlight(["only_col0"], 0, dupCols, nullAllBlocks)?.bgColor).toBe(
      "#FECACA"
    );

    // 7. JSONB object with `formula` key is serialized as plain JSON string, not Excel formula
    const bytes = await buildExcelWorkbookBuffer({
      columns: [{ name: "payload", dataType: "jsonb" }],
      rows: [[{ formula: "SUM(A1:A2)", result: 42 } as unknown as string]],
      options: {
        fileName: "jsonb.xlsx",
        sheetName: "'History'",
        includeHeaderStyle: true,
        freezeHeader: false,
        autoFilter: false,
        autoFitColumns: true,
        zebraStriping: false,
        blocks: [],
      },
    });
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(bytes.buffer as ArrayBuffer);
    const sheet = loaded.getWorksheet("History_1");
    expect(sheet).toBeDefined();
    expect(sheet!.getRow(2).getCell(1).value).toBe('{"formula":"SUM(A1:A2)","result":42}');

    // 8. Malformed JSON block config throws clean validation errors
    expect(() => parseHighlightBlocksJson("[null]")).toThrow(/must be a JSON object/i);
    expect(() => parseHighlightBlocksJson('[{"type":"unknown"}]')).toThrow(
      /unsupported type/i
    );
    const normalized = parseHighlightBlocksJson('[{"type":"condition"}]', "age");
    expect(normalized[0].type).toBe("condition");
    expect(normalized[0].column).toBe("age");
  });

  it("applies custom column headers to Excel and HTML exports while keeping highlight rules working", async () => {
    const blocks: HighlightBlock[] = [
      {
        id: "cond_age",
        type: "condition",
        enabled: true,
        column: "age",
        operator: ">",
        value: "7",
        scope: "cell",
        style: { bgColor: "#FEF08A", textColor: "#713F12", bold: true },
      },
    ];
    const columnHeaders: Record<number, string> = {
      1: "Họ và tên",
      2: "  Tuổi  ",
      3: "   ", // whitespace falls back to original name
      4: "<b>Ghi chú</b>",
    };

    expect(resolveColumnHeader(studentColumns[1], 1, columnHeaders)).toBe("Họ và tên");
    expect(resolveColumnHeader(studentColumns[2], 2, columnHeaders)).toBe("Tuổi");
    expect(resolveColumnHeader(studentColumns[3], 3, columnHeaders)).toBe("status");

    // Excel export uses custom headers & still applies highlight rule on original "age" column
    const bytes = await buildExcelWorkbookBuffer({
      columns: studentColumns,
      rows: studentRows,
      options: {
        fileName: "students_custom.xlsx",
        sheetName: "Students",
        includeHeaderStyle: true,
        freezeHeader: true,
        autoFilter: true,
        autoFitColumns: true,
        zebraStriping: false,
        blocks,
        columnHeaders,
      },
    });
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(bytes.buffer as ArrayBuffer);
    const sheet = loaded.getWorksheet("Students")!;
    expect(sheet.getRow(1).getCell(1).value).toBe("id");
    expect(sheet.getRow(1).getCell(2).value).toBe("Họ và tên");
    expect(sheet.getRow(1).getCell(3).value).toBe("Tuổi");
    expect(sheet.getRow(1).getCell(4).value).toBe("status");
    expect(sheet.getRow(1).getCell(5).value).toBe("<b>Ghi chú</b>");
    // Alice's age (10 > 7) is still highlighted despite header rename
    expect((sheet.getRow(2).getCell(3).fill as ExcelJS.FillPattern).fgColor?.argb).toBe(
      "FFFEF08A"
    );

    // HTML export uses custom headers (escaped) & preserves highlights
    const html = buildHtmlExport({
      title: "Students",
      columns: studentColumns,
      rows: studentRows,
      blocks,
      columnHeaders,
    });
    expect(html).toContain("<div>Họ và tên</div>");
    expect(html).toContain("<div>Tuổi</div>");
    expect(html).toContain("<div>status</div>");
    expect(html).toContain("<div>&lt;b&gt;Ghi chú&lt;/b&gt;</div>");
    expect(html).toContain("background-color:#FEF08A");
  });
});

describe("ExcelExportModal UI", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("lets users configure Condition, Null Check, and Enum blocks and export Excel/HTML", async () => {
    const onClose = vi.fn();
    render(
      <ExcelExportModal
        isOpen={true}
        onClose={onClose}
        defaultName="students"
        columns={studentColumns}
        rows={studentRows}
      />
    );

    expect(screen.getByText(/Export to Excel/i)).toBeInTheDocument();

    // 1. Add Condition block: age > 7 (row scope by default)
    fireEvent.click(screen.getByRole("button", { name: /\+ Condition/i }));
    fireEvent.change(screen.getByLabelText("Column for rule 1"), {
      target: { value: "age" },
    });
    fireEvent.change(screen.getByLabelText("Operator for rule 1"), {
      target: { value: ">" },
    });
    fireEvent.change(screen.getByLabelText("Value for rule 1"), {
      target: { value: "7" },
    });

    // 2. Add Null Check block: note IS NOT NULL
    fireEvent.click(screen.getByRole("button", { name: /\+ Null Check/i }));
    fireEvent.change(screen.getByLabelText("Column for rule 2"), {
      target: { value: "note" },
    });

    // 3. Add Enum / Constant block: status -> click Detect values
    fireEvent.click(screen.getByRole("button", { name: /\+ Enum \/ Constant/i }));
    fireEvent.change(screen.getByLabelText("Column for rule 3"), {
      target: { value: "status" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Detect values/i }));

    // Distinct status values (ACTIVE, PENDING, INACTIVE) should be populated
    expect(screen.getByDisplayValue("ACTIVE")).toBeInTheDocument();
    expect(screen.getByDisplayValue("PENDING")).toBeInTheDocument();
    expect(screen.getByDisplayValue("INACTIVE")).toBeInTheDocument();

    // Active rule badge should show 3 active rules
    expect(screen.getByText(/3 active/i)).toBeInTheDocument();

    // Export Excel (.xlsx)
    fireEvent.click(screen.getByRole("button", { name: /Export Excel/i }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("lets users inline-rename column headers in Live Preview and reset them", async () => {
    const onClose = vi.fn();
    render(
      <ExcelExportModal
        isOpen={true}
        onClose={onClose}
        defaultName="students"
        columns={studentColumns}
        rows={studentRows}
      />
    );

    // Click 'name' header in Live Preview to edit inline
    fireEvent.click(screen.getByRole("button", { name: "Rename column name" }));
    const nameInput = screen.getByLabelText("Edit column header name");
    fireEvent.change(nameInput, { target: { value: "Student Name" } });
    fireEvent.keyDown(nameInput, { key: "Tab" });

    // Tab should commit 'Student Name' and move focus to editing 'age'
    expect(screen.getByText("Student Name")).toBeInTheDocument();
    const ageInput = screen.getByLabelText("Edit column header age");
    fireEvent.change(ageInput, { target: { value: "Tuổi" } });
    fireEvent.keyDown(ageInput, { key: "Enter" });

    expect(screen.getByText("Tuổi")).toBeInTheDocument();
    expect(screen.getByText("2 renamed")).toBeInTheDocument();

    // Pressing Escape while editing cancels edit without closing modal
    fireEvent.click(screen.getByRole("button", { name: "Rename column status" }));
    const statusInput = screen.getByLabelText("Edit column header status");
    fireEvent.change(statusInput, { target: { value: "Temp" } });
    fireEvent.keyDown(statusInput, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText("Temp")).not.toBeInTheDocument();

    // Reset names restores all original headers
    fireEvent.click(screen.getByRole("button", { name: /Reset names/i }));
    expect(screen.queryByText("Student Name")).not.toBeInTheDocument();
    expect(screen.queryByText("Tuổi")).not.toBeInTheDocument();
    expect(screen.queryByText(/renamed/i)).not.toBeInTheDocument();
  });
});
