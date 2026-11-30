import { Router } from 'express';
import { portalController } from '../controllers/portal.controller.js';

export const portalRouter = Router();

portalRouter.get('/health', portalController.health);
