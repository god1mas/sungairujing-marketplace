"use client";

import { useActionState, useRef } from "react";
import { useFormStatus } from "react-dom";
import {
  createCategoryAction,
  saveCategoryAction,
  deleteCategoryAction,
} from "@/features/admin-content/actions";
import { initialCategoryState } from "@/features/admin-content/category-state";

type Category = {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number | null;
  _count: { products: number };
};
const inputClass =
  "mt-2 min-h-11 w-full rounded-md border border-neutral-300 px-3 font-normal";

function Submit({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="min-h-11 rounded-md border border-brand-300 px-4 font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
    >
      {pending ? "Menyimpan…" : children}
    </button>
  );
}

export function CategoryForm({ category }: { category?: Category }) {
  const submitting = useRef(false);
  const save = category
    ? saveCategoryAction.bind(null, category.id)
    : createCategoryAction;
  const [state, action] = useActionState(
    async (state: typeof initialCategoryState, data: FormData) => {
      try {
        return await save(state, data);
      } catch {
        return {
          success: false,
          message:
            "Respons terputus. Periksa daftar kategori sebelum mencoba lagi.",
        };
      } finally {
        submitting.current = false;
      }
    },
    initialCategoryState,
  );
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (submitting.current) event.preventDefault();
        else submitting.current = true;
      }}
      aria-label={
        category ? `Edit kategori ${category.name}` : "Tambah kategori"
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1.5fr_8rem_auto] xl:items-end">
        {category && <input type="hidden" name="id" value={category.id} />}
        <label className="text-sm font-semibold text-neutral-800">
          {category ? "Nama" : "Nama kategori"}
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={category?.name}
            placeholder="Contoh: Makanan"
            className={inputClass}
          />
        </label>
        <label className="text-sm font-semibold text-neutral-800">
          Deskripsi
          <input
            name="description"
            maxLength={500}
            defaultValue={category?.description ?? ""}
            className={inputClass}
          />
        </label>
        <label className="text-sm font-semibold text-neutral-800">
          Urutan
          <input
            name="sortOrder"
            type="number"
            min="0"
            max="999"
            defaultValue={category?.sortOrder ?? 0}
            className={inputClass}
          />
        </label>
        <Submit>{category ? "Simpan" : "Tambah kategori"}</Submit>
      </div>
      {state.message && (
        <p
          role="status"
          className={`mt-3 rounded-md border p-3 text-sm ${state.success ? "border-success-border bg-success-bg text-success-text" : "border-error-border bg-error-bg text-error-text"}`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

export function CategoryDeleteForm({ category }: { category: Category }) {
  const [state, action] = useActionState(
    deleteCategoryAction.bind(null, category.id),
    initialCategoryState,
  );
  return (
    <form action={action} className="mt-4 border-t border-neutral-200 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-neutral-600">
          {category._count.products} produk menggunakan kategori ini
        </span>
        <Submit>{category._count.products ? "Nonaktifkan" : "Hapus"}</Submit>
      </div>
      {state.message && (
        <p role="status" className="mt-3 text-sm">
          {state.message}
        </p>
      )}
    </form>
  );
}
