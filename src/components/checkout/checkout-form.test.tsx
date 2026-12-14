import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  revalidate: vi.fn(),
  prepare: vi.fn(),
}));
const initialCartItems = [
  {
    productId: "10000000-0000-4000-8000-000000000001",
    merchantId: "20000000-0000-4000-8000-000000000001",
    quantity: 2,
  },
];
let cartItems = initialCartItems;
const validatedItem = {
  ...initialCartItems[0],
  merchantSlug: "merchant-uji",
  merchantName: "Merchant Uji",
  name: "Produk Uji",
  price: "10000.00",
  subtotal: "20000.00",
  checkoutEligible: true,
};

vi.mock("@/features/checkout/actions", () => ({
  revalidateCartAction: actions.revalidate,
  prepareCheckoutAction: actions.prepare,
}));

vi.mock("@/features/cart/cart-store", () => ({
  useCartStore: () => ({
    hasHydrated: true,
    items: cartItems,
  }),
}));

import { CheckoutForm } from "./checkout-form";

beforeEach(() => {
  cartItems = initialCartItems;
  actions.revalidate.mockResolvedValue({
    success: true,
    validItems: [validatedItem],
    invalidItems: [],
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CheckoutForm", () => {
  it("keeps AMBIL_SENDIRI form visible and omits the absent address", async () => {
    actions.prepare.mockResolvedValue({
      success: false,
      message: "Periksa kembali data checkout.",
      fieldErrors: { whatsappNumber: ["Nomor WhatsApp tidak valid."] },
    });

    render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByRole("heading", { name: "Data Pembeli" });
    fireEvent.change(screen.getByLabelText("Nama"), {
      target: { value: "Pembeli Uji" },
    });
    fireEvent.change(screen.getByLabelText("Nomor WhatsApp"), {
      target: { value: "081234567890" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Siapkan WhatsApp" }).closest("form")!,
    );

    await waitFor(() => expect(actions.prepare).toHaveBeenCalledOnce());
    expect(actions.prepare.mock.calls[0][0].buyer.address).toBeUndefined();
    await screen.findByText("Nomor WhatsApp tidak valid.");
    expect(screen.getByLabelText("Nama")).toHaveValue("Pembeli Uji");
    expect(screen.getByRole("heading", { name: "Data Pembeli" })).toBeVisible();
  });

  it("keeps delivery address and note after a field error, then clears stale feedback", async () => {
    actions.prepare.mockResolvedValueOnce({
      success: false,
      message: "Periksa kembali data checkout.",
      fieldErrors: { whatsappNumber: ["Nomor WhatsApp tidak valid."] },
    });
    render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByRole("heading", { name: "Data Pembeli" });
    fireEvent.click(screen.getByLabelText("Diantar"));
    fireEvent.change(screen.getByLabelText("Nama"), {
      target: { value: "Pembeli Uji" },
    });
    fireEvent.change(screen.getByLabelText("Nomor WhatsApp"), {
      target: { value: "nomor salah" },
    });
    fireEvent.change(screen.getByLabelText("Alamat/lokasi"), {
      target: { value: "Alamat uji" },
    });
    fireEvent.change(screen.getByLabelText("Catatan (opsional)"), {
      target: { value: "Catatan uji" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Siapkan WhatsApp" }).closest("form")!,
    );
    await screen.findByText("Nomor WhatsApp tidak valid.");
    expect(actions.prepare.mock.calls[0][0].buyer).toEqual({
      name: "Pembeli Uji",
      whatsappNumber: "nomor salah",
      fulfillmentMethod: "DIANTAR",
      address: "Alamat uji",
      note: "Catatan uji",
    });
    expect(screen.getByLabelText("Alamat/lokasi")).toHaveValue("Alamat uji");
    expect(screen.getByLabelText("Catatan (opsional)")).toHaveValue(
      "Catatan uji",
    );
    fireEvent.change(screen.getByLabelText("Nomor WhatsApp"), {
      target: { value: "081234567890" },
    });
    expect(screen.queryByText("Nomor WhatsApp tidak valid.")).toBeNull();
    expect(screen.queryByText("Periksa kembali data checkout.")).toBeNull();
    expect(screen.getByLabelText("Alamat/lokasi")).toHaveValue("Alamat uji");
  });

  it("blocks duplicate submissions and recovers from a rejected Server Action", async () => {
    let rejectAction: (reason: Error) => void = () => {};
    actions.prepare.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectAction = reject;
        }),
    );
    render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByRole("heading", { name: "Data Pembeli" });
    const form = screen
      .getByRole("button", { name: "Siapkan WhatsApp" })
      .closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(actions.prepare).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("button", { name: "Menyiapkan WhatsApp…" }),
    ).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Memeriksa data checkout…",
    );
    await act(async () => rejectAction(new Error("synthetic failure")));
    expect(screen.getByRole("heading", { name: "Data Pembeli" })).toBeVisible();
    expect(
      screen.getByText("Checkout belum dapat diproses. Silakan coba lagi."),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Siapkan WhatsApp" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("link", { name: "Kembali ke cart" }),
    ).toHaveAttribute("href", "/cart");
  });

  it("clears a prepared WhatsApp link when buyer data or cart changes", async () => {
    actions.prepare.mockResolvedValue({
      success: true,
      whatsappUrl: "https://wa.me/6281234567890?text=Uji",
      referenceCode: "SRM-261214-TEST",
    });
    const view = render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByRole("heading", { name: "Data Pembeli" });
    fireEvent.submit(
      screen.getByRole("button", { name: "Siapkan WhatsApp" }).closest("form")!,
    );
    await screen.findByRole("link", { name: "Lanjut ke WhatsApp" });
    fireEvent.change(screen.getByLabelText("Nama"), {
      target: { value: "Nama berubah" },
    });
    expect(
      screen.queryByRole("link", { name: "Lanjut ke WhatsApp" }),
    ).toBeNull();
    fireEvent.submit(
      screen.getByRole("button", { name: "Siapkan WhatsApp" }).closest("form")!,
    );
    await screen.findByRole("link", { name: "Lanjut ke WhatsApp" });
    cartItems = [{ ...initialCartItems[0], quantity: 3 }];
    actions.revalidate.mockResolvedValue({
      success: true,
      validItems: [{ ...validatedItem, quantity: 3, subtotal: "30000.00" }],
      invalidItems: [],
    });
    view.rerender(<CheckoutForm merchantSlug="merchant-uji" />);
    expect(
      screen.queryByRole("link", { name: "Lanjut ke WhatsApp" }),
    ).toBeNull();
    await screen.findByText("Total estimasi: Rp 30.000");
  });

  it("offers retry and back-to-cart when initial validation fails", async () => {
    actions.revalidate.mockResolvedValueOnce({
      success: false,
      message: "Cart belum dapat diperbarui. Silakan coba lagi.",
      validItems: [],
      invalidItems: [],
    });
    render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByText("Cart belum dapat diperbarui. Silakan coba lagi.");
    expect(screen.queryByRole("heading", { name: "Data Pembeli" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Kembali ke cart" }),
    ).toHaveAttribute("href", "/cart");
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    await screen.findByRole("heading", { name: "Data Pembeli" });
    expect(actions.revalidate).toHaveBeenCalledTimes(2);
  });

  it("blocks checkout for unavailable products while retaining a cart recovery path", async () => {
    actions.revalidate.mockResolvedValue({
      success: true,
      validItems: [{ ...validatedItem, checkoutEligible: false }],
      invalidItems: [],
    });
    render(<CheckoutForm merchantSlug="merchant-uji" />);
    await screen.findByText("Cart merchant tidak tersedia untuk checkout.");
    expect(screen.queryByRole("heading", { name: "Data Pembeli" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Kembali ke cart" }),
    ).toHaveAttribute("href", "/cart");
  });

  it("shows an empty cart without calling the Server Action", () => {
    cartItems = [];
    render(<CheckoutForm merchantSlug="merchant-uji" />);
    expect(
      screen.getByText("Tidak ada produk untuk merchant ini di cart."),
    ).toBeVisible();
    expect(actions.revalidate).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Kembali ke cart" }),
    ).toHaveAttribute("href", "/cart");
  });
});
