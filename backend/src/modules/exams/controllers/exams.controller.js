import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const examsController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'exams', status: 'skeleton' }, 'Exams module ready');
  },
};
