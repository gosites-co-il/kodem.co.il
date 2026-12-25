import { Prisma, PrismaClient } from '../generated/prisma-saas';

let prisma: PrismaClient | undefined;

/** The shared client, or the client of a running transaction. */
export type DbClient = PrismaClient | Prisma.TransactionClient;

export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    prisma = new PrismaClient();
  }
  return prisma;
}

export { Prisma, PrismaClient };
