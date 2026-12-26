import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openDialogMock = vi.fn();
const saveDialogMock = vi.fn();
const readScriptFileMock = vi.fn();
const writeScriptFileMock = vi.fn();

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: (...args: unknown[]) => openDialogMock(...args),
  save: (...args: unknown[]) => saveDialogMock(...args),
}));

vi.mock("../api/tauri", () => ({
  api: {
    readScriptFile: (...args: unknown[]) => readScriptFileMock(...args),
    writeScriptFile: (...args: unknown[]) => writeScriptFileMock(...args),
  },
}));

import {
  buildDefaultScriptFileName,
  getBaseFileName,
  pickOpenSqlFile,
  pickSaveAsSqlFile,
  pickScriptFilesToImport,
} from "../utils/scriptFiles";

describe("utils/scriptFiles", () => {
  beforeEach(() => {
    openDialogMock.mockReset();
    saveDialogMock.mockReset();
    readScriptFileMock.mockReset();
    writeScriptFileMock.mockReset();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("builds default script filenames with sanitization and fallbacks", () => {
    const fixed = new Date(2026, 2, 5, 9, 4, 7);
    expect(
      buildDefaultScriptFileName({
        host: "db.prod.local",
        databaseName: "finance_db",
        now: fixed,
      })
    ).toBe("db.prod.local_finance_db_2026-03-05_09-04-07.sql");

    // Empty / invalid symbols / paths fallback cleanly
    expect(
      buildDefaultScriptFileName({
        host: "   ",
        databaseName: "/var/data/chinook.db",
        now: fixed,
      })
    ).toBe("local_chinook.db_2026-03-05_09-04-07.sql");

    expect(
      buildDefaultScriptFileName({
        host: "///",
        databaseName: "!!!",
        now: fixed,
      })
    ).toBe("local_db_2026-03-05_09-04-07.sql");

    // Uses current date when `now` omitted
    expect(buildDefaultScriptFileName({})).toMatch(
      /^local_db_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.sql$/
    );

    expect(getBaseFileName("/a/b/query.sql")).toBe("query.sql");
    expect(getBaseFileName("///")).toBe("///");
  });

  it("opens SQL file via native Tauri dialog and handles cancellation / Tauri errors", async () => {
    openDialogMock.mockResolvedValueOnce("/tmp/report.sql");
    readScriptFileMock.mockResolvedValueOnce("SELECT 1;");
    const res = await pickOpenSqlFile();
    expect(res).toEqual({
      filePath: "/tmp/report.sql",
      fileName: "report.sql",
      content: "SELECT 1;",
    });

    openDialogMock.mockResolvedValueOnce(null);
    expect(await pickOpenSqlFile()).toBeNull();

    // Rethrows when inside Tauri runtime
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    openDialogMock.mockRejectedValueOnce(new Error("dialog failed"));
    await expect(pickOpenSqlFile()).rejects.toThrow("dialog failed");
  });

  it("falls back to browser file picker for pickOpenSqlFile when not in Tauri runtime", async () => {
    openDialogMock.mockRejectedValueOnce(new Error("not tauri"));
    const fakeInput = {
      type: "",
      accept: "",
      files: [{ name: "browser.sql", text: async () => "SELECT 42;" }],
      onchange: null as null | (() => void),
      oncancel: null as null | (() => void),
      click() {
        this.onchange?.();
      },
    };
    const spy = vi
      .spyOn(document, "createElement")
      .mockReturnValueOnce(fakeInput as unknown as HTMLElement);

    const res = await pickOpenSqlFile();
    expect(res).toEqual({
      filePath: "browser.sql",
      fileName: "browser.sql",
      content: "SELECT 42;",
    });
    spy.mockRestore();

    // Browser file picker with empty selection and cancel
    openDialogMock.mockRejectedValueOnce(new Error("not tauri"));
    const emptyInput = {
      type: "",
      accept: "",
      files: [],
      onchange: null as null | (() => void),
      oncancel: null as null | (() => void),
      click() {
        this.onchange?.();
      },
    };
    vi.spyOn(document, "createElement").mockReturnValueOnce(
      emptyInput as unknown as HTMLElement
    );
    expect(await pickOpenSqlFile()).toBeNull();

    openDialogMock.mockRejectedValueOnce(new Error("not tauri"));
    const cancelInput = {
      type: "",
      accept: "",
      files: [],
      onchange: null as null | (() => void),
      oncancel: null as null | (() => void),
      click() {
        this.oncancel?.();
      },
    };
    vi.spyOn(document, "createElement").mockReturnValueOnce(
      cancelInput as unknown as HTMLElement
    );
    expect(await pickOpenSqlFile()).toBeNull();
  });

  it("imports multiple or single script files and handles browser fallback & Tauri error", async () => {
    openDialogMock.mockResolvedValueOnce(["/a/one.sql", "", "/b/two.sql"]);
    expect(await pickScriptFilesToImport()).toEqual([
      { filePath: "/a/one.sql", fileName: "one.sql" },
      { filePath: "/b/two.sql", fileName: "two.sql" },
    ]);

    openDialogMock.mockResolvedValueOnce("/a/single.sql");
    expect(await pickScriptFilesToImport()).toEqual([
      { filePath: "/a/single.sql", fileName: "single.sql" },
    ]);

    openDialogMock.mockResolvedValueOnce(null);
    expect(await pickScriptFilesToImport()).toEqual([]);

    // Browser fallback (selected & cancelled)
    openDialogMock.mockRejectedValueOnce(new Error("no tauri"));
    const impInput = {
      type: "",
      accept: "",
      files: [{ name: "imp.sql", text: async () => "SELECT 1;" }],
      onchange: null as null | (() => void),
      oncancel: null as null | (() => void),
      click() {
        impInput.onchange?.();
      },
    };
    vi.spyOn(document, "createElement").mockReturnValueOnce(
      impInput as unknown as HTMLElement
    );
    expect(await pickScriptFilesToImport()).toEqual([
      { filePath: "imp.sql", fileName: "imp.sql" },
    ]);

    openDialogMock.mockRejectedValueOnce(new Error("no tauri"));
    const cancelImpInput = {
      type: "",
      accept: "",
      files: [],
      onchange: null as null | (() => void),
      oncancel: null as null | (() => void),
      click() {
        cancelImpInput.oncancel?.();
      },
    };
    vi.spyOn(document, "createElement").mockReturnValueOnce(
      cancelImpInput as unknown as HTMLElement
    );
    expect(await pickScriptFilesToImport()).toEqual([]);

    // Tauri runtime rethrows
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    openDialogMock.mockRejectedValueOnce(new Error("import failed"));
    await expect(pickScriptFilesToImport()).rejects.toThrow("import failed");
  });

  it("saves SQL file via native dialog, appends .sql extension, and supports browser download fallback", async () => {
    saveDialogMock.mockResolvedValueOnce("/tmp/my_query");
    writeScriptFileMock.mockResolvedValueOnce("/tmp/my_query.sql");
    expect(await pickSaveAsSqlFile("my_query", "SELECT 1;")).toEqual({
      filePath: "/tmp/my_query.sql",
      fileName: "my_query.sql",
    });

    saveDialogMock.mockResolvedValueOnce("/tmp/already.sql");
    writeScriptFileMock.mockResolvedValueOnce("/tmp/already.sql");
    expect(await pickSaveAsSqlFile("already.sql", "SELECT 2;")).toEqual({
      filePath: "/tmp/already.sql",
      fileName: "already.sql",
    });

    saveDialogMock.mockResolvedValueOnce(null);
    expect(await pickSaveAsSqlFile("cancel.sql", "SELECT 3;")).toBeNull();

    // Browser download fallback
    saveDialogMock.mockRejectedValueOnce(new Error("no tauri"));
    const createObjectURL = vi.fn().mockReturnValue("blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickMock = vi.fn();
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") el.click = clickMock;
      return el;
    });

    const fallback = await pickSaveAsSqlFile("download_test", "SELECT 9;");
    expect(fallback).toEqual({
      filePath: "download_test.sql",
      fileName: "download_test.sql",
    });
    expect(clickMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");

    // Tauri runtime rethrows
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    saveDialogMock.mockRejectedValueOnce(new Error("save failed"));
    await expect(pickSaveAsSqlFile("err.sql", "SELECT 0;")).rejects.toThrow("save failed");
  });
});
