import { Router } from 'express';
import { coreController } from '../controllers/core.controller.js';
import { requireAuth, verifyClerkSession } from '../../../common/auth/clerkAuth.js';
import { createClerkProvider } from '../../../common/auth/clerkProvider.js';
import { createIdentityResolver } from '../services/identity.service.js';

const clerk = createClerkProvider();
const resolveLocalIdentity = createIdentityResolver({ loadProfile: clerk.loadProfile });

export const authenticateLocalIdentity = [
  verifyClerkSession(clerk.verifySession),
  requireAuth(resolveLocalIdentity),
];

export function createCoreRouter({
  verify = clerk.verifySession,
  resolveIdentity = resolveLocalIdentity,
} = {}) {
  const router = Router();
  const guard = [verifyClerkSession(verify), requireAuth(resolveIdentity)];
  router.get('/me', ...guard, coreController.getMe);
  router.get('/courses', ...guard, coreController.listCourses);
  router.get('/academic-years', ...guard, coreController.listAcademicYears);
  return router;
}

export const coreRouter = createCoreRouter();
