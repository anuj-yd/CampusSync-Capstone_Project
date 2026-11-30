import { sendSuccess } from '../../../common/responses/apiResponse.js';

export const libraryController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'library', status: 'skeleton' }, 'Library module ready');
  },
};
