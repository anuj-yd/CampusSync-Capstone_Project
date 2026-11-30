import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const feesController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'fees', status: 'skeleton' }, 'Fees module ready');
  },
  razorpayWebhook(_req, res) {
    return sendSuccess(res, { received: true }, 'Razorpay webhook placeholder');
  },
};
