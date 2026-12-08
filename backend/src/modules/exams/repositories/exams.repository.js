import { getPrismaClient } from '../../../infrastructure/database/prisma.js';

const resultExamSelection = {
  id: true,
  name: true,
  examType: true,
  course: { select: { code: true, name: true } },
  academicYear: { select: { label: true } },
  term: { select: { ordinal: true } },
};

export function createExamsRepository(prisma) {
  return {
    async listPublishedResults(studentId) {
      return prisma.examResult.findMany({
        where: { studentId, publishedAt: { not: null } },
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        distinct: ['examId', 'attemptNo'],
        select: {
          id: true,
          attemptNo: true,
          totalMarks: true,
          percentage: true,
          grade: true,
          resultStatus: true,
          publishedAt: true,
          exam: { select: resultExamSelection },
        },
      });
    },

    async findPublishedResult(studentId, resultId) {
      const result = await prisma.examResult.findFirst({
        where: { id: resultId, studentId, publishedAt: { not: null } },
        select: {
          examId: true,
          attemptNo: true,
          totalMarks: true,
          percentage: true,
          grade: true,
          resultStatus: true,
          publishedAt: true,
          exam: { select: resultExamSelection },
        },
      });
      if (!result) return null;

      const marks = await prisma.examMark.findMany({
        where: {
          examId: result.examId,
          studentId,
          attemptNo: result.attemptNo,
        },
        orderBy: [{ subjectId: 'asc' }, { id: 'asc' }],
        select: {
          marksObtained: true,
          isAbsent: true,
          schedule: {
            select: {
              subject: { select: { code: true, name: true } },
            },
          },
        },
      });

      const { examId, ...reportResult } = result;
      return { ...reportResult, marks };
    },
  };
}

export const examsRepository = createExamsRepository({
  get examResult() {
    return getPrismaClient().examResult;
  },
  get examMark() {
    return getPrismaClient().examMark;
  },
});
