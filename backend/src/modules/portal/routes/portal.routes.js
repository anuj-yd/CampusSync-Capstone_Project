import { Router } from 'express';
import { portalController } from '../controllers/portal.controller.js';
import { asyncController, createRateLimiter, createRequestLogger } from '../../admissions/index.js';

export const portalRouter = Router();

portalRouter.use(createRequestLogger('portal'));
portalRouter.get('/health', asyncController(portalController.health));
portalRouter.use(createRateLimiter());
