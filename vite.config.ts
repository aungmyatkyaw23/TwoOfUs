import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-ignore Node APIs are used by Vite at build time; the browser app does not need @types/node.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-ignore Node APIs are used by Vite at build time; the browser app does not need @types/node.
import { resolve } from "node:path";

declare const process: { cwd(): string };

const precacheBuiltAssets = {
  name: "twoofus-precache-built-assets",
  apply: "build" as const,
  closeBundle() {
    const outputDir = resolve(process.cwd(), "dist");
    const assetsDir = resolve(outputDir, "assets");
    const workerPath = resolve(outputDir, "sw.js");
    const buildAssets = readdirSync(assetsDir)
      .filter((file: string) => /\.(?:js|css)$/.test(file))
      .map((file: string) => `/assets/${file}`);
    const worker = readFileSync(workerPath, "utf8")
      .replace("const BUILD_ASSETS = [];", `const BUILD_ASSETS = ${JSON.stringify(buildAssets)};`);
    writeFileSync(workerPath, worker);
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), precacheBuiltAssets],
});
