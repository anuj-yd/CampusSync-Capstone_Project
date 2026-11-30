import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const portalController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'portal', status: 'skeleton' }, 'Portal module ready');
  },
};
