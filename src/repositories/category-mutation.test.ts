import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({
  product: { count: vi.fn() },
  category: { update: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
import { removeCategory } from "./admin-content-repository";
describe("referenced category removal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((run) => run(db));
  });
  it("disables a category still used by a product", async () => {
    db.product.count.mockResolvedValue(1);
    await removeCategory("id");
    expect(db.category.update).toHaveBeenCalledWith({
      where: { id: "id" },
      data: { isActive: false },
    });
    expect(db.category.delete).not.toHaveBeenCalled();
  });
  it("deletes an unreferenced category", async () => {
    db.product.count.mockResolvedValue(0);
    await removeCategory("id");
    expect(db.category.delete).toHaveBeenCalledWith({ where: { id: "id" } });
  });
  it("disables instead if a concurrent product insert wins the foreign key race", async () => {
    db.product.count.mockResolvedValue(0);
    db.category.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("FK", {
        code: "P2003",
        clientVersion: "6.12.0",
      }),
    );
    await removeCategory("id");
    expect(db.category.update).toHaveBeenCalled();
  });
});
