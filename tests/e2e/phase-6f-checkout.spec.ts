import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";

test.describe("Phase 6F checkout with synthetic local products", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    process.env.CHECKOUT_E2E_LOCAL_DB !== "1",
    "Requires an explicitly selected loopback-only local database.",
  );

  let prisma: PrismaClient;
  let categoryId: string | undefined;
  const merchantIds: string[] = [];
  const productIds: string[] = [];
  const suffix = randomUUID().slice(0, 8);
  const merchantSlug = `qa-checkout-merchant-${suffix}`;
  const otherMerchantSlug = `qa-checkout-other-${suffix}`;
  const productSlug = `qa-checkout-product-${suffix}`;
  const otherProductSlug = `qa-checkout-second-${suffix}`;

  test.beforeAll(async () => {
    process.loadEnvFile(".env");
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("Local test database is not configured.");
    const target = new URL(databaseUrl);
    if (
      target.hostname !== "127.0.0.1" ||
      target.port !== "55432" ||
      !target.pathname.includes("_dev")
    ) {
      throw new Error("Checkout E2E refuses any non-development database.");
    }

    prisma = new PrismaClient();
    const category = await prisma.category.create({
      data: { name: `QA Checkout ${suffix}`, slug: `qa-checkout-${suffix}` },
    });
    categoryId = category.id;
    for (const [slug, number] of [
      [merchantSlug, "6280000000011"],
      [otherMerchantSlug, "6280000000022"],
    ]) {
      const merchant = await prisma.merchant.create({
        data: {
          name: `QA Merchant ${slug}`,
          slug,
          address: "Alamat fixture lokal",
          publicWhatsappNumber: number,
          operationalStatus: "BUKA",
          status: "ACTIVE",
          verificationStatus: "BELUM_DIVERIFIKASI",
        },
      });
      merchantIds.push(merchant.id);
    }
    for (const [slug, merchantId, price] of [
      [productSlug, merchantIds[0], "12500.00"],
      [otherProductSlug, merchantIds[1], "7000.00"],
    ] as const) {
      const product = await prisma.product.create({
        data: {
          merchantId,
          categoryId: category.id,
          name: `Produk QA ${slug}`,
          slug,
          description: "Fixture checkout lokal sementara",
          price,
          unit: "buah",
          availabilityStatus: "TERSEDIA",
          moderationStatus: "ACTIVE",
        },
      });
      productIds.push(product.id);
    }
  });

  test.afterAll(async () => {
    if (!prisma) return;
    try {
      if (productIds.length) {
        await prisma.product.deleteMany({ where: { id: { in: productIds } } });
      }
      if (merchantIds.length) {
        await prisma.merchant.deleteMany({
          where: { id: { in: merchantIds } },
        });
      }
      if (categoryId)
        await prisma.category.delete({ where: { id: categoryId } });
      expect(
        await prisma.product.count({ where: { id: { in: productIds } } }),
      ).toBe(0);
      expect(
        await prisma.merchant.count({ where: { id: { in: merchantIds } } }),
      ).toBe(0);
      if (categoryId) {
        expect(await prisma.category.count({ where: { id: categoryId } })).toBe(
          0,
        );
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test("pickup checkout retains the form and uses only the selected merchant", async ({
    page,
  }) => {
    await page.goto(`/products/${productSlug}`);
    await page.getByRole("button", { name: "Tambah quantity" }).click();
    await page.getByRole("button", { name: "Tambah ke Cart" }).click();
    await page.goto(`/products/${otherProductSlug}`);
    await page.getByRole("button", { name: "Tambah ke Cart" }).click();
    await page.goto(`/checkout/${merchantSlug}`);

    await expect(
      page.getByRole("heading", { name: "Data Pembeli" }),
    ).toBeVisible();
    await expect(page.getByText("Total estimasi:")).toContainText("25.000");
    await page.getByLabel("Nama").fill("Pembeli QA");
    await page.getByLabel("Nomor WhatsApp").fill("nomor tidak valid");
    await page.getByRole("button", { name: "Siapkan WhatsApp" }).click();
    await expect(page.getByText("Nomor WhatsApp tidak valid.")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Data Pembeli" }),
    ).toBeVisible();
    await expect(page.getByLabel("Nama")).toHaveValue("Pembeli QA");
    await page.getByLabel("Nomor WhatsApp").fill("081234567890");
    await page.getByRole("button", { name: "Siapkan WhatsApp" }).click();
    const link = page.getByRole("link", { name: "Lanjut ke WhatsApp" });
    await expect(link).toBeVisible();
    const url = new URL((await link.getAttribute("href"))!);
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe("/6280000000011");
    expect(url.searchParams.get("text")).toContain("25.000");
    expect(url.searchParams.get("text")).toContain(
      `2x Produk QA ${productSlug}`,
    );
    expect(url.searchParams.get("text")).not.toContain(
      `Produk QA ${otherProductSlug}`,
    );
    // The link is inspected but never opened: no merchant receives a message.
  });

  test("delivery requires an address and preserves entered buyer data on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto(`/products/${productSlug}`);
    await page.getByRole("button", { name: "Tambah ke Cart" }).click();
    await page.goto(`/checkout/${merchantSlug}`);
    await page.getByLabel("Nama").fill("Pembeli QA");
    await page.getByLabel("Nomor WhatsApp").fill("081234567890");
    await page.getByLabel("Diantar").check();
    await page.getByLabel("Catatan (opsional)").fill("Catatan QA");
    await page.getByRole("button", { name: "Siapkan WhatsApp" }).click();
    await expect(
      page.getByText("Alamat wajib diisi untuk pengantaran."),
    ).toBeVisible();
    await expect(page.getByLabel("Nama")).toHaveValue("Pembeli QA");
    await expect(page.getByLabel("Catatan (opsional)")).toHaveValue(
      "Catatan QA",
    );
    await page.getByLabel("Alamat/lokasi").fill("Alamat QA lokal");
    await expect(
      page.getByText("Alamat wajib diisi untuk pengantaran."),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Siapkan WhatsApp" }).click();
    const link = page.getByRole("link", { name: "Lanjut ke WhatsApp" });
    await expect(link).toBeVisible();
    const message = new URL(
      (await link.getAttribute("href"))!,
    ).searchParams.get("text");
    expect(message).toContain("Alamat: Alamat QA lokal");
    expect(message).toContain("Catatan: Catatan QA");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
});
