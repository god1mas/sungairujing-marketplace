import { describe, expect, it } from "vitest";
import { checkoutBuyerSchema } from "./checkout-schema";

describe("checkoutBuyerSchema", () => {
  it("requires an address for DIANTAR", () => {
    const result = checkoutBuyerSchema.safeParse({
      name: "Dimas",
      whatsappNumber: "081234567890",
      fulfillmentMethod: "DIANTAR",
      address: "",
    });
    expect(result.success).toBe(false);
  });

  it("allows AMBIL_SENDIRI without address and normalizes WhatsApp", () => {
    expect(
      checkoutBuyerSchema.parse({
        name: "Dimas",
        whatsappNumber: "0812-3456-7890",
        fulfillmentMethod: "AMBIL_SENDIRI",
      }),
    ).toEqual({
      name: "Dimas",
      whatsappNumber: "6281234567890",
      fulfillmentMethod: "AMBIL_SENDIRI",
      address: "",
      note: "",
    });
  });

  it("accepts DIANTAR with an address and optional note", () => {
    expect(
      checkoutBuyerSchema.parse({
        name: " Pembeli Uji ",
        whatsappNumber: "081234567890",
        fulfillmentMethod: "DIANTAR",
        address: " Lokasi uji ",
        note: " Harap konfirmasi dulu ",
      }),
    ).toMatchObject({
      name: "Pembeli Uji",
      fulfillmentMethod: "DIANTAR",
      address: "Lokasi uji",
      note: "Harap konfirmasi dulu",
    });
  });

  it("reports empty name and invalid WhatsApp by field", () => {
    const result = checkoutBuyerSchema.safeParse({
      name: " ",
      whatsappNumber: "not-a-number",
      fulfillmentMethod: "DIANTAR",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors).toMatchObject({
        name: ["Nama wajib diisi."],
        whatsappNumber: ["Nomor WhatsApp tidak valid."],
      });
    }
  });

  it("reports the delivery address by field when other buyer fields are valid", () => {
    const result = checkoutBuyerSchema.safeParse({
      name: "Pembeli Uji",
      whatsappNumber: "081234567890",
      fulfillmentMethod: "DIANTAR",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.address).toEqual([
        "Alamat wajib diisi untuk pengantaran.",
      ]);
    }
  });

  it("does not require an address or note for AMBIL_SENDIRI", () => {
    const result = checkoutBuyerSchema.safeParse({
      name: "Pembeli Uji",
      whatsappNumber: "081234567890",
      fulfillmentMethod: "AMBIL_SENDIRI",
      address: "",
      note: "",
    });
    expect(result.success).toBe(true);
  });
});
