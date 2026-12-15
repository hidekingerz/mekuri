import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const PORT = 4174;

/**
 * README と docs/manual.md のスクリーンショットを撮る（`pnpm screenshots`）。
 * 画面の確認（e2e）と同じく、ビルドした画面を e2e/tauri-mock.js の上で開き、docs/images/ に書き出す。
 * `pnpm test:e2e` からは外してある（*.shot.ts は e2e の testMatch に入らない）。
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.shot.ts",
  outputDir: "../.output/screenshots",
  // 撮る順に関係なく同じ画像になるよう、1 枚ずつ撮る
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Desktop Chrome"],
    deviceScaleFactor: 1,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
  },
  webServer: {
    command: `pnpm build && pnpm exec vite preview --port ${PORT} --strictPort`,
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    url: `http://localhost:${PORT}/index.html`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
