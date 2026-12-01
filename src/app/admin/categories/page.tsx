import { FolderPlus, Shapes } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import {
  CategoryForm,
  CategoryDeleteForm,
} from "@/components/admin/category-form";
import { getCategories } from "@/services/admin-content-service";
import { classifyPrismaError } from "@/lib/db/prisma-error-diagnostic";

export default async function Page() {
  let items: Awaited<ReturnType<typeof getCategories>>;
  try {
    items = await getCategories();
  } catch (error) {
    unstable_rethrow(error);
    const { category, code } = classifyPrismaError(error);
    console.error(
      JSON.stringify({
        event: "category-list-failure",
        category,
        ...(code ? { code } : {}),
      }),
    );
    return (
      <div
        role="alert"
        className="rounded-lg border border-error-border bg-error-bg p-5 text-error-text"
      >
        Daftar kategori belum dapat dimuat. Jika Anda baru menyimpan perubahan,
        periksa kembali daftar sebelum mengirim ulang.
      </div>
    );
  }
  return (
    <div className="space-y-8">
      <PageHeader
        title="Kategori"
        description="Kelola kategori global yang tersedia untuk seluruh merchant."
        actions={
          <span className="inline-flex min-h-10 items-center rounded-full border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-700">
            {items.length} kategori
          </span>
        }
      />
      <section className="rounded-lg border border-neutral-200 bg-white shadow-sm">
        <div className="flex items-start gap-3 border-b border-neutral-200 px-5 py-4 sm:px-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
            <FolderPlus aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="font-bold text-neutral-900">Tambah kategori</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Nama kategori akan dinormalisasi untuk mencegah duplikasi.
            </p>
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <CategoryForm />
        </div>
      </section>
      <section aria-labelledby="category-list-title">
        <div className="mb-4">
          <h2
            id="category-list-title"
            className="text-xl font-bold text-neutral-900"
          >
            Daftar kategori
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            Kategori yang masih dipakai produk akan dinonaktifkan, bukan
            dihapus.
          </p>
        </div>
        {items.length ? (
          <ul className="space-y-3">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <CategoryForm category={item} />
                <CategoryDeleteForm category={item} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-8 text-center">
            <Shapes
              aria-hidden="true"
              className="mx-auto size-8 text-neutral-400"
            />
            <p className="mt-3 font-bold text-neutral-900">
              Belum ada kategori
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
