import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const admissionsController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'admissions', status: 'skeleton' }, 'Admissions module ready');
  },
};
