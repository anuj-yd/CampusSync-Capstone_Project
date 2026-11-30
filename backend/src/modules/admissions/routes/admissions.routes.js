import { Router } from 'express';
import { admissionsController } from '../controllers/admissions.controller.js';

export const admissionsRouter = Router();

admissionsRouter.get('/health', admissionsController.health);
