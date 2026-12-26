import React, { useMemo, useRef, useState } from "react";
import {
  Palette,
  X,
  Check,
  Search,
  Download,
  Upload,
  Globe,
  Trash2,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import {
  BUILTIN_THEMES,
  resolveTheme,
  type ThemeDefinition,
} from "../../themes/themeCatalog";
import {
  ONLINE_THEME_PRESETS,
  fetchExternalThemeFromUrl,
  parseExternalThemeJson,
} from "../../themes/externalThemeImporter";

type FilterTab = "all" | "dark" | "light" | "custom" | "online";

export const ThemePickerModal: React.FC = () => {
  const themeId = useAppStore((s) => s.themeId);
  const customThemes = useAppStore((s) => s.customThemes);
  const setTheme = useAppStore((s) => s.setTheme);
  const addCustomTheme = useAppStore((s) => s.addCustomTheme);
  const removeCustomTheme = useAppStore((s) => s.removeCustomTheme);
  const setModal = useAppStore((s) => s.setModal);

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [query, setQuery] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [importingId, setImportingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allThemes = useMemo(
    () => [...BUILTIN_THEMES, ...customThemes],
    [customThemes]
  );

  const resolvedActive = useMemo(
    () => resolveTheme(themeId, customThemes),
    [themeId, customThemes]
  );

  const filteredThemes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allThemes.filter((t) => {
      if (activeTab === "dark" && t.category !== "dark" && t.category !== "system") {
        return false;
      }
      if (activeTab === "light" && t.category !== "light" && t.category !== "system") {
        return false;
      }
      if (activeTab === "custom" && t.category !== "custom") {
        return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [allThemes, activeTab, query]);

  const handleImportUrl = async (url: string, presetName?: string, presetId?: string) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setImportingId(presetId || "url");
    try {
      const theme = await fetchExternalThemeFromUrl(trimmed, presetName);
      addCustomTheme(theme);
      setUrlInput("");
    } catch (err) {
      setErrorMsg(
        `Failed to load theme: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.json$/i, "");
      const theme = parseExternalThemeJson(text, baseName);
      addCustomTheme(theme);
      setActiveTab("custom");
    } catch (err) {
      setErrorMsg(
        `Invalid theme JSON: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      e.target.value = "";
    }
  };

  const renderPreview = (t: ThemeDefinition) => {
    if (t.split && t.lightPreview && t.darkPreview) {
      const lp = t.lightPreview;
      const dp = t.darkPreview;
      return (
        <div className="h-14 w-full rounded overflow-hidden flex border border-black/20">
          <div
            className="w-1/2 p-2 flex flex-col gap-1"
            style={{ background: lp.canvas, borderRight: "1px solid #8b949e55" }}
          >
            <div className="h-1.5 rounded" style={{ width: "70%", background: lp.accent }} />
            <div className="h-1 rounded" style={{ width: "90%", background: lp.add }} />
            <div className="h-1 rounded" style={{ width: "75%", background: lp.del }} />
            <div className="h-1.5 rounded" style={{ width: "55%", background: lp.rail }} />
          </div>
          <div
            className="w-1/2 p-2 flex flex-col gap-1"
            style={{ background: dp.canvas }}
          >
            <div className="h-1.5 rounded" style={{ width: "70%", background: dp.accent }} />
            <div className="h-1 rounded opacity-75" style={{ width: "90%", background: dp.add }} />
            <div className="h-1 rounded opacity-75" style={{ width: "75%", background: dp.del }} />
            <div className="h-1.5 rounded" style={{ width: "55%", background: dp.rail }} />
          </div>
        </div>
      );
    }

    const p = t.preview;
    return (
      <div
        className="h-14 w-full rounded overflow-hidden flex border border-black/20"
        style={{ background: p.canvas }}
      >
        <div
          className="w-1/3 p-1.5 flex flex-col gap-1"
          style={{ background: p.rail }}
        >
          <div className="h-1.5 rounded" style={{ width: "85%", background: p.accent }} />
          <div className="h-1 rounded" style={{ width: "70%", background: p.bar }} />
          <div className="h-1 rounded" style={{ width: "90%", background: p.bar }} />
          <div className="h-1 rounded" style={{ width: "60%", background: p.bar }} />
        </div>
        <div className="flex-1 p-1.5 flex flex-col gap-1">
          <div className="h-1.5 rounded" style={{ width: "48%", background: p.accent }} />
          <div className="h-1 rounded opacity-80" style={{ width: "88%", background: p.add }} />
          <div className="h-1 rounded opacity-80" style={{ width: "72%", background: p.del }} />
          <div className="h-1 rounded" style={{ width: "64%", background: p.bar }} />
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px]"
      onClick={() => setModal("themePicker", false)}
    >
      <div
        className="w-[780px] max-w-[94vw] max-h-[85vh] flex flex-col rounded-lg shadow-2xl border overflow-hidden"
        style={{
          backgroundColor: "var(--db-surface)",
          borderColor: "var(--db-border)",
          color: "var(--db-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: "var(--db-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Palette className="w-4 h-4" style={{ color: "var(--db-accent)" }} />
            <span>Appearance &amp; Theme</span>
            <span
              className="text-[11px] font-normal px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: "var(--db-surface-alt)",
                color: "var(--db-text-muted)",
              }}
            >
              {allThemes.length} themes
            </span>
          </div>
          <button
            onClick={() => setModal("themePicker", false)}
            className="p-1 rounded hover:opacity-80"
            style={{ color: "var(--db-text-muted)" }}
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter tabs & search */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b"
          style={{
            backgroundColor: "var(--db-bg)",
            borderColor: "var(--db-border-subtle)",
          }}
        >
          <div className="flex items-center gap-1">
            {(
              [
                ["all", "All"],
                ["dark", "Dark"],
                ["light", "Light"],
                ["custom", `Imported (${customThemes.length})`],
                ["online", "Download / Import"],
              ] as [FilterTab, string][]
            ).map(([tab, label]) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className="px-2.5 py-1 rounded text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active
                      ? "var(--db-accent)"
                      : "transparent",
                    color: active ? "#ffffff" : "var(--db-text-muted)",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {activeTab !== "online" && (
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: "var(--db-text-muted)" }}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter themes..."
                className="h-7 pl-8 pr-3 rounded text-xs border focus:outline-none"
                style={{
                  backgroundColor: "var(--db-surface)",
                  borderColor: "var(--db-border)",
                  color: "var(--db-text)",
                }}
              />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {errorMsg && (
            <div
              className="mb-3 px-3 py-2 rounded border text-xs flex items-center gap-2"
              style={{
                borderColor: "var(--db-danger)",
                color: "var(--db-danger)",
                backgroundColor: "rgba(248, 81, 73, 0.1)",
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {activeTab === "online" ? (
            <div className="space-y-4">
              {/* Import from URL */}
              <div
                className="p-3.5 rounded-lg border space-y-2"
                style={{
                  backgroundColor: "var(--db-bg)",
                  borderColor: "var(--db-border)",
                }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Globe className="w-3.5 h-3.5" style={{ color: "var(--db-accent)" }} />
                  <span>Import from URL (VS Code Theme JSON / FerroLensDB JSON)</span>
                </div>
                <p className="text-[11px]" style={{ color: "var(--db-text-muted)" }}>
                  Paste a raw JSON link from GitHub, VS Code Themes, Catppuccin, or Open VSX.
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://raw.githubusercontent.com/.../theme.json"
                    className="flex-1 h-8 px-2.5 rounded text-xs border focus:outline-none"
                    style={{
                      backgroundColor: "var(--db-surface)",
                      borderColor: "var(--db-border)",
                      color: "var(--db-text)",
                    }}
                  />
                  <button
                    disabled={!urlInput.trim() || importingId !== null}
                    onClick={() => handleImportUrl(urlInput)}
                    className="px-3 h-8 rounded text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50"
                    style={{ backgroundColor: "var(--db-accent)" }}
                  >
                    {importingId === "url" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>Download</span>
                  </button>
                </div>
              </div>

              {/* Import local JSON file */}
              <div
                className="p-3.5 rounded-lg border flex items-center justify-between gap-3"
                style={{
                  backgroundColor: "var(--db-bg)",
                  borderColor: "var(--db-border)",
                }}
              >
                <div>
                  <div className="text-xs font-semibold">
                    Import Local Theme File (.json)
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--db-text-muted)" }}>
                    Supports standard VS Code color theme JSON files or FerroLensDB theme JSON.
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleFileUpload}
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 h-8 rounded text-xs font-medium border flex items-center gap-1.5"
                  style={{
                    backgroundColor: "var(--db-surface-alt)",
                    borderColor: "var(--db-border)",
                    color: "var(--db-text)",
                  }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose .json</span>
                </button>
              </div>

              {/* Curated Online Presets */}
              <div className="space-y-2">
                <div className="text-xs font-semibold">
                  Quick Download from GitHub (VS Code Themes)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ONLINE_THEME_PRESETS.map((preset) => {
                    const isBusy = importingId === preset.id;
                    return (
                      <div
                        key={preset.id}
                        className="p-3 rounded-lg border flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: "var(--db-bg)",
                          borderColor: "var(--db-border)",
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">
                            {preset.name}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: "var(--db-text-muted)" }}
                          >
                            {preset.author} · {preset.source}
                          </div>
                        </div>
                        <button
                          disabled={importingId !== null}
                          onClick={() =>
                            handleImportUrl(preset.url, preset.name, preset.id)
                          }
                          className="px-2.5 py-1 rounded text-xs font-medium text-white flex items-center gap-1 shrink-0 disabled:opacity-50"
                          style={{ backgroundColor: "var(--db-accent)" }}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>Install</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : filteredThemes.length === 0 ? (
            <div
              className="py-12 text-center text-xs"
              style={{ color: "var(--db-text-muted)" }}
            >
              No themes match your filter.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredThemes.map((t) => {
                const isActive = themeId === t.id;
                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setTheme(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setTheme(t.id);
                      }
                    }}
                    className="group relative rounded-lg p-2.5 border text-left transition-all cursor-pointer"
                    style={{
                      backgroundColor: "var(--db-bg)",
                      borderColor: isActive
                        ? "var(--db-accent)"
                        : "var(--db-border)",
                      boxShadow: isActive
                        ? "0 0 0 1px var(--db-accent)"
                        : undefined,
                    }}
                  >
                    {renderPreview(t)}
                    <div className="mt-2 flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {t.name}
                        </div>
                        <div
                          className="text-[11px] truncate"
                          style={{ color: "var(--db-text-muted)" }}
                        >
                          {t.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {t.category === "custom" && (
                          <button
                            type="button"
                            title="Remove imported theme"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeCustomTheme(t.id);
                            }}
                            className="p-1 rounded opacity-70 hover:opacity-100"
                            style={{ color: "var(--db-danger)" }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isActive && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center text-white"
                            style={{ backgroundColor: "var(--db-accent)" }}
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-4 py-2.5 border-t text-xs"
          style={{
            backgroundColor: "var(--db-bg)",
            borderColor: "var(--db-border)",
          }}
        >
          <span style={{ color: "var(--db-text-muted)" }}>
            Active:{" "}
            <strong style={{ color: "var(--db-text)" }}>
              {themeId === "system"
                ? `System (${resolvedActive.name})`
                : resolvedActive.name}
            </strong>
          </span>
          <button
            onClick={() => setModal("themePicker", false)}
            className="px-3.5 py-1.5 rounded text-xs font-medium text-white"
            style={{ backgroundColor: "var(--db-accent)" }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
