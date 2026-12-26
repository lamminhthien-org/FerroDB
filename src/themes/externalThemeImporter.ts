/**
 * @module themes/externalThemeImporter
 *
 * Imports custom UI color themes from either:
 * 1. Native FerroLensDB `ThemeDefinition` JSON files, or
 * 2. Standard VS Code Color Theme JSON / JSONC files (with `//`, `/* *\/` comments and trailing commas).
 *
 * @example
 * ```ts
 * const theme = parseExternalThemeJson(rawJsonText, "My Custom Theme");
 * // Or fetch directly from a remote GitHub raw URL:
 * const remote = await fetchExternalThemeFromUrl(ONLINE_THEME_PRESETS[0].url);
 * ```
 */
import type { ThemeDefinition, ThemePalette } from "./themeCatalog";

/** Metadata describing a curated remote theme preset available for one-click import. */
export interface OnlineThemePreset {
  id: string;
  name: string;
  author: string;
  source: string;
  url: string;
  isLight?: boolean;
}

export const ONLINE_THEME_PRESETS: OnlineThemePreset[] = [
  {
    id: "catppuccin-frappe-online",
    name: "Catppuccin Frappé",
    author: "Catppuccin",
    source: "GitHub (catppuccin/vscode)",
    url: "https://raw.githubusercontent.com/catppuccin/vscode/main/packages/catppuccin-vsc/themes/frappe.json",
  },
  {
    id: "catppuccin-macchiato-online",
    name: "Catppuccin Macchiato",
    author: "Catppuccin",
    source: "GitHub (catppuccin/vscode)",
    url: "https://raw.githubusercontent.com/catppuccin/vscode/main/packages/catppuccin-vsc/themes/macchiato.json",
  },
  {
    id: "vitesse-dark-online",
    name: "Vitesse Dark",
    author: "Anthony Fu",
    source: "GitHub (antfu/vscode-theme-vitesse)",
    url: "https://raw.githubusercontent.com/antfu/vscode-theme-vitesse/main/themes/vitesse-dark.json",
  },
  {
    id: "vitesse-light-online",
    name: "Vitesse Light",
    author: "Anthony Fu",
    source: "GitHub (antfu/vscode-theme-vitesse)",
    url: "https://raw.githubusercontent.com/antfu/vscode-theme-vitesse/main/themes/vitesse-light.json",
    isLight: true,
  },
  {
    id: "poimandres-online",
    name: "Poimandres",
    author: "drcmda",
    source: "GitHub (drcmda/poimandres-theme)",
    url: "https://raw.githubusercontent.com/drcmda/poimandres-theme/main/themes/poimandres-color-theme.json",
  },
  {
    id: "everforest-dark-online",
    name: "Everforest Dark",
    author: "sainnhe",
    source: "GitHub (sainnhe/everforest-vscode)",
    url: "https://raw.githubusercontent.com/sainnhe/everforest-vscode/master/themes/everforest-dark.json",
  },
];

function stripJsonCommentsAndTrailingCommas(raw: string): string {
  // Remove /* ... */ and // ... comments outside strings
  let out = "";
  let inString = false;
  let escape = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < raw.length && raw[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "").trim();
  if (clean.length < 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55;
}

function pickColor(
  colors: Record<string, string>,
  keys: string[],
  fallback: string
): string {
  for (const key of keys) {
    const val = colors[key];
    if (typeof val === "string" && val.trim().startsWith("#")) {
      return val.trim();
    }
  }
  return fallback;
}

export function parseExternalThemeJson(
  rawText: string,
  fallbackName = "Imported Theme",
  sourceUrl?: string
): ThemeDefinition {
  const cleaned = stripJsonCommentsAndTrailingCommas(rawText);
  const data = JSON.parse(cleaned) as Record<string, unknown>;

  // Case 1: Native FerroLensDB ThemeDefinition format
  if (data.palette && typeof data.palette === "object") {
    const p = data.palette as Partial<ThemePalette>;
    const bg = p.bg || "#1e1e1e";
    const isLight =
      typeof data.isLight === "boolean" ? data.isLight : isLightHex(bg);
    const palette: ThemePalette = {
      bg,
      bgInset: p.bgInset || bg,
      surface: p.surface || "#252526",
      surfaceAlt: p.surfaceAlt || "#2d2d30",
      surfaceHover: p.surfaceHover || "#3e3e42",
      border: p.border || "#3c3c3c",
      borderSubtle: p.borderSubtle || "#2d2d2d",
      accent: p.accent || "#007acc",
      accentHover: p.accentHover || p.accent || "#1f8ad2",
      accentSubtle: p.accentSubtle || "rgba(0, 122, 204, 0.2)",
      text: p.text || (isLight ? "#1f2328" : "#d4d4d4"),
      textStrong: p.textStrong || (isLight ? "#000000" : "#ffffff"),
      textMuted: p.textMuted || (isLight ? "#656d76" : "#969696"),
      success: p.success || "#3fb950",
      danger: p.danger || "#f85149",
      warning: p.warning || "#d29922",
    };
    const name =
      (typeof data.name === "string" && data.name.trim()) || fallbackName;
    const id =
      (typeof data.id === "string" && data.id.trim()) ||
      `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
    return {
      id,
      name,
      subtitle:
        (typeof data.subtitle === "string" && data.subtitle) ||
        "Imported custom theme",
      category: "custom",
      isLight,
      preview: {
        rail: palette.surface,
        canvas: palette.bg,
        bar: palette.border,
        accent: palette.accent,
        add: palette.success,
        del: palette.danger,
      },
      palette,
      sourceUrl,
    };
  }

  // Case 2: VS Code Color Theme JSON format
  const colors = (data.colors as Record<string, string>) || {};
  const bg = pickColor(
    colors,
    ["editor.background", "canvas.background"],
    "#1e1e1e"
  );
  const typeField = typeof data.type === "string" ? data.type.toLowerCase() : "";
  const isLight =
    typeField === "light" || typeField === "hc-light"
      ? true
      : typeField === "dark" || typeField === "hc-black"
        ? false
        : isLightHex(bg);

  const surface = pickColor(
    colors,
    [
      "sideBar.background",
      "activityBar.background",
      "panel.background",
      "editorGroupHeader.tabsBackground",
    ],
    isLight ? "#f3f4f6" : "#252526"
  );
  const surfaceAlt = pickColor(
    colors,
    [
      "titleBar.activeBackground",
      "statusBar.background",
      "tab.inactiveBackground",
      "input.background",
    ],
    isLight ? "#e5e7eb" : "#2d2d30"
  );
  const surfaceHover = pickColor(
    colors,
    [
      "list.hoverBackground",
      "toolbar.hoverBackground",
      "button.secondaryHoverBackground",
    ],
    isLight ? "#d1d5db" : "#3e3e42"
  );
  const border = pickColor(
    colors,
    [
      "panel.border",
      "sideBar.border",
      "editorGroup.border",
      "input.border",
      "contrastBorder",
    ],
    isLight ? "#d0d7de" : "#3c3c3c"
  );
  const accent = pickColor(
    colors,
    [
      "button.background",
      "focusBorder",
      "textLink.foreground",
      "activityBarBadge.background",
      "statusBarItem.remoteBackground",
    ],
    isLight ? "#0969da" : "#3574f0"
  );
  const text = pickColor(
    colors,
    ["editor.foreground", "foreground", "sideBar.foreground"],
    isLight ? "#1f2328" : "#d4d4d4"
  );
  const textMuted = pickColor(
    colors,
    [
      "descriptionForeground",
      "editorLineNumber.foreground",
      "tab.inactiveForeground",
    ],
    isLight ? "#656d76" : "#8b949e"
  );
  const success = pickColor(
    colors,
    [
      "gitDecoration.addedResourceForeground",
      "terminal.ansiGreen",
      "testing.iconPassed",
    ],
    isLight ? "#1a7f37" : "#3fb950"
  );
  const danger = pickColor(
    colors,
    [
      "errorForeground",
      "editorError.foreground",
      "gitDecoration.deletedResourceForeground",
      "terminal.ansiRed",
    ],
    isLight ? "#cf222e" : "#f85149"
  );
  const warning = pickColor(
    colors,
    [
      "editorWarning.foreground",
      "gitDecoration.modifiedResourceForeground",
      "terminal.ansiYellow",
    ],
    isLight ? "#9a6700" : "#d29922"
  );

  const name =
    (typeof data.name === "string" && data.name.trim()) || fallbackName;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const id = `custom-${slug}-${Date.now().toString(36)}`;

  const palette: ThemePalette = {
    bg,
    bgInset: surface,
    surface,
    surfaceAlt,
    surfaceHover,
    border,
    borderSubtle: border,
    accent,
    accentHover: accent,
    accentSubtle: `${accent}33`,
    text,
    textStrong: isLight ? "#000000" : "#ffffff",
    textMuted,
    success,
    danger,
    warning,
  };

  return {
    id,
    name,
    subtitle: sourceUrl ? "Imported from URL" : "Imported VS Code theme",
    category: "custom",
    isLight,
    preview: {
      rail: surface,
      canvas: bg,
      bar: border,
      accent,
      add: success,
      del: danger,
    },
    palette,
    sourceUrl,
  };
}

export async function fetchExternalThemeFromUrl(
  url: string,
  fallbackName?: string
): Promise<ThemeDefinition> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while fetching theme`);
  }
  const text = await res.text();
  const inferredName =
    fallbackName ||
    url
      .split("/")
      .pop()
      ?.replace(/\.json$/i, "")
      .replace(/[-_]+/g, " ") ||
    "Online Theme";
  return parseExternalThemeJson(text, inferredName, url);
}
