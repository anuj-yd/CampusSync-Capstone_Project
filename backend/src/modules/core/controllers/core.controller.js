import { sendSuccess } from '../../../common/responses/apiResponse.js';
import { coreService } from '../services/core.service.js';

export const coreController = {
  getMe(req, res) {
    const { id, name, role, student } = req.user;
    return sendSuccess(res, {
      user: { id, name, role, enrolled: Boolean(student), studentNo: student?.studentNo ?? null },
    }, 'Identity resolved');
  },
  async listCourses(_req, res) {
    const courses = await coreService.listCourses();
    return sendSuccess(res, { courses }, 'Courses retrieved');
  },
  async listAcademicYears(_req, res) {
    const academicYears = await coreService.listAcademicYears();
    return sendSuccess(res, { academicYears }, 'Academic years retrieved');
  },
};
