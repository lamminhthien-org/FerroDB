import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  parseWhereConditions,
  evaluateWhereCondition,
  getMatchingWhereConditions,
} from "../utils/whereHighlight";

// Mock Monaco Editor for UI test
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
      databaseName: "testdb",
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
import type { EditorTab } from "../types";

describe("WHERE condition highlight parser & evaluator", () => {
  it("parses multiple WHERE conditions and assigns distinct colors", () => {
    const sql = `
      SELECT id, name, age, gender
      FROM users u
      WHERE u.age >= 20
        AND name ILIKE '%an%'
        AND gender = 'female'
      ORDER BY id DESC
      LIMIT 50;
    `;
    const conds = parseWhereConditions(sql);
    expect(conds).toHaveLength(3);

    expect(conds[0].column).toBe("age");
    expect(conds[0].operator).toBe(">=");
    expect(conds[0].values).toEqual(["20"]);

    expect(conds[1].column).toBe("name");
    expect(conds[1].operator).toBe("ILIKE");
    expect(conds[1].values).toEqual(["%an%"]);

    expect(conds[2].column).toBe("gender");
    expect(conds[2].operator).toBe("=");
    expect(conds[2].values).toEqual(["female"]);

    // Each condition gets a distinct color
    const colorNames = new Set(conds.map((c) => c.color.name));
    expect(colorNames.size).toBe(3);
  });

  it("handles BETWEEN, IN, IS NULL, and OR conditions without breaking BETWEEN ... AND", () => {
    const sql =
      "SELECT * FROM users WHERE age BETWEEN 18 AND 30 OR status IN ('active', 'vip') OR deleted_at IS NULL";
    const conds = parseWhereConditions(sql);
    expect(conds).toHaveLength(3);

    expect(conds[0].column).toBe("age");
    expect(conds[0].operator).toBe("BETWEEN");
    expect(conds[0].values).toEqual(["18", "30"]);

    expect(conds[1].column).toBe("status");
    expect(conds[1].operator).toBe("IN");
    expect(conds[1].values).toEqual(["active", "vip"]);

    expect(conds[2].column).toBe("deleted_at");
    expect(conds[2].operator).toBe("IS NULL");

    expect(evaluateWhereCondition(conds[0], 25)).toBe(true);
    expect(evaluateWhereCondition(conds[0], 35)).toBe(false);
    expect(evaluateWhereCondition(conds[1], "vip")).toBe(true);
    expect(evaluateWhereCondition(conds[1], "banned")).toBe(false);
    expect(evaluateWhereCondition(conds[2], null)).toBe(true);
    expect(evaluateWhereCondition(conds[2], "2026-01-01")).toBe(false);
  });

  it("evaluates matching cells accurately for OR queries", () => {
    const conds = parseWhereConditions(
      "SELECT name, age, gender FROM users WHERE age > 30 OR gender = 'female'"
    );
    expect(getMatchingWhereConditions("age", 35, conds)).toHaveLength(1);
    expect(getMatchingWhereConditions("age", 22, conds)).toHaveLength(0);
    expect(getMatchingWhereConditions("gender", "female", conds)).toHaveLength(1);
    expect(getMatchingWhereConditions("gender", "male", conds)).toHaveLength(0);
  });
});

describe("SqlEditorTab WHERE highlight UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders colored WHERE legend and highlights matching result cells with distinct colors", async () => {
    const sql =
      "SELECT id, name, age, gender FROM users WHERE age >= 25 OR name ILIKE '%an%' OR gender = 'female'";

    (api.executeSql as any).mockResolvedValue({
      columns: [
        { name: "id", dataType: "int4" },
        { name: "name", dataType: "text" },
        { name: "age", dataType: "int4" },
        { name: "gender", dataType: "text" },
      ],
      rows: [
        [1, "Lan", 28, "female"],
        [2, "Minh", 19, "male"],
      ],
      rowCount: 2,
      durationMs: 12,
    });

    const tab: EditorTab = {
      id: "tab-where-1",
      type: "sql",
      title: "Query 1",
      connectionId: "conn-1",
      sqlContent: sql,
    };

    const { container } = render(<SqlEditorTab tab={tab} />);

    // Execute query
    fireEvent.click(screen.getByTitle("Execute SQL Statement (Cmd/Ctrl+Enter)"));

    await waitFor(() => {
      expect(screen.getByTestId("where-highlight-legend")).toBeInTheDocument();
    });

    // Legend shows all 3 conditions
    expect(screen.getByText("age >= 25")).toBeInTheDocument();
    expect(screen.getByText("name ILIKE '%an%'")).toBeInTheDocument();
    expect(screen.getByText("gender = 'female'")).toBeInTheDocument();

    // Row 1 has 3 highlighted cells (Lan, 28, female), each with a distinct background color
    const highlightedCells = container.querySelectorAll("td[data-where-highlight]");
    expect(highlightedCells.length).toBe(3);

    const bgColors = new Set(
      Array.from(highlightedCells).map(
        (el) => (el as HTMLElement).style.backgroundColor
      )
    );
    expect(bgColors.size).toBe(3);

    // Clicking a condition pill in the legend hides its highlight
    fireEvent.click(screen.getByText("age >= 25"));
    expect(container.querySelectorAll("td[data-where-highlight]").length).toBe(2);

    // Toggling off the main WHERE highlight button removes all highlights
    fireEvent.click(screen.getByText("WHERE (3)"));
    expect(container.querySelectorAll("td[data-where-highlight]").length).toBe(0);
    expect(screen.queryByTestId("where-highlight-legend")).not.toBeInTheDocument();
  });
});
