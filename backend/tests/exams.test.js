import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createExamsRepository } from '../src/modules/exams/repositories/exams.repository.js';
import { createExamsService } from '../src/modules/exams/services/exams.service.js';

test('published result listing is scoped to the student and latest version per attempt', async () => {
  let query;
  const repository = createExamsRepository({
    examResult: {
      async findMany(args) {
        query = args;
        return [];
      },
    },
    examMark: { async findMany() { return []; } },
  });

  await repository.listPublishedResults(27);

  assert.deepEqual(query.where, { studentId: 27, publishedAt: { not: null } });
  assert.deepEqual(query.distinct, ['examId', 'attemptNo']);
  assert.deepEqual(query.orderBy, [{ publishedAt: 'desc' }, { id: 'desc' }]);
});

test('report card lookup requires matching owner and a published result', async () => {
  let resultQuery;
  let marksQuery;
  const result = { id: 8, examId: 4, attemptNo: 2 };
  const repository = createExamsRepository({
    examResult: {
      async findFirst(args) {
        resultQuery = args;
        return result;
      },
    },
    examMark: {
      async findMany(args) {
        marksQuery = args;
        return [];
      },
    },
  });

  await repository.findPublishedResult(27, 8);

  assert.deepEqual(resultQuery.where, {
    id: 8,
    studentId: 27,
    publishedAt: { not: null },
  });
  assert.deepEqual(resultQuery.select, {
    examId: true,
    attemptNo: true,
    totalMarks: true,
    percentage: true,
    grade: true,
    resultStatus: true,
    publishedAt: true,
    exam: {
      select: {
        id: true,
        name: true,
        examType: true,
        course: { select: { code: true, name: true } },
        academicYear: { select: { label: true } },
        term: { select: { ordinal: true } },
      },
    },
  });
  assert.deepEqual(marksQuery.where, {
    examId: 4,
    studentId: 27,
    attemptNo: 2,
  });
  assert.deepEqual(marksQuery.select, {
    marksObtained: true,
    isAbsent: true,
    schedule: { select: { subject: { select: { code: true, name: true } } } },
  });
});

test('results use the authenticated user to resolve the student profile', async () => {
  let requestedStudentId;
  const service = createExamsService({
    students: {
      async getStudentByUserId(userId) {
        assert.equal(userId, 91);
        return {
          id: 27,
          name: 'Student Example',
          studentNo: 'CS-27',
          course: { code: 'BSC', name: 'Science' },
        };
      },
    },
    repository: {
      async listPublishedResults(studentId) {
        requestedStudentId = studentId;
        return [];
      },
    },
  });

  const response = await service.getResults(91);

  assert.equal(requestedStudentId, 27);
  assert.deepEqual(response.student, {
    name: 'Student Example',
    studentNo: 'CS-27',
    course: { code: 'BSC', name: 'Science' },
  });
  assert.deepEqual(response.results, []);
});

test('result access is denied when the authenticated account has no student profile', async () => {
  const service = createExamsService({
    students: { async getStudentByUserId() { return null; } },
    repository: { async listPublishedResults() { assert.fail('must not query results'); } },
  });

  await assert.rejects(service.getResults(91), { statusCode: 403 });
});

test('report card is not found when the repository finds no published owned result', async () => {
  const service = createExamsService({
    students: {
      async getStudentByUserId() {
        return { id: 27, name: 'Student Example', studentNo: 'CS-27', course: null };
      },
    },
    repository: { async findPublishedResult() { return null; } },
  });

  await assert.rejects(service.getResult(91, 8), { statusCode: 404 });
});

test('student result endpoints require a valid session', async () => {
  const response = await request(createApp()).get('/api/exams/results');

  assert.equal(response.status, 401);
  assert.equal(response.body.success, false);
  assert.equal(response.body.error.code, 'UNAUTHENTICATED');
});
