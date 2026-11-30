import { Router } from 'express';
import { coreController } from '../controllers/core.controller.js';

export const coreRouter = Router();

coreRouter.get('/me', coreController.getMe);
