import { Router } from 'express';
import { verifyToken } from '@clerk/express';
import { env } from '../../../config/env.js';
import { getPrismaClient } from '../../../infrastructure/database/prisma.js';
import { verifyClerkSession, requireAuth, requireRole } from '../../../common/auth/clerkAuth.js';
import { ROLES } from '../../../common/constants/roles.js';
import { examsController } from '../controllers/exams.controller.js';

export const examsRouter = Router();

examsRouter.get('/health', examsController.health);

const verifyTokenWithClerk = env.clerkSecretKey
  ? (token) => verifyToken(token, { secretKey: env.clerkSecretKey })
  : undefined;

examsRouter.use(
  verifyClerkSession(verifyTokenWithClerk),
  requireAuth((clerkUserId) =>
    getPrismaClient().user.findUnique({
      where: { clerkUserId },
      select: { id: true, role: true, active: true },
    })
  ),
  requireRole(ROLES.STUDENT)
);

examsRouter.get('/results', examsController.getResults);
examsRouter.get('/results/:resultId', examsController.getResult);
