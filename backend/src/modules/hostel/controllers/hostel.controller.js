import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const hostelController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'hostel', status: 'skeleton' }, 'Hostel module ready');
  },
};
