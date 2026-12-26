import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ExcelJS from "exceljs";
import portfolioSql from "../../examples/financial-analysis/queries/01_portfolio_risk_and_alpha.sql?raw";
import creditRiskSql from "../../examples/financial-analysis/queries/02_credit_risk_delinquency.sql?raw";
import amlMonitoringSql from "../../examples/financial-analysis/queries/03_aml_fraud_monitoring.sql?raw";
import earningsKpiSql from "../../examples/financial-analysis/queries/04_earnings_kpi_screening.sql?raw";
import portfolioPresetRaw from "../../examples/financial-analysis/presets/portfolio_highlight_preset.json?raw";
import amlPresetRaw from "../../examples/financial-analysis/presets/aml_monitoring_highlight_preset.json?raw";
import {
  parseWhereConditions,
  getMatchingWhereConditions,
} from "../utils/whereHighlight";
import {
  buildExcelWorkbookBuffer,
  buildHtmlExport,
  parseHighlightBlocksJson,
  type HighlightBlock,
} from "../utils/exportData";
import type { EditorTab, QueryColumn } from "../types";

// Mock Monaco Editor for UI E2E
vi.mock("@monaco-editor/react", () => ({
  default: ({ value, onChange }: any) => (
    <textarea
      data-testid="mock-monaco-editor"
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));

vi.mock("../api/tauri", () => ({
  api: {
    getSchemaMetadata: vi.fn().mockResolvedValue({
      databaseName: "financial_analytics",
      tables: [],
      views: [],
      schemas: [],
    }),
    getTableMetadata: vi.fn().mockResolvedValue(null),
    executeSql: vi.fn(),
  },
}));

import { api } from "../api/tauri";
import { SqlEditorTab } from "../components/editors/SqlEditorTab";
import { ExcelExportModal } from "../components/modals/ExcelExportModal";

const SAVED_FINANCIAL_QUERIES = [
  { file: "01_portfolio_risk_and_alpha.sql", sql: portfolioSql, expectedMinConditions: 5 },
  { file: "02_credit_risk_delinquency.sql", sql: creditRiskSql, expectedMinConditions: 5 },
  { file: "03_aml_fraud_monitoring.sql", sql: amlMonitoringSql, expectedMinConditions: 5 },
  { file: "04_earnings_kpi_screening.sql", sql: earningsKpiSql, expectedMinConditions: 4 },
];

const portfolioColumns: QueryColumn[] = [
  { name: "ticker", dataType: "varchar" },
  { name: "company_name", dataType: "varchar" },
  { name: "sector", dataType: "varchar" },
  { name: "region", dataType: "varchar" },
  { name: "market_value", dataType: "numeric" },
  { name: "unrealized_pnl", dataType: "numeric" },
  { name: "pnl_pct", dataType: "numeric" },
  { name: "pe_ratio", dataType: "numeric" },
  { name: "risk_rating", dataType: "varchar" },
  { name: "analyst_signal", dataType: "varchar" },
  { name: "audit_note", dataType: "varchar" },
];

const portfolioRows: (string | number | boolean | null)[][] = [
  ["NVDA", "NVIDIA Corp", "Technology", "US", 166080, 67080, 67.76, 52.4, "HIGH", "STRONG_BUY", "AI datacenter momentum"],
  ["LLY", "Eli Lilly and Co", "Healthcare", "US", 124880, 35280, 39.38, 84.2, "MEDIUM", "STRONG_BUY", "GLP-1 pipeline leader"],
  ["TSM", "Taiwan Semiconductor", "Technology", "APAC", 114725, 31525, 37.89, 26.4, "MEDIUM", "STRONG_BUY", "Leading-edge foundry moat"],
  ["JPM", "JPMorgan Chase & Co", "Financials", "US", 107400, 21400, 24.88, 12.1, "LOW", "STRONG_BUY", "Strong NII & capital ratio"],
  ["MSFT", "Microsoft Corp", "Technology", "US", 192825, 28575, 17.4, 34.8, "LOW", "BUY", null],
  ["TSLA", "Tesla Inc", "Consumer Disc", "US", 87400, -15800, -15.31, 68.5, "CRITICAL", "SELL", "Margin compression risk"],
  ["BA", "Boeing Co", "Industrials", "US", 57400, -16800, -22.64, null, "CRITICAL", "SELL", "Negative FCF & delivery delays"],
  ["INTC", "Intel Corp", "Technology", "US", 36300, -21450, -37.14, null, "CRITICAL", "SELL", "Foundry capex burn"],
];

const amlColumns: QueryColumn[] = [
  { name: "txn_id", dataType: "varchar" },
  { name: "counterparty", dataType: "varchar" },
  { name: "country", dataType: "varchar" },
  { name: "txn_type", dataType: "varchar" },
  { name: "amount_usd", dataType: "numeric" },
  { name: "risk_score", dataType: "integer" },
  { name: "compliance_status", dataType: "varchar" },
  { name: "alert_reason", dataType: "varchar" },
];

const amlRows: (string | number | boolean | null)[][] = [
  ["TXN-9003", "Offshore Holdings Ltd", "Cayman", "WIRE", 240000, 94, "BLOCKED", "Sanctioned jurisdiction match"],
  ["TXN-9007", "Shell Logistics Corp", "Panama", "WIRE", 175000, 91, "BLOCKED", "Beneficial owner mismatch"],
  ["TXN-9009", "Zenith Digital Assets", "UAE", "CRYPTO_BRIDGE", 98500, 88, "FLAGGED", "Unverified VASP counterparty"],
  ["TXN-9001", "Global Clearing House", "US", "WIRE", 125000, 82, "FLAGGED", "Structuring pattern detected"],
  ["TXN-9005", "Nova Crypto Exchange", "Singapore", "CRYPTO_BRIDGE", 89000, 76, "UNDER_REVIEW", "High-velocity bridge transfer"],
  ["TXN-9002", "EuroTrade GmbH", "Germany", "FX_SWAP", 48500, 18, "CLEARED", null],
];

describe("Financial Analysis E2E: Colored WHERE Queries & Multi-Condition Excel Export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses all 4 saved financial SQL queries into distinct colored WHERE conditions", () => {
    for (const { sql, expectedMinConditions } of SAVED_FINANCIAL_QUERIES) {
      const conds = parseWhereConditions(sql);
      expect(conds.length).toBeGreaterThanOrEqual(expectedMinConditions);

      // Verify distinct palette colors are assigned
      const uniqueColors = new Set(conds.map((c) => c.color.name));
      expect(uniqueColors.size).toBe(conds.length);
    }

    // Verify specific matching on portfolio query
    const portfolioConds = parseWhereConditions(portfolioSql);
    expect(getMatchingWhereConditions("pnl_pct", 67.76, portfolioConds)).toHaveLength(1);
    expect(getMatchingWhereConditions("pnl_pct", -22.64, portfolioConds)).toHaveLength(1);
    expect(getMatchingWhereConditions("risk_rating", "CRITICAL", portfolioConds)).toHaveLength(1);
    expect(getMatchingWhereConditions("analyst_signal", "STRONG_BUY", portfolioConds)).toHaveLength(1);
    expect(getMatchingWhereConditions("audit_note", "AI datacenter momentum", portfolioConds)).toHaveLength(1);
    expect(getMatchingWhereConditions("audit_note", null, portfolioConds)).toHaveLength(0);
  });

  it("executes portfolio query in SqlEditorTab and renders colored WHERE legend + highlighted cells", async () => {
    (api.executeSql as any).mockResolvedValue({
      columns: portfolioColumns,
      rows: portfolioRows,
      rowsAffected: 0,
      executionTimeMs: 4.2,
      queryType: "SELECT",
    });

    const tab: EditorTab = {
      id: "tab-fin-1",
      title: "01_portfolio_risk_and_alpha.sql",
      type: "sql",
      connectionId: "conn-fin-sqlite",
      sqlContent: portfolioSql,
    };

    const { container } = render(<SqlEditorTab tab={tab} />);

    // Execute query
    const runBtn = screen.getByTitle("Execute SQL Statement (Cmd/Ctrl+Enter)");
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByTestId("where-highlight-legend")).toBeInTheDocument();
      expect(screen.getByText("NVDA")).toBeInTheDocument();
      expect(screen.getByText("INTC")).toBeInTheDocument();
    });

    // Verify cells actually receive highlight background styles with multiple distinct colors
    const highlightedCells = container.querySelectorAll("td[data-where-highlight]");
    expect(highlightedCells.length).toBeGreaterThan(10);
    const distinctColors = new Set(
      Array.from(highlightedCells).map((el) => (el as HTMLElement).style.backgroundColor)
    );
    expect(distinctColors.size).toBeGreaterThanOrEqual(4);
  });

  it("exports Equity Portfolio to Excel (.xlsx) and Styled HTML with 6 multi-condition color rules", async () => {
    const blocks: HighlightBlock[] = parseHighlightBlocksJson(portfolioPresetRaw);
    expect(blocks).toHaveLength(6);

    const options = {
      fileName: "equity_portfolio_report",
      sheetName: "Equity Portfolio",
      includeHeaderStyle: true,
      freezeHeader: true,
      autoFilter: true,
      autoFitColumns: true,
      zebraStriping: true,
      blocks,
    };

    // 1. Build Excel .xlsx buffer and verify styles via ExcelJS
    const buffer = await buildExcelWorkbookBuffer({
      columns: portfolioColumns,
      rows: portfolioRows,
      options,
    });
    expect(buffer.byteLength).toBeGreaterThan(5000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer as ArrayBuffer);
    const ws = wb.getWorksheet("Equity Portfolio");
    expect(ws).toBeDefined();

    // Row 2 = NVDA (pnl_pct=67.76 -> #BBF7D0, risk_rating=HIGH -> #FED7AA, analyst_signal=STRONG_BUY -> #99F6E4)
    const nvdaPnlCell = ws!.getRow(2).getCell(7);
    expect((nvdaPnlCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFBBF7D0");

    const nvdaRiskCell = ws!.getRow(2).getCell(9);
    expect((nvdaRiskCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFED7AA");

    const nvdaSignalCell = ws!.getRow(2).getCell(10);
    expect((nvdaSignalCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FF99F6E4");

    // Row 8 = BA (pnl_pct=-22.64 -> row fill #FEE2E2, pe_ratio=null -> #E9D5FF, risk_rating=CRITICAL -> #FECACA)
    const baTickerCell = ws!.getRow(8).getCell(1);
    expect((baTickerCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFEE2E2");

    const baPeCell = ws!.getRow(8).getCell(8);
    expect((baPeCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFE9D5FF");

    const baRiskCell = ws!.getRow(8).getCell(9);
    expect((baRiskCell.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFECACA");

    // 2. Build Styled HTML export and verify color rules are embedded
    const html = buildHtmlExport({
      columns: portfolioColumns,
      rows: portfolioRows,
      title: "Equity Portfolio — Alpha & Risk Screening",
      blocks,
    });
    expect(html).toContain("#BBF7D0");
    expect(html).toContain("#FEE2E2");
    expect(html).toContain("#99F6E4");
    expect(html).toContain("#E9D5FF");
    expect(html).toContain("NVDA");
    expect(html).toContain("Boeing Co");
  });

  it("exports AML Monitoring dataset to Excel (.xlsx) with BETWEEN, >=, enum_map, and null_check rules", async () => {
    const blocks = parseHighlightBlocksJson(amlPresetRaw);
    expect(blocks).toHaveLength(4);

    const buffer = await buildExcelWorkbookBuffer({
      columns: amlColumns,
      rows: amlRows,
      options: {
        fileName: "aml_monitoring_report",
        sheetName: "AML Alerts",
        includeHeaderStyle: true,
        freezeHeader: true,
        autoFilter: true,
        autoFitColumns: true,
        zebraStriping: true,
        blocks,
      },
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer as ArrayBuffer);
    const ws = wb.getWorksheet("AML Alerts")!;

    // Row 2 = TXN-9003 (amount=240000 -> #FED7AA, risk_score=94 -> #FECACA, status=BLOCKED -> #FECACA, alert_reason -> #E9D5FF)
    expect((ws.getRow(2).getCell(5).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFED7AA");
    expect((ws.getRow(2).getCell(6).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFECACA");
    expect((ws.getRow(2).getCell(7).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFECACA");
    expect((ws.getRow(2).getCell(8).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFE9D5FF");

    // Row 7 = TXN-9002 (CLEARED -> #BBF7D0, alert_reason=null -> not purple)
    expect((ws.getRow(7).getCell(7).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFBBF7D0");
  });

  it("opens ExcelExportModal with financial data and renders live preview", () => {
    render(
      <ExcelExportModal
        isOpen={true}
        onClose={vi.fn()}
        columns={portfolioColumns}
        rows={portfolioRows}
        defaultName="equity_portfolio_report"
      />
    );

    expect(screen.getByText(/Export to Excel/i)).toBeInTheDocument();
    expect(screen.getByText("NVDA")).toBeInTheDocument();
    expect(screen.getByText("TSLA")).toBeInTheDocument();
  });

  it("renames column headers when exporting Excel (.xlsx) and Styled HTML while preserving highlight rules", async () => {
    const blocks = parseHighlightBlocksJson(portfolioPresetRaw);

    const columnHeaders: Record<number, string> = {
      0: "Ticker",
      1: "Company",
      4: "Market Value ($)",
      6: "PnL (%)",
      8: "Risk Level",
      9: "Analyst Rating",
      10: "Audit Remarks",
    };

    // 1. Excel (.xlsx) export with custom column headers
    const buffer = await buildExcelWorkbookBuffer({
      columns: portfolioColumns,
      rows: portfolioRows,
      options: {
        fileName: "equity_portfolio_custom_headers",
        sheetName: "Portfolio",
        includeHeaderStyle: true,
        freezeHeader: true,
        autoFilter: true,
        autoFitColumns: true,
        zebraStriping: true,
        blocks,
        columnHeaders,
      },
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer.buffer as ArrayBuffer);
    const ws = wb.getWorksheet("Portfolio")!;

    expect(ws.getRow(1).getCell(1).value).toBe("Ticker");
    expect(ws.getRow(1).getCell(2).value).toBe("Company");
    expect(ws.getRow(1).getCell(3).value).toBe("sector"); // untouched fallback
    expect(ws.getRow(1).getCell(5).value).toBe("Market Value ($)");
    expect(ws.getRow(1).getCell(7).value).toBe("PnL (%)");
    expect(ws.getRow(1).getCell(9).value).toBe("Risk Level");
    expect(ws.getRow(1).getCell(10).value).toBe("Analyst Rating");
    expect(ws.getRow(1).getCell(11).value).toBe("Audit Remarks");

    // Highlight rules still match by original SQL column names
    expect((ws.getRow(2).getCell(7).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFBBF7D0");
    expect((ws.getRow(8).getCell(1).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFEE2E2");

    // 2. Styled HTML export with custom column headers (and no col-type by default)
    const html = buildHtmlExport({
      title: "Equity Portfolio — Renamed Headers",
      columns: portfolioColumns,
      rows: portfolioRows,
      blocks,
      columnHeaders,
    });

    expect(html).toContain("<th><div>Ticker</div></th>");
    expect(html).toContain("<th><div>Market Value ($)</div></th>");
    expect(html).toContain("<th><div>PnL (%)</div></th>");
    expect(html).toContain("<th><div>Risk Level</div></th>");
    expect(html).not.toContain('<span class="col-type">');
    expect(html).toContain("#BBF7D0");

    // 3. Inline column header renaming in ExcelExportModal live preview
    render(
      <ExcelExportModal
        isOpen={true}
        onClose={vi.fn()}
        columns={portfolioColumns}
        rows={portfolioRows}
        defaultName="equity_portfolio_report"
      />
    );

    const pnlHeader = screen.getByText("pnl_pct");
    fireEvent.click(pnlHeader);

    const input = await screen.findByDisplayValue("pnl_pct");
    fireEvent.change(input, { target: { value: "PnL (%)" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("PnL (%)")).toBeInTheDocument();
    });
  });
});
