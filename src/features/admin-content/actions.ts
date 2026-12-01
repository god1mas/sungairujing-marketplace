"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { classifyPrismaError } from "@/lib/db/prisma-error-diagnostic";
import type { CategoryActionState } from "./category-state";
import * as service from "@/services/admin-content-service";
import { getBannerActionErrorCode } from "./banner-action-error";
const raw = (fd: FormData) => Object.fromEntries(fd.entries());
const done = () => {
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
};
async function categoryMutation(
  operation: "create" | "update" | "delete",
  persist: () => Promise<unknown>,
): Promise<CategoryActionState> {
  try {
    await persist();
  } catch (error) {
    if (error instanceof service.CategoryConflictError)
      return {
        success: false,
        message:
          "Nama atau slug kategori sudah digunakan. Gunakan nama kategori yang berbeda.",
      };
    if (error instanceof service.CategoryNotFoundError)
      return {
        success: false,
        message: "Kategori tidak ditemukan. Muat ulang daftar kategori.",
      };
    if (error instanceof z.ZodError)
      return {
        success: false,
        message: "Periksa kembali nama, urutan, dan ID kategori.",
      };
    const { category, code } = classifyPrismaError(error);
    console.error(
      JSON.stringify({
        event: "category-mutation-failure",
        operation,
        category,
        ...(code ? { code } : {}),
      }),
    );
    return {
      success: false,
      message: "Perubahan kategori belum dapat disimpan. Silakan coba lagi.",
    };
  }
  try {
    revalidatePath("/admin/categories");
    revalidatePath("/admin");
    revalidatePath("/");
    revalidatePath("/products");
    revalidatePath("/products/[slug]", "page");
    revalidatePath("/dashboard/products/new");
    revalidatePath("/dashboard/products/[id]/edit", "page");
  } catch {
    console.error(
      JSON.stringify({
        event: "category-refresh-failure",
        operation,
        persisted: true,
      }),
    );
    return {
      success: true,
      persisted: true,
      message:
        "Perubahan tersimpan, tetapi tampilan belum dapat diperbarui. Muat ulang halaman; jangan kirim ulang.",
    };
  }
  return {
    success: true,
    persisted: true,
    message:
      operation === "delete"
        ? "Kategori dihapus atau dinonaktifkan jika masih digunakan produk."
        : "Kategori berhasil disimpan.",
  };
}
export async function createCategoryAction(
  _state: CategoryActionState,
  fd: FormData,
) {
  return categoryMutation("create", async () => {
    z.literal("").parse(String(fd.get("id") ?? ""));
    return service.saveCategory(undefined, raw(fd));
  });
}
export async function saveCategoryAction(
  id: string,
  _state: CategoryActionState,
  fd: FormData,
) {
  return categoryMutation("update", async () => {
    z.uuid().parse(id);
    return service.saveCategory(id, raw(fd));
  });
}
export async function deleteCategoryAction(
  id: string,
  _state: CategoryActionState,
  _fd: FormData,
) {
  void _state;
  void _fd;
  return categoryMutation("delete", async () => {
    z.uuid().parse(id);
    return service.deleteCategory(id);
  });
}
export async function saveFeaturedAction(fd: FormData) {
  await service.addFeatured(raw(fd));
  done();
}
export async function deleteFeaturedAction(fd: FormData) {
  await service.deleteFeatured(String(fd.get("id")));
  done();
}
export async function saveBannerAction(fd: FormData) {
  try {
    await service.saveBanner(
      String(fd.get("id") || "") || undefined,
      {
        ...raw(fd),
        isActive: fd.get("isActive") === "on",
        startAt: fd.get("startAt") || undefined,
        endAt: fd.get("endAt") || undefined,
      },
      fd.get("image") instanceof File ? (fd.get("image") as File) : undefined,
    );
  } catch (error) {
    const code = getBannerActionErrorCode(error);
    if (code) redirect(`/admin/banners?error=${code}`);
    throw error;
  }
  done();
}
export async function deleteBannerAction(fd: FormData) {
  try {
    await service.deleteBanner(String(fd.get("id")));
  } catch (error) {
    const code = getBannerActionErrorCode(error);
    if (code) redirect(`/admin/banners?error=${code}`);
    throw error;
  }
  done();
}
export async function updateMerchantAction(id: string, fd: FormData) {
  await service.updateMerchant(id, raw(fd));
  done();
}
export async function deleteMerchantAction(id: string, fd: FormData) {
  const result = await service.deleteMerchant(
    id,
    String(fd.get("confirmation")),
  );
  done();
  const warning = result.storageCleanupFailed
    ? result.retainedAccounts
      ? "storage-account"
      : "storage"
    : result.retainedAccounts
      ? "account"
      : "";
  redirect(`/admin/merchants${warning ? `?warning=${warning}` : ""}`);
}
