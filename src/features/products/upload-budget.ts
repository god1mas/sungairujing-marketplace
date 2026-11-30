// Leave space below the 4 MiB Server Action limit for multipart and action metadata.
export const PRODUCT_UPLOAD_IMAGE_BUDGET = 3 * 1024 * 1024;
export const PRODUCT_UPLOAD_FIELD_BUDGET = 64 * 1024;
export const PRODUCT_ORIGINAL_IMAGE_LIMIT = 5 * 1024 * 1024;
export const PRODUCT_PREPARED_IMAGE_LIMIT = 500 * 1024;

export function productUploadFitsBudget(form: FormData): boolean {
  let images = 0;
  let fields = 0;
  for (const [name, value] of form.entries()) {
    if (value instanceof File) images += value.size;
    else fields += new TextEncoder().encode(name + value).length;
  }
  return (
    images <= PRODUCT_UPLOAD_IMAGE_BUDGET &&
    fields <= PRODUCT_UPLOAD_FIELD_BUDGET
  );
}
