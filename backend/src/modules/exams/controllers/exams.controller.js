import { sendSuccess } from '../../../common/responses/apiResponse.js';
import { badRequest } from '../../../common/errors/AppError.js';
import { examsService } from '../services/exams.service.js';

export const examsController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'exams', status: 'skeleton' }, 'Exams module ready');
  },

  async getResults(req, res, next) {
    try {
      const data = await examsService.getResults(req.user.id);
      return sendSuccess(res, data, 'Published results retrieved');
    } catch (error) {
      return next(error);
    }
  },

  async getResult(req, res, next) {
    const rawResultId = req.params.resultId;
    if (!/^[1-9]\d*$/.test(rawResultId)) {
      return next(badRequest('Result ID must be a positive integer'));
    }
    const resultId = Number(rawResultId);
    if (!Number.isSafeInteger(resultId)) {
      return next(badRequest('Result ID must be a positive integer'));
    }

    try {
      const data = await examsService.getResult(req.user.id, resultId);
      return sendSuccess(res, data, 'Published report card retrieved');
    } catch (error) {
      return next(error);
    }
  },
};
