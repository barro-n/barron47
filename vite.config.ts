import fs from "node:fs";
import path from "node:path";
import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";
import { sites } from "./build/sites-vite-plugin";
import { handleLocalContentRequest } from "./server/local-api";
import { startCrosswordRefresh } from "./app/lib/crossword-server";
import { startSpellingBeeRefresh } from "./app/lib/spelling-bee-server";
import { startWordleRefresh } from "./app/lib/wordle-server";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

function readHostingConfig(): { d1?: string | null; r2?: string | null } {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), ".openai", "hosting.json"), "utf8");
    const parsed = JSON.parse(raw) as { d1?: string | null; r2?: string | null };
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const { d1 = null, r2 = null } = readHostingConfig();

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

function localContentServer(): Plugin {
  return {
    name: "barron47-local-content-server",
    configureServer(server) {
      server.middlewares.use(handleLocalContentRequest);
      const stopCrossword = startCrosswordRefresh();
      const stopWordle = startWordleRefresh();
      const stopBee = startSpellingBeeRefresh();
      server.httpServer?.once("close", () => {
        stopCrossword();
        stopWordle();
        stopBee();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleLocalContentRequest);
      const stopCrossword = startCrosswordRefresh();
      const stopWordle = startWordleRefresh();
      const stopBee = startSpellingBeeRefresh();
      server.httpServer?.once("close", () => {
        stopCrossword();
        stopWordle();
        stopBee();
      });
    },
  };
}

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async () => {
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    preview: { allowedHosts: ["barron47.com", ".barron47.com"] },
    plugins: [
      localContentServer(),
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
