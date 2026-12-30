import crypto from "crypto";
import fs from "fs";
import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig, splitVendorChunkPlugin } from "vite";
import svgr from "vite-plugin-svgr";
import { visualizer } from "rollup-plugin-visualizer";
import tsconfigPaths from "vite-tsconfig-paths";

function getLocaleVersion(): string {
  const localesDir = path.resolve(__dirname, "public/statics/locales");
  const hash = crypto.createHash("sha256");
  if (fs.existsSync(localesDir)) {
    for (const file of fs.readdirSync(localesDir).sort()) {
      if (file.endsWith(".json")) {
        hash.update(file);
        hash.update(fs.readFileSync(path.join(localesDir, file)));
      }
    }
  }
  return hash.digest("hex").slice(0, 8);
}

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __LOCALE_VERSION__: JSON.stringify(getLocaleVersion()),
  },
  plugins: [
    tsconfigPaths(),
    react({
      include: "**/*.tsx",
    }),
    svgr(),
    visualizer(),
    splitVendorChunkPlugin(),
  ],
});
