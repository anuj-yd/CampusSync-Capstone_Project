import { badRequest, serviceUnavailable } from '../../../common/errors/AppError.js';

export function createCourseSelectionValidator({ getAdmissionAvailability } = {}) {
  return async ({ courseId, academicYearId }) => {
    if (!getAdmissionAvailability) {
      throw serviceUnavailable('Admission availability is unavailable');
    }
    const outcome = await getAdmissionAvailability(courseId, academicYearId);
    switch (outcome) {
      case 'AVAILABLE': return;
      case 'COURSE_NOT_FOUND': throw badRequest('Course does not exist', 'VALIDATION_ERROR');
      case 'COURSE_INACTIVE': throw badRequest('Course is inactive', 'VALIDATION_ERROR');
      case 'YEAR_UNAVAILABLE': throw badRequest('Academic year is unavailable for admission', 'VALIDATION_ERROR');
      default: throw serviceUnavailable('Admission availability is unavailable');
    }
  };
}
