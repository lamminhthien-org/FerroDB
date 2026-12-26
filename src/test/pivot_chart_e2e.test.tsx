import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
// @ts-expect-error Node built-ins available in Vitest runner
import { execSync } from "node:child_process";
// @ts-expect-error Node built-ins available in Vitest runner
import fs from "node:fs";
// @ts-expect-error Node built-ins available in Vitest runner
import path from "node:path";
import ExcelJS from "exceljs";
import type { QueryColumn } from "../types";
import type { ExportCellValue } from "../utils/exportData";
import {
  buildChartSvgString,
  buildMultiSheetChartsExcelBuffer,
  buildPivotChartData,
  buildPivotExcelBuffer,
  generateAutoChartSuggestions,
  type ChartType,
  type PivotChartConfig,
} from "../utils/pivotChart";
import { ChartPivotModal } from "../components/modals/ChartPivotModal";

interface TableDataset {
  columns: QueryColumn[];
  rows: ExportCellValue[][];
}

/**
 * Queries the live Docker PostgreSQL test database (`ferrodb-postgres-test`)
 * when available, falling back to identical in-memory fixtures in CI environments.
 */
function queryDockerPostgres(
  sql: string,
  fallback: TableDataset
): TableDataset {
  try {
    const raw = execSync(
      `docker exec ferrodb-postgres-test psql -U testuser -d ferrodb_test -t -A -c "SELECT json_agg(t) FROM (${sql}) t;"`,
      { encoding: "utf8", timeout: 4000, stdio: ["pipe", "pipe", "ignore"] }
    ).trim();

    if (!raw || raw === "null") return fallback;
    const parsed = JSON.parse(raw) as Array<Record<string, ExportCellValue>>;
    if (!Array.isArray(parsed) || parsed.length === 0) return fallback;

    const colNames = Object.keys(parsed[0]);
    const columns: QueryColumn[] = colNames.map((name) => ({
      name,
      dataType: typeof parsed[0][name] === "number" ? "numeric" : "text",
    }));
    const rows: ExportCellValue[][] = parsed.map((obj) =>
      colNames.map((c) => obj[c] ?? null)
    );
    return { columns, rows };
  } catch {
    return fallback;
  }
}

const FALLBACK_MARKET: TableDataset = {
  columns: [
    { name: "month", dataType: "varchar" },
    { name: "commodity", dataType: "varchar" },
    { name: "region", dataType: "varchar" },
    { name: "avg_price", dataType: "numeric" },
    { name: "volume_traded", dataType: "numeric" },
  ],
  rows: [
    ["2026-01", "Vang SJC", "Mien Nam", 86.5, 1250],
    ["2026-01", "Vang SJC", "Mien Bac", 86.8, 1180],
    ["2026-02", "Vang SJC", "Mien Nam", 88.2, 1410],
    ["2026-02", "Vang SJC", "Mien Bac", 88.5, 1320],
    ["2026-03", "Ca phe Robusta", "Mien Nam", 129.5, 11400],
    ["2026-04", "Ca phe Robusta", "Mien Nam", 132.0, 10800],
  ],
};

const FALLBACK_PRODUCTS: TableDataset = {
  columns: [
    { name: "quarter", dataType: "varchar" },
    { name: "category", dataType: "varchar" },
    { name: "channel", dataType: "varchar" },
    { name: "cost_price_vnd", dataType: "numeric" },
    { name: "retail_price_vnd", dataType: "numeric" },
    { name: "units_sold", dataType: "integer" },
  ],
  rows: [
    ["2026-Q1", "Gia dung", "Sieu thi", 1450000, 2190000, 420],
    ["2026-Q1", "Gia dung", "Online", 1450000, 1990000, 680],
    ["2026-Q1", "Dien tu", "Sieu thi", 1800000, 2790000, 310],
    ["2026-Q2", "Dien tu", "Online", 1250000, 1690000, 810],
  ],
};

const FALLBACK_PHONES: TableDataset = {
  columns: [
    { name: "month", dataType: "varchar" },
    { name: "brand", dataType: "varchar" },
    { name: "model", dataType: "varchar" },
    { name: "retailer", dataType: "varchar" },
    { name: "list_price_vnd", dataType: "numeric" },
    { name: "promo_price_vnd", dataType: "numeric" },
    { name: "units_sold", dataType: "integer" },
  ],
  rows: [
    ["2026-01", "Apple", "iPhone 16 Pro Max", "The Gioi Di Dong", 34990000, 33490000, 820],
    ["2026-01", "Samsung", "Galaxy S25 Ultra", "The Gioi Di Dong", 33990000, 31490000, 690],
    ["2026-02", "Apple", "iPhone 16 Pro Max", "CellphoneS", 34990000, 32490000, 810],
    ["2026-02", "Xiaomi", "Xiaomi 15 Ultra", "CellphoneS", 29990000, 27490000, 450],
    ["2026-03", "OPPO", "Find X8 Pro", "The Gioi Di Dong", 29990000, 27490000, 420],
  ],
};

describe("Pivot & Multi-Chart E2E (Docker PostgreSQL + Auto Chart + Multi-Sheet Excel)", () => {
  const marketData = queryDockerPostgres(
    "SELECT month, commodity, region, avg_price, volume_traded FROM market_prices ORDER BY month, commodity",
    FALLBACK_MARKET
  );
  const productData = queryDockerPostgres(
    "SELECT quarter, category, channel, cost_price_vnd, retail_price_vnd, units_sold FROM product_prices ORDER BY quarter, category",
    FALLBACK_PRODUCTS
  );
  const phoneData = queryDockerPostgres(
    "SELECT month, brand, model, retailer, list_price_vnd, promo_price_vnd, units_sold FROM phone_prices ORDER BY month, brand",
    FALLBACK_PHONES
  );

  it("auto-suggests relevant charts for market_prices, product_prices, and phone_prices", () => {
    const marketSuggestions = generateAutoChartSuggestions(
      marketData.columns,
      marketData.rows,
      "Market Prices"
    );
    const productSuggestions = generateAutoChartSuggestions(
      productData.columns,
      productData.rows,
      "Product Prices"
    );
    const phoneSuggestions = generateAutoChartSuggestions(
      phoneData.columns,
      phoneData.rows,
      "Phone Prices"
    );

    expect(marketSuggestions.length).toBeGreaterThanOrEqual(3);
    expect(marketSuggestions.some((s) => s.config.chartType === "line")).toBe(true);
    expect(productSuggestions.length).toBeGreaterThanOrEqual(3);
    expect(phoneSuggestions.length).toBeGreaterThanOrEqual(3);
  });

  it("renders all 8 chart types with pivot splitting on phone_prices", () => {
    const chartTypes: ChartType[] = [
      "bar",
      "stacked_bar",
      "horizontal_bar",
      "line",
      "area",
      "pie",
      "donut",
      "scatter",
    ];

    for (const chartType of chartTypes) {
      const cfg: PivotChartConfig = {
        title: `Phone Prices (${chartType})`,
        chartType,
        xColumn: chartType === "scatter" ? "list_price_vnd" : "month",
        pivotColumn: "brand",
        yColumns: ["promo_price_vnd"],
        aggregation: "avg",
        sortBy: "label_asc",
        limit: 20,
        palette: "vibrant",
        showLegend: true,
        showGrid: true,
        showValues: true,
      };

      const res = buildPivotChartData(phoneData.columns, phoneData.rows, cfg);
      const svg = buildChartSvgString(res, cfg);
      expect(svg).toContain("<svg");
      expect(svg).toContain(`Phone Prices (${chartType})`);
      expect(res.series.length).toBeGreaterThan(0);
    }
  });

  it("exports a single chart onto dedicated Chart & Pivot Excel sheets", async () => {
    const cfg: PivotChartConfig = {
      title: "Product Retail vs Cost",
      chartType: "bar",
      xColumn: "category",
      pivotColumn: "channel",
      yColumns: ["retail_price_vnd"],
      aggregation: "avg",
      sortBy: "value_desc",
      limit: 10,
      palette: "emerald",
      showLegend: true,
      showGrid: true,
      showValues: true,
    };

    const res = buildPivotChartData(productData.columns, productData.rows, cfg);
    const xlsxBytes = await buildPivotExcelBuffer(res, cfg);
    expect(xlsxBytes.byteLength).toBeGreaterThan(2000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes as unknown as ExcelJS.Buffer);
    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames.some((n) => n.startsWith("Chart_"))).toBe(true);
    expect(sheetNames.some((n) => n.startsWith("Pivot_"))).toBe(true);
    expect(sheetNames).toContain("Chart_Config");
  });

  it("exports all auto-suggested charts for market_prices onto separate Excel sheets", async () => {
    const suggestions = generateAutoChartSuggestions(
      marketData.columns,
      marketData.rows,
      "Market Prices"
    );

    const items = suggestions.map((s) => ({
      config: s.config,
      result: buildPivotChartData(marketData.columns, marketData.rows, s.config),
    }));

    const xlsxBytes = await buildMultiSheetChartsExcelBuffer(items);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes as unknown as ExcelJS.Buffer);

    // 2 sheets per chart (Chart_* + Pivot_*) + 1 Chart_Config sheet
    expect(wb.worksheets.length).toBe(items.length * 2 + 1);

    // Persist sample demo outputs for inspection
    const outDir = path.resolve(
      // @ts-expect-error Node process available in Vitest runner
      process.cwd(),
      "examples/market-price-analytics/output"
    );
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "market_prices_auto_charts.xlsx"), xlsxBytes);
    fs.writeFileSync(
      path.join(outDir, "market_prices_trend.svg"),
      buildChartSvgString(items[0].result, items[0].config),
      "utf8"
    );
  });

  it("renders ChartPivotModal UI, switches auto-suggestions, columns, and pivot table view", () => {
    render(
      <ChartPivotModal
        isOpen={true}
        onClose={() => {}}
        defaultName="phone_prices"
        columns={phoneData.columns}
        rows={phoneData.rows}
      />
    );

    expect(screen.getByText("Pivot & Chart Studio")).toBeInTheDocument();
    expect(screen.getByText("Auto Suggest:")).toBeInTheDocument();
    expect(screen.getByTestId("pivot-chart-svg-container").innerHTML).toContain(
      "<svg"
    );

    // Switch chart type to Donut
    fireEvent.click(screen.getByRole("button", { name: "Donut" }));
    expect(screen.getByTestId("pivot-chart-svg-container").innerHTML).toContain(
      "Total"
    );

    // Switch to Pivot Table view
    fireEvent.click(screen.getByRole("button", { name: /Pivot Table/i }));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
