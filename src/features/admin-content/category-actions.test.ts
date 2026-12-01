import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  conflict: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/lib/auth/authorization", () => ({
  requireSuperAdmin: mocks.authorize,
}));
vi.mock("@/repositories/admin-content-repository", () => ({
  findCategoryConflict: mocks.conflict,
  saveCategory: mocks.save,
  removeCategory: mocks.remove,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
import {
  createCategoryAction,
  saveCategoryAction,
  deleteCategoryAction,
} from "./actions";
import { initialCategoryState as initial } from "./category-state";
const id = "10000000-0000-4000-8000-000000000001";
const form = (name = "  MAKANAN   Lokal ") => {
  const fd = new FormData();
  fd.set("name", name);
  fd.set("sortOrder", "0");
  return fd;
};

describe("category mutation reliability", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue({ id });
    mocks.conflict.mockResolvedValue(null);
    mocks.save.mockResolvedValue({ id });
  });
  it("creates a normalized category and revalidates only relevant pages", async () => {
    expect(await createCategoryAction(initial, form())).toMatchObject({
      success: true,
      persisted: true,
    });
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: undefined,
        name: "MAKANAN Lokal",
        slug: "makanan-lokal",
      }),
    );
    expect(mocks.refresh).toHaveBeenCalledWith("/admin/categories");
    expect(mocks.refresh).not.toHaveBeenCalledWith("/", "layout");
  });
  it("uses the bound edit ID even if the hidden ID is missing or forged", async () => {
    const fd = form();
    fd.set("id", "forged");
    expect(await saveCategoryAction(id, initial, fd)).toMatchObject({
      success: true,
    });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ id }));
  });
  it("rejects invalid edit IDs instead of falling through to CREATE", async () => {
    expect(await saveCategoryAction("", initial, form())).toMatchObject({
      success: false,
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("returns safe feedback for normalized names and slug collisions", async () => {
    mocks.conflict.mockResolvedValue({ id });
    expect(await createCategoryAction(initial, form())).toMatchObject({
      success: false,
      message: expect.stringContaining("sudah digunakan"),
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("handles a real Prisma P2002 race without leaking its message", async () => {
    mocks.save.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("secret database context", {
        code: "P2002",
        clientVersion: "6.12.0",
      }),
    );
    const result = await createCategoryAction(initial, form());
    expect(result.success).toBe(false);
    expect(result.message).not.toContain("secret");
  });
  it("allows only one concurrent insert when the unique constraint rejects the other", async () => {
    mocks.save.mockResolvedValueOnce({ id }).mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "6.12.0",
      }),
    );
    const results = await Promise.all([
      createCategoryAction(initial, form()),
      createCategoryAction(initial, form()),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
  });
  it("preserves successful persistence when refresh fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.refresh.mockImplementation(() => {
      throw new Error("private context");
    });
    expect(await createCategoryAction(initial, form())).toMatchObject({
      success: true,
      persisted: true,
      message: expect.stringContaining("jangan kirim ulang"),
    });
  });
  it("never mutates for a non-admin", async () => {
    mocks.authorize.mockRejectedValue(new Error("denied"));
    expect(await createCategoryAction(initial, form())).toMatchObject({
      success: false,
    });
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("validates delete IDs and delegates the referenced-category rule", async () => {
    expect(
      await deleteCategoryAction("invalid", initial, form()),
    ).toMatchObject({ success: false });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(await deleteCategoryAction(id, initial, form())).toMatchObject({
      success: true,
    });
    expect(mocks.remove).toHaveBeenCalledWith(id);
  });
});
