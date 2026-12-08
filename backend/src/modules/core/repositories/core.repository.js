import { getPrismaClient } from '../../../infrastructure/database/prisma.js';

export const coreRepository = {
  user: {
    findByClerkUserId(clerkUserId) {
      return getPrismaClient().user.findUnique({
        where: { clerkUserId },
      });
    },
  },
};
