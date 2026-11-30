import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const coreController = {
  getMe(req, res) {
    return sendSuccess(res, { user: req.user || null }, 'Core identity placeholder');
  },
};
