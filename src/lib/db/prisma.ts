import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

// Share one client per runtime instance, including separately bundled routes.
// Never disconnect after a request: warm invocations reuse this pool.
globalForPrisma.prisma = prisma;
