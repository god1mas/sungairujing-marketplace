"use client";

import { useEffect, useRef, useState } from "react";
import { prepareProductImages } from "@/features/products/prepare-images";

export function ProductImagePicker({
  id,
  maximum = 5,
  required = false,
  onBusy,
}: {
  id: string;
  maximum?: number;
  required?: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [message, setMessage] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => previews.forEach((url) => URL.revokeObjectURL(url)),
    [previews],
  );
  useEffect(() => {
    const form = inputRef.current?.form;
    const reset = () => {
      inputRef.current?.setCustomValidity("");
      setPreviews([]);
      setMessage("");
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  return (
    <div>
      <label htmlFor={id} className="font-semibold text-neutral-800">
        Foto produk{required ? "" : " (opsional)"}
      </label>
      <input
        ref={inputRef}
        id={id}
        name="images"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        required={required}
        disabled={busy}
        aria-describedby={`${id}-help ${id}-status`}
        className="mt-2 min-h-11 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-3 py-2"
        onChange={async (event) => {
          const input = event.currentTarget;
          input.setCustomValidity("");
          const files = Array.from(input.files ?? []);
          setPreviews([]);
          setBusy(true);
          onBusy(true);
          try {
            const prepared = await prepareProductImages(
              files,
              maximum,
              (completed, total) =>
                setMessage(`Menyiapkan foto ${completed} dari ${total}…`),
            );
            const transfer = new DataTransfer();
            prepared.forEach((file) => transfer.items.add(file));
            input.files = transfer.files;
            setPreviews(prepared.map((file) => URL.createObjectURL(file)));
            setMessage(
              prepared.length
                ? `${prepared.length} foto siap diunggah. Total ${Math.ceil(prepared.reduce((total, file) => total + file.size, 0) / 1024)} KB.`
                : "",
            );
          } catch (error) {
            input.value = "";
            const message =
              error instanceof Error
                ? error.message
                : "Foto belum dapat diproses. Pilih ulang untuk mencoba lagi.";
            input.setCustomValidity(message);
            setMessage(message);
          } finally {
            setBusy(false);
            onBusy(false);
          }
        }}
      />
      <p id={`${id}-help`} className="mt-1 text-sm text-neutral-600">
        Maksimal {maximum} foto, masing-masing foto asli 5 MB. JPG, PNG, atau
        WebP. Foto diperkecil otomatis sebelum diunggah.
      </p>
      <p
        id={`${id}-status`}
        role="status"
        className="mt-2 text-sm text-neutral-700"
      >
        {busy && !message ? "Menyiapkan foto…" : message}
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {previews.map((url, index) => (
          <div
            key={url}
            className="aspect-square overflow-hidden rounded-md bg-neutral-100"
          >
            {/* Browser-local preview; no Storage URL or optimization request. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={`Pratinjau foto ${index + 1}`}
              className="h-full w-full object-contain"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
