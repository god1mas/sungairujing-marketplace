import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { GlobalUserRole, PrismaClient } from "@prisma/client";
import { expect, test, type Page } from "@playwright/test";

const enabled = process.env.MERCHANT_LIFECYCLE_QA === "1";
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (
  enabled &&
  (url.hostname !== "127.0.0.1" ||
    url.port !== "55434" ||
    url.pathname !== "/srm_lifecycle_qa" ||
    process.env.DIRECT_URL !== process.env.DATABASE_URL)
) {
  throw new Error("Browser lifecycle requires disposable PostgreSQL only.");
}

test.skip(!enabled, "Requires explicit disposable QA providers");

test("register, admin delete, reuse WhatsApp, and log in with new identity", async ({
  page,
  browser,
}) => {
  const db = new PrismaClient();
  const suffix = randomBytes(4).readUInt32BE().toString().padStart(10, "0");
  const number = `0886${suffix}`;
  const oldPassword = "old-browser-qa-123";
  const newPassword = "new-browser-qa-456";
  const adminPassword = randomBytes(20).toString("base64url");
  const adminUsername = `qa_lifecycle_${suffix}`;
  const merchantName = `Browser lifecycle QA ${suffix}`;
  const admin = await db.user.create({
    data: {
      name: "Browser QA Admin",
      whatsappNumber: `62865${suffix}`,
      passwordHash: await hash(adminPassword),
      globalRole: GlobalUserRole.SUPER_ADMIN,
      adminUsername,
    },
  });

  const register = async (target: Page, password: string) => {
    await target.goto("/register");
    await target.getByLabel("Nama lengkap pemilik").fill("Browser QA Owner");
    await target.getByLabel("Nama merchant").fill(merchantName);
    await target.getByLabel("Nomor WhatsApp").fill(number);
    await target.getByLabel("Password").fill(password);
    await target.getByLabel("Alamat merchant").fill("Disposable QA only");
    await target.getByLabel(/Saya menyetujui/).check();
    await target
      .getByRole("button", { name: "Daftar sebagai merchant" })
      .click();
    await expect(target).toHaveURL(/\/login\?registered=1/, {
      timeout: 30_000,
    });
  };

  try {
    await register(page, oldPassword);
    const first = await db.user.findUniqueOrThrow({
      where: { whatsappNumber: `62886${suffix}` },
      select: { id: true },
    });
    const firstMerchant = await db.merchantMembership.findFirstOrThrow({
      where: { userId: first.id },
      select: { merchantId: true },
    });
    await page.getByLabel("Nomor WhatsApp").fill(number);
    await page.getByLabel("Password").fill(oldPassword);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    const adminContext = await browser.newContext();
    try {
      const adminPage = await adminContext.newPage();
      await adminPage.goto("/admin/login");
      await adminPage.getByLabel("Username").fill(adminUsername);
      await adminPage.getByLabel("Password").fill(adminPassword);
      await adminPage
        .getByRole("button", { name: "Masuk sebagai Admin" })
        .click();
      await expect(adminPage).toHaveURL(/\/admin$/, { timeout: 30_000 });
      await adminPage.goto("/admin/merchants");
      await adminPage
        .getByRole("listitem")
        .filter({ hasText: merchantName })
        .getByRole("link", { name: "Kelola" })
        .click();
      await adminPage.getByLabel(/Ketik HAPUS/).fill(`HAPUS ${merchantName}`);
      await adminPage
        .getByRole("button", { name: "Hapus merchant permanen" })
        .click();
      await expect(adminPage).toHaveURL(/\/admin\/merchants(?:\?.*)?$/, {
        timeout: 30_000,
      });
      expect(await db.user.findUnique({ where: { id: first.id } })).toBeNull();
    } finally {
      await adminContext.close();
    }

    // Keep merchant A's real browser cookie instead of signing out or reusing
    // the context for registration B.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login(?:\?.*)?$/, { timeout: 30_000 });

    const secondContext = await browser.newContext();
    try {
      const secondPage = await secondContext.newPage();
      await register(secondPage, newPassword);
      const second = await db.user.findUniqueOrThrow({
        where: { whatsappNumber: `62886${suffix}` },
        select: { id: true },
      });
      const secondMerchant = await db.merchantMembership.findFirstOrThrow({
        where: { userId: second.id },
        select: { merchantId: true },
      });
      expect(second.id).not.toBe(first.id);
      expect(secondMerchant.merchantId).not.toBe(firstMerchant.merchantId);

      await page.goto("/dashboard/products");
      await expect(page).toHaveURL(/\/login(?:\?.*)?$/, { timeout: 30_000 });
      await page.goto("/dashboard/profile");
      await expect(page).toHaveURL(/\/login(?:\?.*)?$/, { timeout: 30_000 });

      await secondPage.getByLabel("Nomor WhatsApp").fill(number);
      await secondPage.getByLabel("Password").fill(oldPassword);
      await secondPage.getByRole("button", { name: "Login" }).click();
      await expect(secondPage.locator("form [role='alert']")).toContainText(
        "Nomor WhatsApp atau password tidak sesuai.",
      );
      await secondPage.getByLabel("Password").fill(newPassword);
      await secondPage.getByRole("button", { name: "Login" }).click();
      await expect(secondPage).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
      await secondPage.screenshot({
        path: "test-results/merchant-lifecycle-qa.png",
        fullPage: false,
      });
    } finally {
      await secondContext.close();
    }
  } finally {
    const user = await db.user.findUnique({
      where: { whatsappNumber: `62886${suffix}` },
    });
    if (user) {
      const memberships = await db.merchantMembership.findMany({
        where: { userId: user.id },
        select: { merchantId: true },
      });
      for (const membership of memberships) {
        await db.merchant.delete({ where: { id: membership.merchantId } });
      }
      await db.user.delete({ where: { id: user.id } });
    }
    await db.moderationAction.deleteMany({ where: { actorUserId: admin.id } });
    await db.user.delete({ where: { id: admin.id } });
    await db.$disconnect();
  }
});
