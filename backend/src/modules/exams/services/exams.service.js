import { forbidden, notFound } from '../../../common/errors/AppError.js';
import { coreService } from '../../core/index.js';
import { examsRepository } from '../repositories/exams.repository.js';

export function createExamsService({ repository, students }) {
  async function getStudent(userId) {
    const student = await students.getStudentByUserId(userId);
    if (!student) {
      throw forbidden('No student profile is linked to this account');
    }
    return student;
  }

  function toStudentSummary(student) {
    return {
      name: student.name,
      studentNo: student.studentNo,
      course: student.course,
    };
  }

  return {
    async getUpcomingExams(_userId) {
      throw new Error('exams.getUpcomingExams not implemented in Phase 1 skeleton');
    },

    async getResults(userId) {
      const student = await getStudent(userId);
      return {
        student: toStudentSummary(student),
        results: await repository.listPublishedResults(student.id),
      };
    },

    async getResult(userId, resultId) {
      const student = await getStudent(userId);
      const result = await repository.findPublishedResult(student.id, resultId);
      if (!result) {
        throw notFound('Published result not found');
      }
      return {
        student: toStudentSummary(student),
        result,
      };
    },
  };
}

export const examsService = {
  ...createExamsService({
    repository: examsRepository,
    students: coreService,
  }),
};
