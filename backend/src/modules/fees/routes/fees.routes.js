import { Router } from 'express';
import { feesController } from '../controllers/fees.controller.js';

export const feesRouter = Router();

feesRouter.get('/health', feesController.health);
