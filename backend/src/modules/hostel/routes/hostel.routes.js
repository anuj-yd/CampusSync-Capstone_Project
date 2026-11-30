import { Router } from 'express';
import { hostelController } from '../controllers/hostel.controller.js';

export const hostelRouter = Router();

hostelRouter.get('/health', hostelController.health);
