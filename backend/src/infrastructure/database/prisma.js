import { PrismaClient } from '@prisma/client';

let prismaInstance = null;

export function getPrismaClient() {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}

export async function checkDatabaseHealth() {
  const prisma = getPrismaClient();
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectPrismaClient() {
  await prismaInstance?.$disconnect();
}
