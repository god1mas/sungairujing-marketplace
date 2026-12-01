import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "hotfix-local.spec.ts",
  timeout: 120_000,
  workers: 1,
  outputDir: join(tmpdir(), "sungairujing-hotfix-20261130"),
  use: {
    baseURL: "http://127.0.0.1:3112",
    viewport: { width: 390, height: 844 },
  },
});
