import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  merchant: {
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  moderationAction: { create: vi.fn() },
  merchantMembership: { count: vi.fn() },
  user: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
  product: { count: vi.fn() },
  category: { count: vi.fn(), update: vi.fn(), delete: vi.fn() },
  featuredMerchant: { count: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  banner: { findMany: vi.fn(), upsert: vi.fn() },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
import {
  addFeatured,
  findPublicContent,
  permanentlyDeleteMerchant,
  removeCategory,
  saveBanner,
} from "./admin-content-repository";
describe("admin content repository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((value) =>
      Array.isArray(value) ? Promise.all(value) : value(db),
    );
  });
  it("soft-disables referenced category and deletes unreferenced category", async () => {
    db.product.count.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    await removeCategory("category");
    expect(db.category.update).toHaveBeenCalledWith({
      where: { id: "category" },
      data: { isActive: false },
    });
    await removeCategory("category");
    expect(db.category.delete).toHaveBeenCalledWith({
      where: { id: "category" },
    });
  });
  it("locks and enforces maximum five featured merchants", async () => {
    db.featuredMerchant.count.mockResolvedValue(5);
    await expect(
      addFeatured({ merchantId: "m", sortOrder: 5, actorUserId: "a" }),
    ).resolves.toBeNull();
    expect(db.$executeRaw).toHaveBeenCalled();
    expect(db.featuredMerchant.create).not.toHaveBeenCalled();
  });
  it("filters public banners by active schedule and featured merchants by active status", async () => {
    db.banner.findMany.mockResolvedValue([]);
    db.featuredMerchant.findMany.mockResolvedValue([]);
    await findPublicContent(new Date("2026-09-25T00:00:00Z"));
    expect(db.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true }),
        take: 5,
      }),
    );
    expect(db.featuredMerchant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { merchant: { status: "ACTIVE" } },
        take: 5,
      }),
    );
  });

  it("maps the banner actor to createdByUserId without persisting a service-only field", async () => {
    const banner = {
      id: "banner-id",
      title: "Banner lokal",
      description: "Deskripsi",
      imageStorageKey: "banners/banner-id/image.webp",
      isActive: true,
      actorUserId: "admin-id",
    };

    await saveBanner(banner);

    expect(db.banner.upsert).toHaveBeenCalledWith({
      where: { id: banner.id },
      create: {
        id: banner.id,
        title: banner.title,
        description: banner.description,
        imageStorageKey: banner.imageStorageKey,
        isActive: true,
        createdByUserId: banner.actorUserId,
      },
      update: {
        id: banner.id,
        title: banner.title,
        description: banner.description,
        imageStorageKey: banner.imageStorageKey,
        isActive: true,
      },
    });
  });

  it("records an audit snapshot and leaves report snapshots outside deletion", async () => {
    db.merchant.findUnique.mockResolvedValue({
      name: "Merchant Lama",
      logoStorageKey: "merchants/m/logo.webp",
      memberships: [],
      products: [{ images: [{ storageKey: "merchants/m/products/p/a.webp" }] }],
      verificationSubmissions: [
        {
          evidences: [
            {
              storageKey:
                "verification/merchant/submission/business-evidence.pdf",
            },
          ],
        },
      ],
    });
    db.merchant.delete.mockResolvedValue({ id: "merchant" });
    const result = await permanentlyDeleteMerchant({
      id: "merchant",
      actorUserId: "admin",
    });
    expect(db.moderationAction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        targetNameSnapshot: "Merchant Lama",
        actionType: "MERCHANT_DELETED",
      }),
    });
    expect(db.merchant.delete).toHaveBeenCalledWith({
      where: { id: "merchant" },
    });
    expect(db).not.toHaveProperty("report.deleteMany");
    expect(result).toEqual({
      releasedAccounts: 0,
      retainedAccounts: 0,
      storageReferences: [
        { bucket: "publicMedia", path: "merchants/m/logo.webp" },
        {
          bucket: "publicMedia",
          path: "merchants/m/products/p/a.webp",
        },
        {
          bucket: "privateEvidence",
          path: "verification/merchant/submission/business-evidence.pdf",
        },
      ],
    });
  });

  it("releases only an active ordinary orphan account after merchant deletion", async () => {
    db.merchant.findUnique.mockResolvedValue({
      name: "Warung Lama",
      logoStorageKey: null,
      memberships: [{ userId: "former-owner" }],
      products: [],
      verificationSubmissions: [],
    });
    db.merchantMembership.count.mockResolvedValue(0);
    db.user.findUnique.mockResolvedValue({
      globalRole: "USER",
      isActive: true,
      adminUsername: null,
      _count: {
        moderationActions: 0,
        createdBanners: 0,
        createdFeaturedMerchants: 0,
        suspendedMerchants: 0,
        suspendedProducts: 0,
        reviewedVerificationSubmissions: 0,
        reviewedReports: 0,
      },
    });
    const result = await permanentlyDeleteMerchant({
      id: "merchant",
      actorUserId: "admin",
    });
    expect(db.user.delete).toHaveBeenCalledWith({
      where: { id: "former-owner" },
    });
    expect(result).toEqual({
      storageReferences: [],
      releasedAccounts: 1,
      retainedAccounts: 0,
    });
  });

  it.each([
    [
      "inactive",
      { globalRole: "USER", isActive: false, adminUsername: null, _count: {} },
    ],
    [
      "admin",
      {
        globalRole: "SUPER_ADMIN",
        isActive: true,
        adminUsername: "admin",
        _count: {},
      },
    ],
    [
      "audit actor",
      {
        globalRole: "USER",
        isActive: true,
        adminUsername: null,
        _count: { moderationActions: 1 },
      },
    ],
  ])("retains a %s account and its number", async (_label, user) => {
    db.merchant.findUnique.mockResolvedValue({
      name: "Warung",
      logoStorageKey: null,
      memberships: [{ userId: "owner" }],
      products: [],
      verificationSubmissions: [],
    });
    db.merchantMembership.count.mockResolvedValue(0);
    db.user.findUnique.mockResolvedValue(user);
    const result = await permanentlyDeleteMerchant({
      id: "merchant",
      actorUserId: "admin",
    });
    expect(db.user.delete).not.toHaveBeenCalled();
    expect(result?.retainedAccounts).toBe(1);
    if (user.globalRole === "SUPER_ADMIN" || !user.isActive)
      expect(db.user.update).not.toHaveBeenCalled();
  });

  it("does not change a user who still belongs to another merchant", async () => {
    db.merchant.findUnique.mockResolvedValue({
      name: "Warung",
      logoStorageKey: null,
      memberships: [{ userId: "owner" }],
      products: [],
      verificationSubmissions: [],
    });
    db.merchantMembership.count.mockResolvedValue(1);
    const result = await permanentlyDeleteMerchant({
      id: "merchant",
      actorUserId: "admin",
    });
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(db.user.delete).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled();
    expect(result?.releasedAccounts).toBe(0);
  });
});
