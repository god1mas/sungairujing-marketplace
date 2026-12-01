import {
  PRODUCT_ORIGINAL_IMAGE_LIMIT,
  PRODUCT_PREPARED_IMAGE_LIMIT,
  PRODUCT_UPLOAD_IMAGE_BUDGET,
} from "./upload-budget";

export async function prepareProductImages(
  files: File[],
  maximum: number,
  progress: (completed: number, total: number) => void = () => {},
): Promise<File[]> {
  if (files.length > maximum)
    throw new Error(`Pilih maksimal ${maximum} foto.`);
  for (const file of files) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
      throw new Error("Format foto harus JPG, PNG, atau WebP.");
    if (!file.size || file.size > PRODUCT_ORIGINAL_IMAGE_LIMIT)
      throw new Error("Ukuran setiap foto asli maksimal 5 MB.");
  }
  const prepared: File[] = [];
  for (const file of files) {
    let image: ImageBitmap;
    try {
      image = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error(
        "Foto tidak dapat dibaca. Pilih foto JPG, PNG, atau WebP yang valid.",
      );
    }
    try {
      if (
        !image.width ||
        !image.height ||
        image.width * image.height > 40_000_000
      )
        throw new Error(
          "Resolusi foto terlalu besar. Pilih foto dengan resolusi lebih kecil.",
        );
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context)
        throw new Error(
          "Browser belum dapat memproses foto. Gunakan browser terbaru.",
        );
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      let output: Blob | null = null;
      for (const reduction of [1, 0.8, 0.6, 0.4]) {
        canvas.width = Math.max(1, Math.round(image.width * scale * reduction));
        canvas.height = Math.max(
          1,
          Math.round(image.height * scale * reduction),
        );
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.82, 0.7, 0.58]) {
          output = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/webp", quality),
          );
          if (
            output?.type === "image/webp" &&
            output.size <= PRODUCT_PREPARED_IMAGE_LIMIT
          )
            break;
        }
        if (
          output?.type === "image/webp" &&
          output.size <= PRODUCT_PREPARED_IMAGE_LIMIT
        )
          break;
      }
      if (
        !output ||
        output.type !== "image/webp" ||
        output.size > PRODUCT_PREPARED_IMAGE_LIMIT
      )
        throw new Error(
          "Foto belum dapat diperkecil. Coba foto lain atau resolusi lebih kecil.",
        );
      prepared.push(
        new File([output], `foto-${prepared.length + 1}.webp`, {
          type: "image/webp",
        }),
      );
      progress(prepared.length, files.length);
    } finally {
      image.close();
    }
  }
  if (
    prepared.reduce((total, file) => total + file.size, 0) >
    PRODUCT_UPLOAD_IMAGE_BUDGET
  )
    throw new Error(
      "Total ukuran foto terlalu besar. Pilih lebih sedikit foto.",
    );
  return prepared;
}
