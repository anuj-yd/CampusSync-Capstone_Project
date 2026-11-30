import { serviceUnavailable } from '../../../common/errors/AppError.js';
import { feesService } from '../../fees/index.js';

const unavailable = () => serviceUnavailable(
  'Fees service is unavailable for enrolment',
  'FEES_SERVICE_UNAVAILABLE',
);

export function createFeesDemandGenerator({ fees = feesService } = {}) {
  return async function generateEnrollmentDemands(tx, payload) {
    if (typeof fees?.generateDemands !== 'function') {
      throw unavailable();
    }
    try {
      const result = await fees.generateDemands(tx, payload);
      if (!result || !Array.isArray(result.demandIds)) {
        throw unavailable();
      }
      return result;
    } catch (error) {
      if (error?.code === 'FEES_SERVICE_UNAVAILABLE') throw error;
      if (typeof error?.message === 'string' && error.message.includes('not implemented in Phase 1 skeleton')) {
        throw unavailable();
      }
      throw error;
    }
  };
}
