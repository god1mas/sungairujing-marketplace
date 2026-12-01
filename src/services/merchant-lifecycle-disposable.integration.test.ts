// @vitest-environment node
import { randomBytes } from "node:crypto";
import { GlobalUserRole, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const enabled = process.env.MERCHANT_LIFECYCLE_QA === "1";
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "55434" ||
    url.pathname !== "/srm_lifecycle_qa" ||
    process.env.DIRECT_URL !== process.env.DATABASE_URL ||
    new URL(process.env.SUPABASE_URL ?? "http://invalid").origin !==
      "http://127.0.0.1:54321"
  ) {
    throw new Error(
      "Lifecycle integration requires the isolated QA providers.",
    );
  }
}

vi.mock("@/lib/auth/authorization", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/authorization")>()),
  requireSuperAdmin: vi.fn(async () => ({ id: actorId })),
}));

import { authenticateCredentials } from "./auth-service";
import { registerMerchant } from "./merchant-registration-service";
import { deleteMerchant } from "./admin-content-service";
import {
  requireActiveMerchantForMutation,
  UnauthenticatedError,
} from "@/lib/auth/authorization";
import { permanentlyDeleteMerchant } from "@/repositories/admin-content-repository";
import { createSupabaseStorage } from "@/lib/storage/supabase";
import {
  createAuthorizedEvidenceSignedUrl,
  PrivateEvidenceNotFoundError,
} from "./private-evidence-service";

const db = enabled ? new PrismaClient() : null;
const suffix = randomBytes(5).toString("hex");
const phoneSuffix = String(randomBytes(4).readUInt32BE())
  .padStart(10, "0")
  .slice(0, 8);
let actorId = "";
const createdMerchantIds: string[] = [];
const createdUserIds: string[] = [];
const createdReportIds: string[] = [];

const register = async (number: string, password: string) => {
  const result = await registerMerchant({
    ownerName: "QA Owner",
    merchantName: `Lifecycle QA ${randomBytes(4).toString("hex")}`,
    whatsappNumber: number,
    password,
    merchantAddress: "Disposable QA",
    termsAccepted: true,
  });
  expect(result.success).toBe(true);
  if (!result.success) throw new Error("Registration failed in QA database");
  createdMerchantIds.push(result.registration.merchantId);
  createdUserIds.push(result.registration.userId);
  return result.registration;
};

const remove = async (merchantId: string) => {
  const merchant = await db!.merchant.findUniqueOrThrow({
    where: { id: merchantId },
    select: { name: true },
  });
  return deleteMerchant(merchantId, `HAPUS ${merchant.name}`);
};

const attachPrivateEvidence = async (merchantId: string) => {
  const storage = createSupabaseStorage();
  const reference = {
    bucket: "privateEvidence" as const,
    path: `merchants/${merchantId}/verification/qa-${suffix}-${randomBytes(4).toString("hex")}.webp`,
  };
  await storage.upload({
    ...reference,
    data: new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]).buffer,
    contentType: "image/webp",
  });
  try {
    const submission = await db!.verificationSubmission.create({
      data: {
        merchantId,
        status: "PENDING",
        evidences: {
          create: {
            storageKey: reference.path,
            originalFilename: "synthetic-qa.webp",
            mimeType: "image/webp",
            sizeBytes: BigInt(12),
          },
        },
      },
      include: { evidences: { select: { id: true } } },
    });
    return {
      storage,
      reference,
      submission,
      evidenceId: submission.evidences[0].id,
    };
  } catch (error) {
    await storage.remove(reference);
    throw error;
  }
};

beforeAll(async () => {
  if (!db) return;
  const actor = await db.user.create({
    data: {
      name: "Lifecycle QA Admin",
      whatsappNumber: `62866${phoneSuffix}`,
      passwordHash: "qa-only-not-a-login",
      globalRole: GlobalUserRole.SUPER_ADMIN,
      adminUsername: `qa_${suffix}`,
    },
  });
  actorId = actor.id;
});

afterAll(async () => {
  if (!db) return;
  for (const id of createdMerchantIds) {
    await db.merchant.deleteMany({ where: { id } });
  }
  await db.report.deleteMany({ where: { id: { in: createdReportIds } } });
  await db.moderationAction.deleteMany({
    where: { actorUserId: { in: [...createdUserIds, actorId] } },
  });
  for (const id of createdUserIds) {
    await db.user.deleteMany({ where: { id } });
  }
  await db.user.deleteMany({ where: { id: actorId } });
  await db.$disconnect();
});

describe.skipIf(!enabled)(
  "merchant lifecycle on disposable PostgreSQL and Storage",
  () => {
    it("releases an eligible orphan number, revokes its identity and reset token, and creates a fresh identity", async () => {
      const number = `0877${phoneSuffix}`;
      const oldPassword = "old-password-qa-123";
      const newPassword = "new-password-qa-456";
      const first = await register(number, oldPassword);
      await db!.passwordResetToken.create({
        data: {
          userId: first.userId,
          tokenHash: `qa-reset-${suffix}`,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const oldSessionIdentity = await db!.user.findUniqueOrThrow({
        where: { id: first.userId },
        select: { updatedAt: true },
      });
      const deleted = await remove(first.merchantId);
      expect(deleted).toMatchObject({
        releasedAccounts: 1,
        retainedAccounts: 0,
        storageCleanupFailed: false,
      });
      expect(
        await db!.user.findUnique({ where: { id: first.userId } }),
      ).toBeNull();
      expect(
        await db!.passwordResetToken.count({ where: { userId: first.userId } }),
      ).toBe(0);
      expect(oldSessionIdentity.updatedAt).toBeInstanceOf(Date);

      const second = await register(number, newPassword);
      expect(second.userId).not.toBe(first.userId);
      expect(second.merchantId).not.toBe(first.merchantId);
      await expect(
        requireActiveMerchantForMutation(second.merchantId, {
          getSession: async () => ({
            user: {
              id: first.userId,
              globalRole: GlobalUserRole.USER,
              userVersion: oldSessionIdentity.updatedAt.toISOString(),
            },
            issuedAt: Date.now(),
            expires: new Date(Date.now() + 60_000).toISOString(),
          }),
        }),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
      expect(
        await authenticateCredentials({
          whatsappNumber: number,
          password: oldPassword,
        }),
      ).toBeNull();
      expect(
        await authenticateCredentials({
          whatsappNumber: number,
          password: newPassword,
        }),
      ).toMatchObject({ id: second.userId });
      expect(
        await db!.moderationAction.count({
          where: {
            actorUserId: actorId,
            targetNameSnapshot: { startsWith: "Lifecycle QA" },
          },
        }),
      ).toBeGreaterThan(0);
    });

    it("keeps a security-disabled account and its number reserved", async () => {
      const number = `0878${phoneSuffix}`;
      const record = await register(number, "security-qa-123");
      await db!.user.update({
        where: { id: record.userId },
        data: { isActive: false },
      });
      expect(await remove(record.merchantId)).toMatchObject({
        retainedAccounts: 1,
      });
      expect(
        await db!.user.findUnique({ where: { id: record.userId } }),
      ).toMatchObject({ isActive: false });
      const duplicate = await registerMerchant({
        ownerName: "QA",
        merchantName: "Duplicate QA",
        whatsappNumber: number,
        password: "another-password-123",
        merchantAddress: "QA",
        termsAccepted: true,
      });
      expect(duplicate).toMatchObject({
        success: false,
        message: "Nomor WhatsApp sudah digunakan.",
      });
    });

    it("keeps an audit-linked account, disables it, and preserves its number", async () => {
      const number = `0879${phoneSuffix}`;
      const record = await register(number, "audit-qa-123");
      await db!.moderationAction.create({
        data: {
          actionType: "MERCHANT_DELETED",
          actorUserId: record.userId,
          targetNameSnapshot: "Prior QA context",
          reason: "QA historical relationship",
        },
      });

      expect(await remove(record.merchantId)).toMatchObject({
        retainedAccounts: 1,
      });
      expect(
        await db!.user.findUnique({ where: { id: record.userId } }),
      ).toMatchObject({ isActive: false });
      expect(
        await db!.moderationAction.count({
          where: { actorUserId: record.userId },
        }),
      ).toBe(1);
    });

    it("preserves the report and moderation snapshots after merchant deletion", async () => {
      const record = await register(`0887${phoneSuffix}`, "snapshot-qa-123");
      const merchant = await db!.merchant.findUniqueOrThrow({
        where: { id: record.merchantId },
      });
      const report = await db!.report.create({
        data: {
          targetType: "MERCHANT",
          reportedMerchantId: record.merchantId,
          targetNameSnapshot: merchant.name,
          reason: "OTHER",
          details: "Synthetic QA report",
        },
      });
      createdReportIds.push(report.id);
      await remove(record.merchantId);
      expect(
        await db!.report.findUnique({ where: { id: report.id } }),
      ).toMatchObject({
        reportedMerchantId: null,
        targetNameSnapshot: merchant.name,
      });
      expect(
        await db!.moderationAction.count({
          where: {
            actorUserId: actorId,
            targetNameSnapshot: merchant.name,
            actionType: "MERCHANT_DELETED",
          },
        }),
      ).toBe(1);
    });

    it("keeps a shared member and an unrelated suspended merchant intact", async () => {
      const owner = await register(`0882${phoneSuffix}`, "shared-qa-123");
      const neighbor = await register(`0883${phoneSuffix}`, "neighbor-qa-123");
      await db!.merchantMembership.create({
        data: {
          userId: owner.userId,
          merchantId: neighbor.merchantId,
          role: "ADMIN",
        },
      });
      await db!.merchantMembership.create({
        data: {
          userId: actorId,
          merchantId: owner.merchantId,
          role: "ADMIN",
        },
      });
      await db!.merchant.update({
        where: { id: neighbor.merchantId },
        data: { status: "SUSPENDED" },
      });
      const deleted = await remove(owner.merchantId);
      expect(deleted).toMatchObject({
        releasedAccounts: 0,
        retainedAccounts: 1,
        storageCleanupFailed: false,
      });
      expect(
        await db!.user.findUnique({ where: { id: owner.userId } }),
      ).toMatchObject({ isActive: true });
      expect(
        await db!.merchant.findUnique({ where: { id: neighbor.merchantId } }),
      ).toMatchObject({ status: "SUSPENDED" });
      expect(
        await db!.merchantMembership.count({
          where: { merchantId: neighbor.merchantId, userId: owner.userId },
        }),
      ).toBe(1);
      expect(
        await db!.user.findUnique({ where: { id: actorId } }),
      ).toMatchObject({ globalRole: "SUPER_ADMIN", isActive: true });
    });

    it("allows exactly one concurrent registration for a normalized number", async () => {
      const number = `0884${phoneSuffix}`;
      const raw = {
        ownerName: "QA Owner",
        merchantName: `Concurrent QA ${suffix}`,
        password: "concurrent-qa-123",
        merchantAddress: "Disposable QA",
        termsAccepted: true,
      };
      const [first, second] = await Promise.all([
        registerMerchant({ ...raw, whatsappNumber: number }),
        registerMerchant({ ...raw, whatsappNumber: `62884${phoneSuffix}` }),
      ]);
      const successes = [first, second].filter((result) => result.success);
      expect(successes).toHaveLength(1);
      expect([first, second].filter((result) => !result.success)).toHaveLength(
        1,
      );
      const winner = successes[0];
      if (winner.success) {
        createdUserIds.push(winner.registration.userId);
        createdMerchantIds.push(winner.registration.merchantId);
      }
    });

    it("serializes concurrent deletion and reuse without reviving the old identity", async () => {
      const number = `0888${phoneSuffix}`;
      const first = await register(number, "race-old-qa-123");
      const registrationInput = {
        ownerName: "QA Owner",
        merchantName: `Race QA ${suffix}`,
        whatsappNumber: number,
        password: "race-new-qa-456",
        merchantAddress: "Disposable QA",
        termsAccepted: true,
      };
      const [deletion, registration] = await Promise.all([
        remove(first.merchantId),
        registerMerchant(registrationInput),
      ]);
      expect(deletion).toMatchObject({ releasedAccounts: 1 });
      const second = registration.success
        ? registration
        : await registerMerchant(registrationInput);
      expect(second.success).toBe(true);
      if (!second.success) throw new Error("Post-deletion registration failed");
      createdUserIds.push(second.registration.userId);
      createdMerchantIds.push(second.registration.merchantId);
      expect(second.registration.userId).not.toBe(first.userId);
      expect(second.registration.merchantId).not.toBe(first.merchantId);
      expect(
        await db!.user.findUnique({ where: { id: first.userId } }),
      ).toBeNull();
      expect(
        await db!.user.count({
          where: { whatsappNumber: `62888${phoneSuffix}` },
        }),
      ).toBe(1);
    });

    it("rolls back merchant deletion when the actor cannot be recorded", async () => {
      const record = await register(`0880${phoneSuffix}`, "rollback-qa-123");
      await expect(
        permanentlyDeleteMerchant({
          id: record.merchantId,
          actorUserId: "00000000-0000-0000-0000-000000000000",
        }),
      ).rejects.toThrow();
      expect(
        await db!.merchant.findUnique({ where: { id: record.merchantId } }),
      ).not.toBeNull();
      expect(
        await db!.user.findUnique({ where: { id: record.userId } }),
      ).not.toBeNull();
    });

    it("cleans a real Storage object after commit", async () => {
      const record = await register(`0881${phoneSuffix}`, "storage-qa-123");
      const storage = createSupabaseStorage();
      const path = `merchants/${record.merchantId}/qa-${suffix}.webp`;
      await storage.upload({
        bucket: "publicMedia",
        path,
        data: new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])
          .buffer,
        contentType: "image/webp",
      });
      await db!.merchant.update({
        where: { id: record.merchantId },
        data: { logoStorageKey: path },
      });
      expect(await remove(record.merchantId)).toMatchObject({
        storageCleanupFailed: false,
        releasedAccounts: 1,
      });
      const response = await fetch(
        storage.getPublicUrl({ bucket: "publicMedia", path }),
      );
      expect(response.ok).toBe(false);
    });

    it("removes only the deleted merchant's private evidence and preserves authorized neighbor access", async () => {
      const owner = await register(`0889${phoneSuffix}`, "private-qa-123");
      const neighbor = await register(
        `0886${phoneSuffix}`,
        "neighbor-private-qa-123",
      );
      const target = await attachPrivateEvidence(owner.merchantId);
      const other = await attachPrivateEvidence(neighbor.merchantId);
      const ownerUser = await db!.user.findUniqueOrThrow({
        where: { id: owner.userId },
        select: { updatedAt: true },
      });
      const ownerAuthorization = {
        getSession: async () => ({
          user: {
            id: owner.userId,
            globalRole: GlobalUserRole.USER,
            userVersion: ownerUser.updatedAt.toISOString(),
          },
          issuedAt: Date.now(),
          expires: new Date(Date.now() + 60_000).toISOString(),
        }),
      };
      try {
        const publicAttempt = await fetch(
          `http://127.0.0.1:54321/storage/v1/object/public/private-evidence/${target.reference.path}`,
        );
        expect(publicAttempt.ok).toBe(false);
        await expect(
          createAuthorizedEvidenceSignedUrl(target.evidenceId, {
            authorization: { getSession: async () => null },
          }),
        ).rejects.toBeInstanceOf(UnauthenticatedError);
        await expect(
          createAuthorizedEvidenceSignedUrl(other.evidenceId, {
            authorization: ownerAuthorization,
          }),
        ).rejects.toBeInstanceOf(PrivateEvidenceNotFoundError);
        const targetSignedUrl = await createAuthorizedEvidenceSignedUrl(
          target.evidenceId,
          { authorization: ownerAuthorization },
        );
        expect((await fetch(targetSignedUrl)).ok).toBe(true);
        const neighborSignedUrl = await other.storage.createSignedUrl(
          other.reference,
          60,
        );

        expect(await remove(owner.merchantId)).toMatchObject({
          storageCleanupFailed: false,
          releasedAccounts: 1,
        });
        expect(
          await db!.verificationEvidence.findUnique({
            where: { id: target.evidenceId },
          }),
        ).toBeNull();
        expect((await fetch(targetSignedUrl)).ok).toBe(false);
        expect(
          await db!.verificationEvidence.findUnique({
            where: { id: other.evidenceId },
          }),
        ).not.toBeNull();
        expect((await fetch(neighborSignedUrl)).ok).toBe(true);
      } finally {
        await Promise.allSettled([
          target.storage.remove(target.reference),
          other.storage.remove(other.reference),
        ]);
      }
    });

    it("reports failed private evidence cleanup without rolling back the merchant and allows explicit object cleanup", async () => {
      const record = await register(
        `0885${phoneSuffix}`,
        "failed-storage-qa-123",
      );
      const { storage, reference, evidenceId } = await attachPrivateEvidence(
        record.merchantId,
      );
      const signedUrl = await storage.createSignedUrl(reference, 60);
      try {
        const result = await deleteMerchant(
          record.merchantId,
          `HAPUS ${(await db!.merchant.findUniqueOrThrow({ where: { id: record.merchantId } })).name}`,
          {
            createStorage: () => ({
              ...storage,
              remove: async () => {
                throw new Error("Controlled local Storage failure");
              },
            }),
          },
        );
        expect(result).toMatchObject({
          storageCleanupFailed: true,
          releasedAccounts: 1,
        });
        expect(
          await db!.merchant.findUnique({ where: { id: record.merchantId } }),
        ).toBeNull();
        expect(
          await db!.verificationEvidence.findUnique({
            where: { id: evidenceId },
          }),
        ).toBeNull();
        expect((await fetch(signedUrl)).ok).toBe(true);
        expect(
          await db!.moderationAction.count({
            where: {
              actorUserId: actorId,
              actionType: "MERCHANT_DELETED",
              targetNameSnapshot: { startsWith: "Lifecycle QA" },
            },
          }),
        ).toBeGreaterThan(0);
      } finally {
        await storage.remove(reference);
      }
      expect((await fetch(signedUrl)).ok).toBe(false);
    });
  },
);
