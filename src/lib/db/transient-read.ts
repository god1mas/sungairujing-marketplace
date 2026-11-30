import "server-only";
import { Prisma } from "@prisma/client";
import { classifyPrismaError } from "./prisma-error-diagnostic";

/** One delayed retry for a read only. Never wrap mutations or open transactions. */
export async function withTransientReadRecovery<T>(
  operation: "product-catalog-query" | "filter-options-query",
  read: () => Promise<T>,
  pause: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const diagnostic = classifyPrismaError(error);
    const category = diagnostic.category;
    const code =
      diagnostic.code ??
      (error instanceof Prisma.PrismaClientInitializationError &&
      error.errorCode === "P1001"
        ? "P1001"
        : undefined);
    if (code !== "P2024" && code !== "P1001") throw error;
    console.warn(
      JSON.stringify({
        event: "public-catalog-read-retry",
        operation,
        category,
        code,
        attempt: 1,
      }),
    );
    await pause(150 + Math.floor(Math.random() * 150));
    return read();
  }
}
