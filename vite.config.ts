import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { defineConfig } from "vitest/config";

/** iam-data links to source maps it does not ship, which floods the dev log. */
const dropBrokenSourceMaps: Plugin = {
  name: "drop-broken-source-maps",
  apply: "serve",
  enforce: "pre",
  async load(id) {
    const file = id.split("?")[0];
    if (!/@cloud-copilot\/iam-data\/dist\/.*\.js$/.test(file)) return null;
    const code = await readFile(file, "utf8");
    return { code: code.replace(/^\/\/# sourceMappingURL=.*$/m, ""), map: null };
  },
};

export default defineConfig({
  plugins: [
    dropBrokenSourceMaps,
    react(),
    tailwindcss(),
    // iam-data loads its JSON at runtime; serve it from our own origin.
    viteStaticCopy({
      targets: [
        {
          src: "node_modules/@cloud-copilot/iam-data/data/**/*.json",
          dest: "iam-data",
          rename: { stripBase: 3 },
        },
      ],
    }),
  ],
  // Exposes IAM_DATA_ROOT (see .env) to iam-data through import.meta.env.
  envPrefix: ["VITE_", "IAM_DATA_"],
  optimizeDeps: {
    exclude: ["@cloud-copilot/iam-data"],
    // Vite does not scan workers by itself, and finding their dependencies late
    // breaks them on the first start.
    entries: ["index.html", "src/worker/*.worker.ts"],
  },
  worker: { format: "es" },
  test: { include: ["src/**/*.test.ts"] },
});
