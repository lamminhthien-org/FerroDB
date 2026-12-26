/**
 * @module utils/scriptFiles
 *
 * Helpers for naming, opening, importing, and saving `.sql` script files.
 * Uses Tauri's native OS file dialogs when running inside the desktop shell and
 * gracefully falls back to browser `<input type="file">` / Blob downloads in web/test environments.
 *
 * @example
 * ```ts
 * const fileName = buildDefaultScriptFileName({
 *   host: "localhost",
 *   databaseName: "analytics",
 * });
 * // => "localhost_analytics_2026-12-26_11-00-00.sql"
 * ```
 */
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api } from "../api/tauri";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function sanitizeSegment(raw: string | undefined | null, fallback: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return fallback;
  // If it looks like a file path (e.g. SQLite database path), take the basename
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  const base = parts.length > 0 ? parts[parts.length - 1] : trimmed;
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

/**
 * Builds the default tmp SQL script filename using the browser's local time:
 * `<db_host>_<db_name>_<YYYY-MM-DD>_<HH-mm-ss>.sql`
 */
export function buildDefaultScriptFileName(params: {
  host?: string | null;
  databaseName?: string | null;
  now?: Date;
}): string {
  const d = params.now ?? new Date();
  const hostSeg = sanitizeSegment(params.host, "local");
  const dbSeg = sanitizeSegment(params.databaseName, "db");
  const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const timePart = `${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
  return `${hostSeg}_${dbSeg}_${datePart}_${timePart}.sql`;
}

export function getBaseFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : filePath;
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

function downloadSqlFallback(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/sql;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.toLowerCase().endsWith(".sql") ? filename : `${filename}.sql`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function openBrowserFilePicker(): Promise<{
  filePath: string;
  fileName: string;
  content: string;
} | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".sql,.txt,text/plain,application/sql";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const content = await file.text();
      resolve({
        filePath: file.name,
        fileName: file.name,
        content,
      });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function pickOpenSqlFile(): Promise<{
  filePath: string;
  fileName: string;
  content: string;
} | null> {
  try {
    const selected = await openDialog({
      multiple: false,
      title: "Open SQL Script",
      filters: [
        { name: "SQL Scripts", extensions: ["sql"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!selected || Array.isArray(selected)) return null;
    const content = await api.readScriptFile(selected);
    return {
      filePath: selected,
      fileName: getBaseFileName(selected),
      content,
    };
  } catch (err) {
    if (!isTauriRuntime()) {
      return openBrowserFilePicker();
    }
    throw err;
  }
}

export async function pickScriptFilesToImport(): Promise<
  Array<{ filePath: string; fileName: string }>
> {
  try {
    const selected = await openDialog({
      multiple: true,
      title: "Import SQL Script to Bookmarks",
      filters: [
        { name: "SQL Scripts", extensions: ["sql"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    return paths
      .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      .map((filePath) => ({
        filePath,
        fileName: getBaseFileName(filePath),
      }));
  } catch (err) {
    if (!isTauriRuntime()) {
      const picked = await openBrowserFilePicker();
      return picked ? [{ filePath: picked.filePath, fileName: picked.fileName }] : [];
    }
    throw err;
  }
}

export async function pickSaveAsSqlFile(
  defaultFileName: string,
  content: string
): Promise<{ filePath: string; fileName: string } | null> {
  const suggested = defaultFileName.toLowerCase().endsWith(".sql")
    ? defaultFileName
    : `${defaultFileName}.sql`;
  try {
    const targetPath = await saveDialog({
      title: "Save SQL Script As",
      defaultPath: suggested,
      filters: [
        { name: "SQL Scripts", extensions: ["sql"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!targetPath) return null;
    const finalPath = targetPath.toLowerCase().endsWith(".sql")
      ? targetPath
      : `${targetPath}.sql`;
    const writtenPath = await api.writeScriptFile(finalPath, content);
    return {
      filePath: writtenPath,
      fileName: getBaseFileName(writtenPath),
    };
  } catch (err) {
    if (!isTauriRuntime()) {
      downloadSqlFallback(content, suggested);
      return { filePath: suggested, fileName: suggested };
    }
    throw err;
  }
}
