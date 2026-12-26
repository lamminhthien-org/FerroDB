import { defineConfig } from "vitepress";

export default defineConfig({
  title: "FerroLensDB",
  description:
    "Architecture, Code Reference, and Testing Documentation for FerroLensDB (Rust + Tauri v2 + React)",
  base: "/FerroLensDB/",
  cleanUrls: true,
  lastUpdated: true,

  themeConfig: {
    search: {
      provider: "local",
    },

    nav: [
      { text: "Overview", link: "/architecture/overview" },
      { text: "Frontend", link: "/architecture/frontend" },
      { text: "Backend (Rust)", link: "/architecture/backend" },
      { text: "IPC API", link: "/reference/ipc-api" },
      { text: "Testing & Coverage", link: "/guide/testing" },
    ],

    sidebar: [
      {
        text: "Architecture",
        items: [
          { text: "System Overview", link: "/architecture/overview" },
          { text: "Frontend Architecture", link: "/architecture/frontend" },
          { text: "Rust Backend Architecture", link: "/architecture/backend" },
        ],
      },
      {
        text: "API & Reference",
        items: [{ text: "Tauri IPC Command Reference", link: "/reference/ipc-api" }],
      },
      {
        text: "Quality & Development",
        items: [{ text: "Testing & Coverage Guide", link: "/guide/testing" }],
      },
    ],

    socialLinks: [
      { icon: "github", link: "https://github.com/lamminhthien-org/FerroLensDB" },
    ],

    footer: {
      message: "Released under the Apache-2.0 License.",
      copyright: "Copyright © FerroLensDB Contributors",
    },
  },
});
