import { sendSuccess } from '../../../common/responses/apiResponse.js';
import { feesService } from '../services/fees.service.js';

export const feesController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'fees', status: 'skeleton' }, 'Fees module ready');
  },

  razorpayWebhook(_req, res) {
    return sendSuccess(res, { received: true }, 'Razorpay webhook placeholder');
  },

  async createStructure(req, res, next) {
    try {
      const structure = await feesService.createFeeStructure({
        ...req.body,
        actorUserId: req.user.id,
      });
      return sendSuccess(res, structure, 'Fee structure created', 201);
    } catch (err) {
      return next(err);
    }
  },

  async listStructures(req, res, next) {
    try {
      const result = await feesService.listFeeStructures(req.validatedQuery);
      return sendSuccess(res, result, 'Fee structures retrieved');
    } catch (err) {
      return next(err);
    }
  },

  async updateStructure(req, res, next) {
    try {
      const updated = await feesService.updateFeeStructure(req.params.id, {
        ...req.body,
        actorUserId: req.user.id,
      });
      return sendSuccess(res, updated, 'Fee structure updated');
    } catch (err) {
      return next(err);
    }
  },
};
