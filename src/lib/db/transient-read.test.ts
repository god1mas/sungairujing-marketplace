import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { withTransientReadRecovery } from "./transient-read";
const failure = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("credentials must never be logged", {
    code,
    clientVersion: "6.12.0",
  });
describe("bounded catalog read recovery", () => {
  it("also recovers once from a P1001 initialization error", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const read = vi
      .fn()
      .mockRejectedValueOnce(
        new Prisma.PrismaClientInitializationError(
          "private context",
          "6.12.0",
          "P1001",
        ),
      )
      .mockResolvedValueOnce([]);
    expect(
      await withTransientReadRecovery(
        "product-catalog-query",
        read,
        async () => {},
      ),
    ).toEqual([]);
    expect(read).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
  it.each(["P2024", "P1001"])(
    "recovers once from %s with sanitized diagnostics",
    async (code) => {
      const log = vi.spyOn(console, "warn").mockImplementation(() => {});
      const read = vi
        .fn()
        .mockRejectedValueOnce(failure(code))
        .mockResolvedValueOnce([]);
      const pause = vi.fn().mockResolvedValue(undefined);
      expect(
        await withTransientReadRecovery("product-catalog-query", read, pause),
      ).toEqual([]);
      expect(read).toHaveBeenCalledTimes(2);
      expect(pause).toHaveBeenCalledOnce();
      expect(log.mock.calls.flat().join()).not.toContain("credentials");
      log.mockRestore();
    },
  );
  it("propagates persistent provider failure instead of returning an empty catalog", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = failure("P2024");
    const read = vi.fn().mockRejectedValue(error);
    await expect(
      withTransientReadRecovery("filter-options-query", read, async () => {}),
    ).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
  it.each(["P2002", "P2025"])("never retries %s", async (code) => {
    const read = vi.fn().mockRejectedValue(failure(code));
    await expect(
      withTransientReadRecovery("product-catalog-query", read),
    ).rejects.toBeDefined();
    expect(read).toHaveBeenCalledOnce();
  });
});
