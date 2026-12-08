import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCoreService,
  formatStudentNo,
  studentSequenceKey,
} from '../src/modules/core/index.js';
import { createCourseSelectionValidator } from '../src/modules/admissions/integrations/courseSelection.js';
import { createAdmissionsService } from '../src/modules/admissions/services/admissions.service.js';

function catalogRepo({ courses = {}, years = {}, nextValue = 0 } = {}) {
  let seq = nextValue;
  return {
    findCourseStatus: async (id) => courses[id] ?? null,
    findAcademicYearStatus: async (id) => years[id] ?? null,
    listActiveCourses: async () => Object.values(courses).filter((c) => c.active),
    allocateSequence: async (_tx, { count }) => {
      seq += count;
      return { start: seq - count + 1, end: seq };
    },
  };
}

test('Core availability validates course and academic year and fails closed without an approved year policy', async () => {
  const repository = catalogRepo({
    courses: {
      1: { id: 1, code: 'BTECH', name: 'B.Tech', active: true },
      2: { id: 2, code: 'OLD', name: 'Inactive Course', active: false },
    },
    years: {
      10: { id: 10, label: '2026-27', active: true },
      11: { id: 11, label: '2025-26', active: false },
    },
  });

  const gatedCore = createCoreService({ repository });
  const gatedValidator = createCourseSelectionValidator({
    getAdmissionAvailability: gatedCore.getAdmissionAvailability,
  });

  await assert.rejects(gatedValidator({ courseId: 999, academicYearId: 10 }), {
    statusCode: 400,
    message: 'Course does not exist',
  });
  await assert.rejects(gatedValidator({ courseId: 2, academicYearId: 10 }), {
    statusCode: 400,
    message: 'Course is inactive',
  });
  await assert.rejects(gatedValidator({ courseId: 1, academicYearId: 999 }), {
    statusCode: 400,
    message: 'Academic year is unavailable for admission',
  });
  await assert.rejects(gatedValidator({ courseId: 1, academicYearId: 11 }), {
    statusCode: 400,
    message: 'Academic year is unavailable for admission',
  });
  // Active course + active year must NOT infer admission availability without approved policy
  await assert.rejects(gatedValidator({ courseId: 1, academicYearId: 10 }), {
    statusCode: 503,
    message: 'Admission availability is unavailable',
  });

  const approvedCore = createCoreService({
    repository,
    isYearOpenForAdmission: ({ course, academicYear }) => course.active && academicYear.active,
  });
  const approvedValidator = createCourseSelectionValidator({
    getAdmissionAvailability: approvedCore.getAdmissionAvailability,
  });
  await approvedValidator({ courseId: 1, academicYearId: 10 });
});

test('Admissions draft creation integrates Core availability and fails closed when gated', async () => {
  const repository = catalogRepo({
    courses: { 1: { id: 1, code: 'BTECH', name: 'B.Tech', active: true } },
    years: { 10: { id: 10, label: '2026-27', active: true } },
  });
  const core = createCoreService({ repository });
  const admissions = createAdmissionsService({
    validateSelection: createCourseSelectionValidator({
      getAdmissionAvailability: core.getAdmissionAvailability,
    }),
    repository: {
      transaction: () => assert.fail('must not write when availability is gated'),
    },
  });

  await assert.rejects(admissions.create(1, { courseId: 1, academicYearId: 10 }), {
    statusCode: 503,
  });
});

test('Core nextSequence validates inputs and preserves public Student ID format', async () => {
  const core = createCoreService({ repository: catalogRepo({ nextValue: 41 }) });
  const fakeTx = { $queryRaw: async () => [] };

  await assert.rejects(core.nextSequence(null, { key: 'CS-2026-BTECH' }), { statusCode: 400 });
  await assert.rejects(core.nextSequence(fakeTx, { key: '   ' }), { statusCode: 400 });
  await assert.rejects(core.nextSequence(fakeTx, { key: 'CS-2026-BTECH', count: 0 }), { statusCode: 400 });
  await assert.rejects(core.nextSequence(fakeTx, { key: 'CS-2026-BTECH', count: 1.5 }), { statusCode: 400 });

  const range = await core.nextSequence(fakeTx, { key: studentSequenceKey({ year: 2026, courseCode: 'btech' }), count: 1 });
  assert.deepEqual(range, { start: 42, end: 42 });
  assert.equal(formatStudentNo({ year: 2026, courseCode: 'btech', sequence: range.start }), 'CS-2026-BTECH-0042');
});
