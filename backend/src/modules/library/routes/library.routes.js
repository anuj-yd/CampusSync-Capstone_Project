import { Router } from 'express';
import { libraryController } from '../controllers/library.controller.js';

export const libraryRouter = Router();

libraryRouter.get('/health', libraryController.health);
