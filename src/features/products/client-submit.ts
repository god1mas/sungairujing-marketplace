import { isRedirectError } from "next/dist/client/components/redirect-error";
import type { ProductActionState } from "./action-state";
import { productUploadFitsBudget } from "./upload-budget";

export async function submitPreparedProductAction(
  action: (
    state: ProductActionState,
    data: FormData,
  ) => Promise<ProductActionState>,
  state: ProductActionState,
  data: FormData,
): Promise<ProductActionState> {
  if (!productUploadFitsBudget(data))
    return {
      success: false,
      message:
        "Total ukuran unggahan terlalu besar. Pilih ulang foto agar diperkecil otomatis.",
    };
  try {
    return await action(state, data);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    // A lost response may follow a successful save. Never automatically replay CREATE.
    return {
      success: false,
      message:
        "Respons unggahan terputus. Periksa daftar produk sebelum mencoba lagi agar produk tidak dibuat dua kali.",
    };
  }
}
