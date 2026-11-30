import { conflict } from '../../../common/errors/AppError.js';
import { ADMISSIONS_ERROR_CODES } from '../constants/foundation.js';

export const duplicateRecord = () =>
  conflict('Record already exists', ADMISSIONS_ERROR_CODES.duplicate);

export const invalidStateTransition = () =>
  conflict('Action is unavailable in the current state', ADMISSIONS_ERROR_CODES.invalidTransition);
