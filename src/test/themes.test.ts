import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUILTIN_THEMES,
  applyThemeToDocument,
  resolveTheme,
  type ThemeDefinition,
} from "../themes/themeCatalog";
import {
  ONLINE_THEME_PRESETS,
  fetchExternalThemeFromUrl,
  parseExternalThemeJson,
} from "../themes/externalThemeImporter";

describe("themes/themeCatalog", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves system theme based on prefers-color-scheme", () => {
    const matchMediaMock = vi.fn().mockReturnValue({ matches: true });
    vi.stubGlobal("matchMedia", matchMediaMock);
    const light = resolveTheme("system", []);
    expect(light.isLight).toBe(true);

    matchMediaMock.mockReturnValue({ matches: false });
    const dark = resolveTheme("system", []);
    expect(dark.isLight).toBe(false);
  });

  it("resolves built-in, custom, and unknown fallback themes", () => {
    const custom: ThemeDefinition = {
      ...BUILTIN_THEMES[1],
      id: "my-custom",
      name: "My Custom",
      category: "custom",
    };
    expect(resolveTheme("my-custom", [custom]).id).toBe("my-custom");
    expect(resolveTheme("non-existent-id", []).id).toBe("ferrolensdb-dark");
  });

  it("applies resolved theme CSS variables and dataset attributes to documentElement", () => {
    const appliedDark = applyThemeToDocument("ferrolensdb-dark", []);
    expect(document.documentElement.dataset.theme).toBe(appliedDark.id);
    expect(document.documentElement.dataset.themeMode).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--db-bg")).toBe(
      appliedDark.palette.bg
    );

    const lightTheme = BUILTIN_THEMES.find((t) => t.isLight)!;
    const appliedLight = applyThemeToDocument(lightTheme.id, []);
    expect(document.documentElement.dataset.themeMode).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--db-accent")).toBe(
      appliedLight.palette.accent
    );
  });
});

describe("themes/externalThemeImporter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes curated online theme presets", () => {
    expect(ONLINE_THEME_PRESETS.length).toBeGreaterThan(0);
    expect(ONLINE_THEME_PRESETS[0].url).toContain("https://");
  });

  it("parses native FerroLensDB ThemeDefinition JSON with comments, trailing commas, and defaults", () => {
    const raw = `{
      // Single-line comment with "quoted" text
      /* Multi-line
         comment */
      "name": "Nord Custom",
      "palette": {
        "bg": "#ffffff",
      },
    }`;
    const parsed = parseExternalThemeJson(raw, "Fallback", "https://example.com/t.json");
    expect(parsed.name).toBe("Nord Custom");
    expect(parsed.isLight).toBe(true);
    expect(parsed.category).toBe("custom");
    expect(parsed.sourceUrl).toBe("https://example.com/t.json");
    expect(parsed.palette.text).toBe("#1f2328");

    const minimalDark = parseExternalThemeJson(
      JSON.stringify({
        id: "explicit-id",
        subtitle: "Custom sub",
        isLight: false,
        palette: {
          bg: "#111111",
          accent: "#ff0000",
        },
      })
    );
    expect(minimalDark.id).toBe("explicit-id");
    expect(minimalDark.name).toBe("Imported Theme");
    expect(minimalDark.subtitle).toBe("Custom sub");
    expect(minimalDark.isLight).toBe(false);
    expect(minimalDark.palette.accentHover).toBe("#ff0000");

    // Empty palette exercises all dark fallbacks including bg default
    const emptyPalette = parseExternalThemeJson(JSON.stringify({ palette: {} }));
    expect(emptyPalette.palette.bg).toBe("#1e1e1e");
    expect(emptyPalette.isLight).toBe(false);
  });

  it("parses VS Code color theme JSON (dark, light, inferred luminance, invalid hex, escaped strings)", () => {
    const vscodeDark = `{
      "name": "My \\"VSCode\\" Dark",
      "type": "dark",
      "colors": {
        "editor.background": "#101418",
        "sideBar.background": "#161b22",
        "titleBar.activeBackground": "#1c2128",
        "list.hoverBackground": "#2a313c",
        "panel.border": "#30363d",
        "button.background": "#2f81f7",
        "editor.foreground": "#e6edf3",
        "descriptionForeground": "#8b949e",
        "terminal.ansiGreen": "#3fb950",
        "errorForeground": "#f85149",
        "editorWarning.foreground": "#d29922"
      }
    }`;
    const dark = parseExternalThemeJson(vscodeDark);
    expect(dark.isLight).toBe(false);
    expect(dark.subtitle).toBe("Imported VS Code theme");
    expect(dark.palette.bg).toBe("#101418");

    const vscodeLight = JSON.stringify({
      type: "light",
      colors: {},
    });
    const light = parseExternalThemeJson(vscodeLight, "Light Fallback", "https://x/y.json");
    expect(light.isLight).toBe(true);
    expect(light.name).toBe("Light Fallback");
    expect(light.subtitle).toBe("Imported from URL");
    expect(light.palette.surface).toBe("#f3f4f6");

    // Inferred from bg luminance + invalid/short hex edge cases
    const inferredShort = parseExternalThemeJson(
      JSON.stringify({ colors: { "editor.background": "#fff" } })
    );
    expect(inferredShort.isLight).toBe(false);

    const inferredNaN = parseExternalThemeJson(
      JSON.stringify({ colors: { "editor.background": "#zzzzzz" } })
    );
    expect(inferredNaN.isLight).toBe(false);

    const noColors = parseExternalThemeJson(JSON.stringify({}));
    expect(noColors.palette.bg).toBe("#1e1e1e");
  });

  it("fetches external theme from URL and handles HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ colors: { "editor.background": "#121212" } }),
      })
    );
    const theme = await fetchExternalThemeFromUrl(
      "https://example.com/themes/my-cool_theme.json"
    );
    expect(theme.name).toBe("my cool theme");
    expect(theme.sourceUrl).toBe("https://example.com/themes/my-cool_theme.json");

    // Trailing slash URL exercises "Online Theme" fallback
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ colors: {} }),
      })
    );
    const trailing = await fetchExternalThemeFromUrl("https://example.com/");
    expect(trailing.name).toBe("Online Theme");

    // Explicit fallbackName
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ colors: {} }),
      })
    );
    const explicit = await fetchExternalThemeFromUrl("https://example.com/a.json", "Explicit");
    expect(explicit.name).toBe("Explicit");

    // Non-OK HTTP status throws
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
      })
    );
    await expect(
      fetchExternalThemeFromUrl("https://example.com/missing.json")
    ).rejects.toThrow("HTTP 404");
  });
});
