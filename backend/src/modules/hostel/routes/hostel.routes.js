import { Router } from 'express';
import { registerHostelRoutes } from './hostel.routeRegistry.js';

export function createHostelRouter(options = {}) {
  const router = Router();
  return registerHostelRoutes(router, options);
}

export const hostelRouter = createHostelRouter();
