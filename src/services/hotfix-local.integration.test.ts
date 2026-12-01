// @vitest-environment node
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSupabaseStorage } from "@/lib/storage/supabase";
import { createProduct } from "./merchant-product-service";
import type { StorageObjectReference } from "@/lib/storage/types";
vi.mock("@/lib/auth/authorization", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/authorization")>()),
  requireSuperAdmin: vi.fn().mockResolvedValue({ id: "local-test-actor" }),
}));
import { saveCategory, CategoryConflictError } from "./admin-content-service";

const enabled = process.env.HOTFIX_LOCAL_VERIFICATION === "1";
if (enabled) {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "55432" ||
    url.pathname !== "/sungairujing_hotfix_verify" ||
    new URL(process.env.SUPABASE_URL!).origin !== "http://127.0.0.1:54321"
  )
    throw new Error("Integration is restricted to isolated local providers.");
}
const db = enabled ? new PrismaClient() : null;
let merchantId: string;
let categoryId: string;
let files: File[];
beforeAll(async () => {
  if (!db) return;
  const suffix = randomBytes(5).toString("hex");
  const merchant = await db.merchant.create({
    data: {
      name: "QA compensation",
      slug: `qa-compensation-${suffix}`,
      address: "QA local",
      publicWhatsappNumber: "628123450000",
      operationalStatus: "BUKA",
      verificationStatus: "BELUM_DIVERIFIKASI",
    },
  });
  merchantId = merchant.id;
  categoryId = (
    await db.category.create({
      data: {
        name: `QA compensation ${suffix}`,
        slug: `qa-compensation-${suffix}`,
      },
    })
  ).id;
  const data = await sharp(randomBytes(900 * 700 * 3), {
    raw: { width: 900, height: 700, channels: 3 },
  })
    .png()
    .toBuffer();
  files = Array.from(
    { length: 5 },
    (_, index) =>
      new File([data], `valid-${index + 1}.png`, { type: "image/png" }),
  );
});
afterAll(async () => {
  if (!db) return;
  if (merchantId) {
    await db.product.deleteMany({ where: { merchantId } });
    await db.merchant.delete({ where: { id: merchantId } });
  }
  if (categoryId) await db.category.delete({ where: { id: categoryId } });
  await db.$disconnect();
});
describe.skipIf(!enabled)("real local Storage compensation", () => {
  it("preserves database uniqueness during concurrent normalized category creation", async () => {
    const suffix = randomBytes(5).toString("hex");
    const name = `QA Concurrent ${suffix}`;
    const results = await Promise.allSettled([
      saveCategory(undefined, { name }),
      saveCategory(undefined, { name: `  QA   CONCURRENT ${suffix}  ` }),
    ]);
    try {
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      const rejected = results.find((result) => result.status === "rejected");
      expect(
        rejected?.status === "rejected" &&
          rejected.reason instanceof CategoryConflictError,
      ).toBe(true);
    } finally {
      await db!.category.deleteMany({
        where: { slug: `qa-concurrent-${suffix}` },
      });
    }
  });
  it.each(["storage-failure", "database-failure"])(
    "removes uploaded objects and provisional product after %s",
    async (failure) => {
      const storage = createSupabaseStorage();
      const uploaded: StorageObjectReference[] = [];
      const upload = storage.upload.bind(storage);
      storage.upload = async (input) => {
        if (failure === "storage-failure" && uploaded.length === 4)
          throw new Error("Controlled failure");
        const reference = await upload(input);
        uploaded.push(reference);
        return reference;
      };
      await expect(
        createProduct(
          {
            name: "Product compensation QA",
            description: "Local rollback test",
            price: "25000",
            categoryId,
            unit: "buah",
            availabilityStatus: "TERSEDIA",
          },
          {
            authorizeMutation: vi.fn().mockResolvedValue({ merchantId }),
            createStorage: () => storage,
            ...(failure === "database-failure"
              ? {
                  addImages: vi
                    .fn()
                    .mockRejectedValue(
                      new Error("Controlled persistence failure"),
                    ),
                }
              : {}),
          },
          files,
        ),
      ).rejects.toThrow();
      expect(uploaded.length).toBe(failure === "storage-failure" ? 4 : 5);
      expect(await db!.product.count({ where: { merchantId } })).toBe(0);
      for (const reference of uploaded) {
        const response = await fetch(
          `${process.env.SUPABASE_URL}/storage/v1/object/public/public-media/${reference.path}`,
        );
        expect(response.ok).toBe(false);
      }
    },
  );
});
