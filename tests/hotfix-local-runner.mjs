// Local-only harness. Does not read production staging files or accept remote services.
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

const mode = process.argv[2] ?? "inspect";
nextEnv.loadEnvConfig("C:/Project/SungairujingMarketplace", true, {
  info() {},
  error() {},
});
const dbUrl = new URL(process.env.DATABASE_URL ?? "");
const developmentDatabaseUrl = process.env.DATABASE_URL;
const storageUrl = new URL(process.env.SUPABASE_URL ?? "");
if (
  dbUrl.hostname !== "127.0.0.1" ||
  dbUrl.port !== "55432" ||
  storageUrl.hostname !== "127.0.0.1" ||
  storageUrl.port !== "54321"
)
  throw new Error(
    "Local-only hotfix verification requires the approved loopback services.",
  );
dbUrl.pathname = "/sungairujing_hotfix_verify";
process.env.DATABASE_URL = dbUrl.href;
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.NEXTAUTH_URL = "http://127.0.0.1:3112";
process.env.APP_URL = process.env.NEXTAUTH_URL;
process.env.AUTH_SECRET = randomBytes(32).toString("base64url");
process.env.NEXTAUTH_SECRET = process.env.AUTH_SECRET;
process.env.AUTH_DIAGNOSTIC_LOGGING = "false";
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.env.VISITOR_HASH_PEPPER = randomBytes(32).toString("base64url");
process.env.HOTFIX_LOCAL_VERIFICATION = "1";
process.env.PORT = "3112";

if (mode === "inspect" || mode === "cleanup") {
  const db = new PrismaClient();
  try {
    if (mode === "cleanup") {
      await db.user.deleteMany({
        where: {
          name: "Admin QA Hotfix",
          adminUsername: { startsWith: "qa_" },
          merchantMemberships: { none: {} },
        },
      });
      const developmentDb = new PrismaClient({
        datasources: { db: { url: developmentDatabaseUrl } },
      });
      try {
        console.log(
          JSON.stringify({
            originalDevelopment: {
              users: await developmentDb.user.count(),
              merchants: await developmentDb.merchant.count(),
              products: await developmentDb.product.count(),
            },
          }),
        );
      } finally {
        await developmentDb.$disconnect();
      }
    }
    const columns =
      await db.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='admin_username'`;
    console.log(
      JSON.stringify({
        localOnly: true,
        adminUsernameColumn: columns.length === 1,
        users: await db.user.count(),
        merchants: await db.merchant.count(),
        products: await db.product.count(),
      }),
    );
    const res = await fetch(`${storageUrl.origin}/storage/v1/bucket`, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    const buckets = await res.json();
    console.log(
      JSON.stringify({
        storageStatus: res.status,
        buckets: Array.isArray(buckets)
          ? buckets.map((bucket) => ({ id: bucket.id, public: bucket.public }))
          : [],
      }),
    );
  } catch {
    console.error(
      "Local provider inspection failed; no raw provider error logged.",
    );
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
} else {
  const args =
    mode === "integration"
      ? [
          "node_modules/vitest/vitest.mjs",
          "run",
          "src/services/hotfix-local.integration.test.ts",
          "--maxWorkers=1",
        ]
      : mode === "migrate"
        ? ["node_modules/prisma/build/index.js", "migrate", "deploy"]
        : mode === "serve"
          ? [
              "node_modules/next/dist/bin/next",
              "dev",
              "--hostname",
              "127.0.0.1",
              "-p",
              "3112",
            ]
          : [
              "node_modules/@playwright/test/cli.js",
              "test",
              "tests/e2e/hotfix-local.spec.ts",
              "--workers=1",
              "--reporter=list",
              "--config=playwright.hotfix.config.ts",
            ];
  const child = spawn(process.execPath, args, {
    env: process.env,
    stdio: "inherit",
  });
  child.on("exit", (code) => {
    process.exitCode = code ?? 1;
  });
}
