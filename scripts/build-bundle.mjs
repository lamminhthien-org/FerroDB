#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const isDebug = args.includes("--debug");
const isUniversal = args.includes("--universal");
const dryRun = args.includes("--dry-run");

const targetsFlagIdx = args.indexOf("--targets");
const customTargets =
  targetsFlagIdx !== -1 && args[targetsFlagIdx + 1]
    ? args[targetsFlagIdx + 1]
    : null;

const platform = os.platform(); // 'darwin' | 'win32' | 'linux'
const arch = os.arch(); // 'arm64' | 'x64' | ...

const OS_PRESETS = {
  darwin: {
    label: "macOS",
    bundles: "dmg,app",
    bundleDir: "macos",
  },
  win32: {
    label: "Windows",
    bundles: "nsis,msi",
    bundleDir: "nsis",
  },
  linux: {
    label: "Linux",
    bundles: "appimage,deb",
    bundleDir: "appimage",
  },
};

const preset = OS_PRESETS[platform];
if (!preset) {
  console.error(`Unsupported OS platform: ${platform}`);
  process.exit(1);
}

const bundles = customTargets || preset.bundles;
const tauriArgs = ["tauri", "build", "--bundles", bundles];

if (isDebug) {
  tauriArgs.push("--debug");
}

if (platform === "darwin" && isUniversal) {
  tauriArgs.push("--target", "universal-apple-darwin");
}

console.log("========================================");
console.log(` Detected OS   : ${preset.label} (${platform}/${arch})`);
console.log(` Bundle targets: ${bundles}`);
console.log(` Profile       : ${isDebug ? "debug" : "release"}`);
if (platform === "darwin" && isUniversal) {
  console.log(" Target arch   : universal-apple-darwin");
}
console.log(` Command       : pnpm ${tauriArgs.join(" ")}`);
console.log("========================================");

if (dryRun) {
  console.log("Dry run enabled — exiting without building.");
  process.exit(0);
}

const pnpmCmd = platform === "win32" ? "pnpm.cmd" : "pnpm";
const result = spawnSync(pnpmCmd, tauriArgs, {
  stdio: "inherit",
  cwd: process.cwd(),
  env: process.env,
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const profileDir = isDebug ? "debug" : "release";
const targetTripleDir =
  platform === "darwin" && isUniversal ? "universal-apple-darwin" : "";
const bundleRoot = path.join(
  process.cwd(),
  "src-tauri",
  "target",
  targetTripleDir,
  profileDir,
  "bundle"
);

console.log("\nBuild complete!");
if (fs.existsSync(bundleRoot)) {
  console.log(`Output bundles located in: ${bundleRoot}`);
  for (const entry of fs.readdirSync(bundleRoot)) {
    console.log(`  - ${path.join(bundleRoot, entry)}`);
  }
}
