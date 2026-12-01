import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import sharp from "sharp";
import { expect, test } from "@playwright/test";

test.skip(
  process.env.HOTFIX_LOCAL_VERIFICATION !== "1",
  "Requires explicit loopback-only harness",
);
const base = "http://127.0.0.1:3112";

test("category mutations and realistic multiple-photo uploads on local providers", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const url = new URL(process.env.DATABASE_URL!);
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.pathname).toBe("/sungairujing_hotfix_verify");
  const db = new PrismaClient();
  const suffix = randomBytes(5).toString("hex");
  const password = randomBytes(24).toString("base64url");
  const username = `qa_${suffix}`;
  const admin = await db.user
    .create({
      data: {
        name: "Admin QA Hotfix",
        whatsappNumber: `62831${Date.now().toString().slice(-8)}`,
        adminUsername: username,
        passwordHash: await hash(password),
        globalRole: "SUPER_ADMIN",
      },
    })
    .catch(() => {
      throw new Error("Local admin fixture setup failed");
    });
  const owner = await db.user
    .create({
      data: {
        name: "Merchant QA Hotfix",
        whatsappNumber: `62832${Date.now().toString().slice(-8)}`,
        passwordHash: await hash(password),
        globalRole: "USER",
      },
    })
    .catch(() => {
      throw new Error("Local merchant fixture setup failed");
    });
  const merchant = await db.merchant
    .create({
      data: {
        name: `Merchant QA ${suffix}`,
        slug: `qa-${suffix}`,
        address: "Alamat QA lokal",
        publicWhatsappNumber: owner.whatsappNumber,
        operationalStatus: "BUKA",
        verificationStatus: "BELUM_DIVERIFIKASI",
        memberships: { create: { userId: owner.id, role: "OWNER" } },
      },
    })
    .catch(() => {
      throw new Error("Local merchant setup failed");
    });
  const categoryName = `Kategori QA ${suffix}`;
  const context = await browser.newContext();
  const page = await context.newPage();
  const directory = join(tmpdir(), "sungairujing-hotfix-20261130");
  mkdirSync(directory, { recursive: true });
  try {
    await page.goto(`${base}/admin/login`);
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Masuk sebagai Admin" }).click();
    await expect(page).toHaveURL(`${base}/admin`, { timeout: 45_000 });
    await page.goto(`${base}/admin/categories`);
    const create = page.getByRole("form", {
      name: "Tambah kategori",
      exact: true,
    });
    await create
      .getByLabel("Nama kategori", { exact: true })
      .fill(categoryName);
    await create
      .getByRole("button", { name: "Tambah kategori", exact: true })
      .click();
    await expect(
      page.getByRole("form", {
        name: `Edit kategori ${categoryName}`,
        exact: true,
      }),
    ).toBeVisible();
    await create
      .getByLabel("Nama kategori", { exact: true })
      .fill(categoryName.toUpperCase());
    await create
      .getByRole("button", { name: "Tambah kategori", exact: true })
      .click();
    await expect(create.getByRole("status")).toContainText("sudah digunakan");
    const edit = page.getByRole("form", {
      name: `Edit kategori ${categoryName}`,
      exact: true,
    });
    await edit
      .getByLabel("Deskripsi", { exact: true })
      .fill("Deskripsi berhasil diperbarui");
    await edit.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(edit.getByRole("status")).toContainText("berhasil disimpan");
    expect(await db.category.count({ where: { name: categoryName } })).toBe(1);
    for (const width of [320, 360, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: join(directory, `categories-${width}.png`),
        fullPage: true,
      });
    }

    const merchantContext = await browser.newContext({
      viewport: { width: 390, height: 900 },
    });
    const merchantPage = await merchantContext.newPage();
    try {
      await merchantPage.goto(`${base}/login`);
      await merchantPage
        .getByLabel("Nomor WhatsApp")
        .fill(owner.whatsappNumber);
      await merchantPage.getByLabel("Password", { exact: true }).fill(password);
      await merchantPage
        .getByRole("button", { name: "Login", exact: true })
        .click();
      await expect(merchantPage).toHaveURL(`${base}/dashboard`, {
        timeout: 45_000,
      });
      await merchantPage.goto(`${base}/dashboard/products/new`);
      await merchantPage
        .getByLabel("Nama produk", { exact: true })
        .fill(`Produk QA ${suffix}`);
      await merchantPage
        .getByLabel("Deskripsi", { exact: true })
        .fill("Produk pengujian lokal dengan foto valid berukuran smartphone.");
      await merchantPage.getByLabel("Harga", { exact: true }).fill("25000");
      await merchantPage.getByLabel("Satuan", { exact: true }).fill("bungkus");
      const category = await db.category.findFirstOrThrow({
        where: { name: categoryName },
      });
      await merchantPage
        .getByLabel("Kategori", { exact: true })
        .selectOption(category.id);
      const photos = [];
      for (const [width, height] of [
        [800, 600],
        [1100, 1000],
        [1300, 1300],
      ]) {
        const buffer = await sharp(randomBytes(width * height * 3), {
          raw: { width, height, channels: 3 },
        })
          .png()
          .toBuffer();
        expect(buffer.length).toBeGreaterThan(1024 * 1024);
        expect(buffer.length).toBeLessThanOrEqual(5 * 1024 * 1024);
        photos.push({
          name: `valid-${width}.png`,
          mimeType: "image/png",
          buffer,
        });
      }
      await merchantPage.locator("#images").setInputFiles(photos);
      await expect(merchantPage.locator("#images-status")).toContainText(
        "3 foto siap",
        { timeout: 30_000 },
      );
      const prepared = await merchantPage
        .locator("#images")
        .evaluate((input: HTMLInputElement) =>
          Array.from(input.files ?? []).map((file) => file.size),
        );
      expect(prepared.every((size) => size <= 500 * 1024)).toBe(true);
      let posted = 0;
      const postSizes: number[] = [];
      await merchantPage.route("**/dashboard/products/new", async (route) => {
        if (route.request().method() === "POST") {
          posted++;
          await new Promise((resolve) => setTimeout(resolve, 500));
          const requestBytes = route.request().postDataBuffer()!.length;
          postSizes.push(requestBytes);
          expect(requestBytes).toBeLessThan(4 * 1024 * 1024);
        }
        await route.continue();
      });
      for (const width of [320, 360, 390, 1440]) {
        await merchantPage.setViewportSize({ width, height: 900 });
        expect(
          await merchantPage.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await merchantPage.screenshot({
          path: join(directory, `product-upload-${width}.png`),
          fullPage: true,
        });
      }
      await merchantPage
        .getByRole("button", { name: "Buat Produk", exact: true })
        .click();
      await expect(
        merchantPage.getByRole("button", { name: "Menyimpan dan mengunggah…" }),
      ).toBeDisabled();
      await expect(merchantPage).toHaveURL(
        /\/dashboard\/products\?created=1$/,
        { timeout: 45_000 },
      );
      expect(posted).toBe(1);
      const product = await db.product.findFirstOrThrow({
        where: { merchantId: merchant.id },
        include: { images: true },
      });
      expect(
        await db.product.count({ where: { merchantId: merchant.id } }),
      ).toBe(1);
      expect(product.images).toHaveLength(3);
      expect(product.images.filter((image) => image.isCover)).toHaveLength(1);
      for (const image of product.images) {
        const response = await fetch(
          `${process.env.SUPABASE_URL}/storage/v1/object/public/public-media/${image.storageKey}`,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("image/webp");
      }
      await merchantPage.goto(`${base}/dashboard/products/${product.id}/edit`);
      await merchantPage
        .locator("#additional-images")
        .setInputFiles([photos[0]]);
      await expect(
        merchantPage.locator("#additional-images-status"),
      ).toContainText("1 foto siap");
      await expect
        .poll(() =>
          merchantPage
            .locator("#additional-images")
            .evaluate((input: HTMLInputElement) => input.files?.[0]?.type),
        )
        .toBe("image/webp");
      await merchantPage
        .getByRole("button", { name: "Unggah Foto", exact: true })
        .click();
      await expect(
        merchantPage.getByText("Foto berhasil ditambahkan.", { exact: true }),
      ).toBeVisible();
      expect(
        await db.productImage.count({ where: { productId: product.id } }),
      ).toBe(4);
      await merchantPage
        .locator("#additional-images")
        .setInputFiles([photos[1]]);
      await expect(
        merchantPage.locator("#additional-images-status"),
      ).toContainText("1 foto siap");
      await expect
        .poll(() =>
          merchantPage
            .locator("#additional-images")
            .evaluate((input: HTMLInputElement) => input.files?.[0]?.type),
        )
        .toBe("image/webp");
      await merchantPage
        .getByRole("button", { name: "Unggah Foto", exact: true })
        .click();
      await expect(
        merchantPage.getByText("Foto berhasil ditambahkan.", { exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => db.productImage.count({ where: { productId: product.id } }))
        .toBe(5);
      await merchantPage
        .getByRole("button", {
          name: "Jadikan foto 2 sebagai cover",
          exact: true,
        })
        .click();
      await expect
        .poll(async () =>
          (
            await db.productImage.findMany({
              where: { productId: product.id, isCover: true },
            })
          ).map((image) => image.id),
        )
        .toEqual([product.images[1].id]);
      await page.goto(`${base}/products`);
      await expect(
        page.getByRole("link", {
          name: `Lihat Produk QA ${suffix}`,
          exact: true,
        }),
      ).toBeVisible();
      const publicImage = page.getByAltText(`Foto Produk QA ${suffix}`, {
        exact: true,
      });
      await expect(publicImage).toBeVisible();
      await expect
        .poll(() =>
          publicImage.evaluate(
            (image: HTMLImageElement) =>
              image.complete && image.naturalWidth > 0,
          ),
        )
        .toBe(true);

      // Exercise the transport budget with all five original photos in one CREATE.
      const fivePhotoName = `Produk Lima Foto QA ${suffix}`;
      await merchantPage.goto(`${base}/dashboard/products/new`);
      await merchantPage
        .getByLabel("Nama produk", { exact: true })
        .fill(fivePhotoName);
      await merchantPage
        .getByLabel("Deskripsi", { exact: true })
        .fill("Lima foto smartphone dalam satu unggahan lokal.");
      await merchantPage.getByLabel("Harga", { exact: true }).fill("35000");
      await merchantPage.getByLabel("Satuan", { exact: true }).fill("buah");
      await merchantPage
        .getByLabel("Kategori", { exact: true })
        .selectOption(category.id);
      await merchantPage
        .locator("#images")
        .setInputFiles([
          photos[0],
          photos[1],
          photos[2],
          photos[0],
          photos[1],
          photos[2],
        ]);
      await expect(merchantPage.locator("#images-status")).toContainText(
        "Pilih maksimal 5 foto.",
      );
      await merchantPage
        .locator("#images")
        .setInputFiles([photos[0], photos[1], photos[2], photos[0], photos[1]]);
      await expect(merchantPage.locator("#images-status")).toContainText(
        "5 foto siap",
        { timeout: 45_000 },
      );
      const fivePrepared = await merchantPage
        .locator("#images")
        .evaluate((input: HTMLInputElement) =>
          Array.from(input.files ?? []).map((file) => ({
            size: file.size,
            type: file.type,
          })),
        );
      expect(fivePrepared).toHaveLength(5);
      expect(fivePrepared.every((file) => file.type === "image/webp")).toBe(
        true,
      );
      expect(fivePrepared.every((file) => file.size <= 500 * 1024)).toBe(true);
      expect(
        fivePrepared.reduce((total, file) => total + file.size, 0),
      ).toBeLessThan(3 * 1024 * 1024);
      for (const width of [320, 360, 390, 1440]) {
        await merchantPage.setViewportSize({ width, height: 900 });
        expect(
          await merchantPage.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await merchantPage.screenshot({
          path: join(directory, `five-photo-upload-${width}.png`),
          fullPage: true,
        });
      }
      await merchantPage
        .getByRole("button", { name: "Buat Produk", exact: true })
        .click();
      await expect(merchantPage).toHaveURL(
        /\/dashboard\/products\?created=1$/,
        { timeout: 60_000 },
      );
      expect(posted).toBe(2);
      expect(postSizes).toHaveLength(2);
      const fivePhotoProduct = await db.product.findFirstOrThrow({
        where: { merchantId: merchant.id, name: fivePhotoName },
        include: { images: true },
      });
      expect(
        await db.product.count({ where: { merchantId: merchant.id } }),
      ).toBe(2);
      expect(fivePhotoProduct.images).toHaveLength(5);
      expect(
        fivePhotoProduct.images.filter((image) => image.isCover),
      ).toHaveLength(1);
      for (const image of fivePhotoProduct.images) {
        const response = await fetch(
          `${process.env.SUPABASE_URL}/storage/v1/object/public/public-media/${image.storageKey}`,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("image/webp");
      }
      await page.goto(`${base}/products`);
      await expect(
        page.getByRole("link", { name: `Lihat ${fivePhotoName}`, exact: true }),
      ).toBeVisible();
      const fivePhotoPublicImage = page.getByAltText(`Foto ${fivePhotoName}`, {
        exact: true,
      });
      await expect(fivePhotoPublicImage).toBeVisible();
      await expect
        .poll(() =>
          fivePhotoPublicImage.evaluate(
            (image: HTMLImageElement) =>
              image.complete && image.naturalWidth > 0,
          ),
        )
        .toBe(true);
      for (const width of [320, 360, 390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await expect(fivePhotoPublicImage).toBeVisible();
        await page.screenshot({
          path: join(directory, `five-photo-catalog-${width}.png`),
          fullPage: true,
        });
      }
      await merchantPage.goto(`${base}/admin/categories`);
      await expect(merchantPage).toHaveURL(`${base}/dashboard`);
      const referenced = page.getByRole("form", {
        name: `Edit kategori ${categoryName}`,
        exact: true,
      });
      await page.goto(`${base}/admin/categories`);
      await referenced
        .locator("..")
        .getByRole("button", { name: "Nonaktifkan", exact: true })
        .click();
      await expect
        .poll(
          async () =>
            (
              await db.category.findUniqueOrThrow({
                where: { id: category.id },
              })
            ).isActive,
        )
        .toBe(false);
      expect(
        await db.product.count({ where: { categoryId: category.id } }),
      ).toBe(2);
      console.log(
        JSON.stringify({
          event: "hotfix-local-browser-pass",
          viewports: [320, 360, 390, 1440],
          originalBytes: photos.map((photo) => photo.buffer.length),
          preparedBytes: prepared,
          fivePhotoPreparedBytes: fivePrepared.map((file) => file.size),
          fivePhotoRequestBytes: postSizes[1],
          actualStorage: true,
          database: "isolated-local-only",
        }),
      );
    } finally {
      await merchantContext.close();
    }
  } finally {
    const objects = await db.productImage.findMany({
      where: { product: { merchantId: merchant.id } },
      select: { storageKey: true },
    });
    if (objects.length) {
      await fetch(
        `${process.env.SUPABASE_URL}/storage/v1/object/public-media`,
        {
          method: "DELETE",
          headers: {
            apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
            Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prefixes: objects.map((object) => object.storageKey),
          }),
        },
      );
    }
    await db.product.deleteMany({ where: { merchantId: merchant.id } });
    await db.merchant.delete({ where: { id: merchant.id } });
    await db.category.deleteMany({ where: { name: categoryName } });
    await db.user.deleteMany({ where: { id: { in: [owner.id, admin.id] } } });
    await db.$disconnect();
    await context.close();
  }
});
