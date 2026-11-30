import { Router } from 'express';
import { examsController } from '../controllers/exams.controller.js';

export const examsRouter = Router();

examsRouter.get('/health', examsController.health);
