"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useCartStore } from "@/features/cart/cart-store";
import {
  prepareCheckoutAction,
  revalidateCartAction,
} from "@/features/checkout/actions";
import { formatRupiah } from "@/lib/format/currency";
import type { ValidatedCartItem } from "@/services/cart-validation-service";
import { TrackedWhatsAppLink } from "@/components/analytics/tracked-whatsapp-link";

type CartValidation = {
  key: string;
  products: ValidatedCartItem[];
  error: string;
};

export function CheckoutForm({ merchantSlug }: { merchantSlug: string }) {
  const { items, hasHydrated } = useCartStore();
  const [validation, setValidation] = useState<CartValidation | null>(null);
  const [submissionFeedback, setSubmissionFeedback] = useState<{
    key: string;
    message: string;
    fieldErrors: Record<string, string[]>;
  } | null>(null);
  const [fulfillment, setFulfillment] = useState("AMBIL_SENDIRI");
  const [pending, setPending] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const pendingRef = useRef(false);
  const feedbackVersion = useRef(0);
  const cartKey = items
    .map((item) => `${item.productId}:${item.merchantId}:${item.quantity}`)
    .join("|");
  const submissionKey = `${merchantSlug}|${cartKey}`;
  const validationKey = `${submissionKey}|${retryCount}`;
  const [result, setResult] = useState<{
    whatsappUrl: string;
    referenceCode: string;
    key: string;
  } | null>(null);

  useEffect(() => {
    if (!hasHydrated) return;
    feedbackVersion.current += 1;
    if (items.length === 0) return;
    let active = true;
    void revalidateCartAction(items)
      .then((response) => {
        if (!active) return;
        if (!response.success) {
          setValidation({
            key: validationKey,
            products: [],
            error: response.message,
          });
          return;
        }
        const selected = response.validItems.filter(
          (item) => item.merchantSlug === merchantSlug,
        );
        const selectedMerchantId = selected[0]?.merchantId;
        const hasInvalidMerchantItem = response.invalidItems.some(
          (invalidItem) =>
            selectedMerchantId &&
            items.some(
              (item) =>
                item.productId === invalidItem.productId &&
                item.merchantId === selectedMerchantId,
            ),
        );
        if (
          selected.length === 0 ||
          hasInvalidMerchantItem ||
          selected.some((item) => !item.checkoutEligible)
        ) {
          setValidation({
            key: validationKey,
            products: [],
            error: "Cart merchant tidak tersedia untuk checkout.",
          });
        } else {
          setValidation({ key: validationKey, products: selected, error: "" });
        }
      })
      .catch(() => {
        if (active) {
          setValidation({
            key: validationKey,
            products: [],
            error: "Cart belum dapat diperbarui. Silakan coba lagi.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, items, merchantSlug, validationKey]);

  const products = validation?.key === validationKey ? validation.products : [];
  const cartError = validation?.key === validationKey ? validation.error : "";
  const activeFeedback =
    submissionFeedback?.key === submissionKey ? submissionFeedback : null;
  const submissionError = activeFeedback?.message ?? "";
  const fieldErrors = activeFeedback?.fieldErrors ?? {};

  const clearSubmissionFeedback = (field?: string) => {
    feedbackVersion.current += 1;
    setResult(null);
    setSubmissionFeedback((current) => {
      if (!current || current.key !== submissionKey) return null;
      const nextErrors = { ...current.fieldErrors };
      if (field) delete nextErrors[field];
      return { key: submissionKey, message: "", fieldErrors: nextErrors };
    });
  };

  const submitCheckout = async (form: HTMLFormElement) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setSubmissionFeedback(null);
    setResult(null);
    const version = feedbackVersion.current;
    const submittedKey = submissionKey;
    const data = new FormData(form);
    try {
      const response = await prepareCheckoutAction({
        merchantSlug,
        items: selectedItems,
        buyer: {
          name: data.get("name"),
          whatsappNumber: data.get("whatsappNumber"),
          fulfillmentMethod: data.get("fulfillmentMethod"),
          address: data.get("address") ?? undefined,
          note: data.get("note") ?? undefined,
        },
      });
      if (version !== feedbackVersion.current) return;
      if (response.success) {
        setResult({ ...response, key: submittedKey });
      } else {
        setSubmissionFeedback({
          key: submittedKey,
          message: response.message,
          fieldErrors: response.fieldErrors ?? {},
        });
      }
    } catch {
      if (version === feedbackVersion.current) {
        setSubmissionFeedback({
          key: submittedKey,
          message: "Checkout belum dapat diproses. Silakan coba lagi.",
          fieldErrors: {},
        });
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const selectedItems = items.filter((item) =>
    products.some((product) => product.productId === item.productId),
  );
  const total = products.reduce(
    (sum, product) => sum + Number(product.subtotal),
    0,
  );

  if (hasHydrated && items.length === 0)
    return (
      <div
        role="alert"
        className="mt-8 rounded-lg border border-error-border bg-error-bg p-5 text-error-text"
      >
        Tidak ada produk untuk merchant ini di cart.
        <p className="mt-3">
          <Link href="/cart" className="font-semibold underline">
            Kembali ke cart
          </Link>
        </p>
      </div>
    );
  if (!hasHydrated || validation?.key !== validationKey)
    return <p className="mt-8 text-neutral-600">Memvalidasi cart…</p>;
  if (cartError || products.length === 0)
    return (
      <div
        role="alert"
        className="mt-8 rounded-lg border border-error-border bg-error-bg p-5 text-error-text"
      >
        <p>{cartError || "Tidak ada produk untuk merchant ini di cart."}</p>
        <div className="mt-4 flex flex-wrap gap-4">
          <button
            type="button"
            onClick={() => setRetryCount((count) => count + 1)}
            className="min-h-11 font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Coba lagi
          </button>
          <Link
            href="/cart"
            className="inline-flex min-h-11 items-center font-semibold underline"
          >
            Kembali ke cart
          </Link>
        </div>
      </div>
    );

  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.2fr]">
      <section
        aria-labelledby="checkout-summary"
        className="rounded-lg border border-neutral-200 bg-white p-5"
      >
        <h2 id="checkout-summary" className="text-xl font-bold">
          Ringkasan Produk
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {products[0].merchantName}
        </p>
        <ul className="mt-4 divide-y divide-neutral-200">
          {products.map((product) => (
            <li
              key={product.productId}
              className="flex justify-between gap-4 py-3"
            >
              <span>
                {product.quantity}× {product.name}
              </span>
              <span className="font-semibold">
                {formatRupiah(product.subtotal)}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 border-t border-neutral-200 pt-4 text-lg font-bold">
          Total estimasi: {formatRupiah(total)}
        </p>
        <p className="mt-3 text-sm leading-6 text-neutral-600">
          Total di atas merupakan estimasi harga produk. Ketersediaan, ongkir,
          dan total akhir akan dikonfirmasi merchant melalui WhatsApp.
        </p>
      </section>

      <form
        className="rounded-lg border border-neutral-200 bg-white p-5"
        aria-busy={pending}
        onChange={(event) => clearSubmissionFeedback(event.target.name)}
        onSubmit={(event) => {
          event.preventDefault();
          void submitCheckout(event.currentTarget);
        }}
      >
        <h2 className="text-xl font-bold">Data Pembeli</h2>
        <CheckoutField id="name" label="Nama" errors={fieldErrors.name} />
        <CheckoutField
          id="whatsappNumber"
          label="Nomor WhatsApp"
          errors={fieldErrors.whatsappNumber}
          inputMode="tel"
        />

        <fieldset
          className="mt-5"
          aria-describedby={
            fieldErrors.fulfillmentMethod ? "fulfillment-error" : undefined
          }
        >
          <legend className="font-semibold">Metode pemenuhan</legend>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            {[
              ["AMBIL_SENDIRI", "Ambil sendiri"],
              ["DIANTAR", "Diantar"],
            ].map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-11 items-center gap-2 rounded-md border border-neutral-300 px-3"
              >
                <input
                  type="radio"
                  name="fulfillmentMethod"
                  value={value}
                  checked={fulfillment === value}
                  onChange={() => setFulfillment(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {fieldErrors.fulfillmentMethod ? (
          <p id="fulfillment-error" className="mt-1 text-sm text-error-text">
            {fieldErrors.fulfillmentMethod[0]}
          </p>
        ) : null}

        {fulfillment === "DIANTAR" ? (
          <div className="mt-5">
            <label htmlFor="address" className="font-semibold">
              Alamat/lokasi
            </label>
            <textarea
              id="address"
              name="address"
              rows={3}
              aria-invalid={Boolean(fieldErrors.address?.length)}
              aria-describedby={
                fieldErrors.address ? "address-error" : undefined
              }
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            />
            {fieldErrors.address ? (
              <p id="address-error" className="mt-1 text-sm text-error-text">
                {fieldErrors.address[0]}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5">
          <label htmlFor="note" className="font-semibold">
            Catatan (opsional)
          </label>
          <textarea
            id="note"
            name="note"
            rows={3}
            aria-invalid={Boolean(fieldErrors.note?.length)}
            aria-describedby={fieldErrors.note ? "note-error" : undefined}
            className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
          />
          {fieldErrors.note ? (
            <p id="note-error" className="mt-1 text-sm text-error-text">
              {fieldErrors.note[0]}
            </p>
          ) : null}
        </div>

        {submissionError ? (
          <p role="alert" className="mt-4 text-sm text-error-text">
            {submissionError}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className="mt-6 min-h-11 w-full rounded-md bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? "Menyiapkan WhatsApp…" : "Siapkan WhatsApp"}
        </button>
        {pending ? (
          <p role="status" className="mt-2 text-sm text-neutral-600">
            Memeriksa data checkout…
          </p>
        ) : null}
        <Link
          href="/cart"
          className="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-700 underline"
        >
          Kembali ke cart
        </Link>

        {result?.key === submissionKey ? (
          <div className="mt-5 rounded-md border border-success-border bg-success-bg p-4">
            <p className="text-sm text-success-text">
              Kode komunikasi: <strong>{result.referenceCode}</strong>
            </p>
            <TrackedWhatsAppLink
              href={result.whatsappUrl}
              source="CHECKOUT"
              merchantSlug={merchantSlug}
              className="mt-3 inline-flex min-h-11 items-center rounded-md bg-brand-600 px-5 font-semibold text-white"
            >
              Lanjut ke WhatsApp
            </TrackedWhatsAppLink>
          </div>
        ) : null}
      </form>
    </div>
  );
}

function CheckoutField({
  id,
  label,
  errors,
  inputMode,
}: {
  id: string;
  label: string;
  errors?: string[];
  inputMode?: "tel";
}) {
  return (
    <div className="mt-5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        name={id}
        inputMode={inputMode}
        aria-invalid={Boolean(errors?.length)}
        aria-describedby={errors ? `${id}-error` : undefined}
        className="mt-1 min-h-11 w-full rounded-md border border-neutral-300 px-3"
      />
      {errors ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-error-text">
          {errors[0]}
        </p>
      ) : null}
    </div>
  );
}
