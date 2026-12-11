import { defineConfig, type Plugin } from "vite";
import { listHtml } from "./src/list.ts";

/** Bakes the site list into index.html so no-JS / no-WebGL visitors and crawlers get real content. */
function staticList(): Plugin {
  return {
    name: "static-site-list",
    transformIndexHtml(html) {
      return html.replace("<!--SITE_LIST-->", listHtml());
    },
  };
}

export default defineConfig({
  plugins: [staticList()],
  build: {
    target: "es2022",
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "three", test: /node_modules[\\/]three/ }],
        },
      },
    },
  },
});
