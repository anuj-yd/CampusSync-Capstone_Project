import { Router } from 'express';
import { verifyToken } from '@clerk/backend';
import { env } from '../../../config/env.js';
import {
  verifyClerkSession,
  requireAuth,
  requireRole,
} from '../../../common/auth/clerkAuth.js';
import { ROLES } from '../../../common/constants/roles.js';
import { coreService } from '../../core/index.js';
import { validateRequest } from '../../../common/middleware/validateRequest.js';
import { feesController } from '../controllers/fees.controller.js';
import { feesValidations } from '../validations/fees.validation.js';

const verifyClerkToken = env.clerkSecretKey
  ? (token) => verifyToken(token, { secretKey: env.clerkSecretKey })
  : null;

export const verifyFeesSession = verifyClerkSession(verifyClerkToken);
export const authenticateFeesUser = requireAuth((clerkUserId) =>
  coreService.getUserByClerkId(clerkUserId)
);
export const requireFeesAuth = [verifyFeesSession, authenticateFeesUser];
export const requireAccountant = [...requireFeesAuth, requireRole(ROLES.ACCOUNTANT)];
export const requireStudent = [...requireFeesAuth, requireRole(ROLES.STUDENT)];

export const feesRouter = Router();

feesRouter.get('/health', feesController.health);

feesRouter.post(
  '/structures',
  requireAccountant,
  validateRequest(feesValidations.createStructureBody, 'body'),
  feesController.createStructure
);

feesRouter.get(
  '/structures',
  requireFeesAuth,
  requireRole(ROLES.ACCOUNTANT, ROLES.ADMIN),
  validateRequest(feesValidations.listStructuresQuery, 'query'),
  feesController.listStructures
);

feesRouter.patch(
  '/structures/:id',
  requireAccountant,
  validateRequest(feesValidations.idParam, 'params'),
  validateRequest(feesValidations.updateStructureBody, 'body'),
  feesController.updateStructure
);
