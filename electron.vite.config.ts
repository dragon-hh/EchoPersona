import { resolve } from "node:path";

import { defineConfig } from "electron-vite";

const cjsOutput = {
  format: "cjs" as const,
  entryFileNames: "[name].js"
};

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        external: ["electron"],
        input: {
          index: resolve(__dirname, "src/main/index.ts")
        },
        output: cjsOutput
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        external: ["electron"],
        input: {
          index: resolve(__dirname, "src/preload/index.ts")
        },
        output: cjsOutput
      }
    }
  },
  renderer: {
    root: resolve(__dirname, "src/renderer")
  }
});
