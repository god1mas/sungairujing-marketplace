import { describe, expect, it, vi } from "vitest";
import { productUploadFitsBudget } from "./upload-budget";
import { prepareProductImages } from "./prepare-images";
describe("product upload limits", () => {
  it("accepts five compressed photos and rejects an over-budget aggregate", () => {
    const fd = new FormData();
    for (let i = 0; i < 5; i++)
      fd.append("images", new File([new Uint8Array(500 * 1024)], "image.webp"));
    expect(productUploadFitsBudget(fd)).toBe(true);
    fd.append("images", new File([new Uint8Array(1024 * 1024)], "large.webp"));
    expect(productUploadFitsBudget(fd)).toBe(false);
  });
  it("reserves a separate bounded metadata budget", () => {
    const fd = new FormData();
    fd.set("description", "x".repeat(70 * 1024));
    expect(productUploadFitsBudget(fd)).toBe(false);
  });
  it("rejects unsupported MIME, excessive originals, and more than five photos before decoding", async () => {
    await expect(
      prepareProductImages(
        [new File(["x"], "x.pdf", { type: "application/pdf" })],
        5,
      ),
    ).rejects.toThrow("Format");
    await expect(
      prepareProductImages(
        [
          new File([new Uint8Array(5 * 1024 * 1024 + 1)], "x.jpg", {
            type: "image/jpeg",
          }),
        ],
        5,
      ),
    ).rejects.toThrow("5 MB");
    await expect(
      prepareProductImages(
        Array(6).fill(new File(["x"], "x.png", { type: "image/png" })),
        5,
      ),
    ).rejects.toThrow("maksimal 5");
  });
  it("returns safe retry guidance when decoding fails", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockRejectedValue(new Error("invalid")),
    );
    await expect(
      prepareProductImages(
        [new File(["invalid"], "x.jpg", { type: "image/jpeg" })],
        5,
      ),
    ).rejects.toThrow("tidak dapat dibaca");
    vi.unstubAllGlobals();
  });
});
