import { getPrismaClient } from '../../../infrastructure/database/prisma.js';
import { serviceUnavailable } from '../../../common/errors/AppError.js';
import { ROLES } from '../../../common/constants/roles.js';

const identityFields = {
  id: true, clerkUserId: true, name: true, role: true, active: true,
  student: { select: { id: true, studentNo: true } },
};
const unavailableCodes = new Set(['P1000', 'P1001', 'P1002', 'P1017', 'P2021', 'P2022', 'P2024']);

async function query(run, model = 'user', message = 'Identity store is unavailable') {
  try {
    return await run(getPrismaClient()[model]);
  } catch (error) {
    if (error?.name === 'PrismaClientInitializationError' ||
        unavailableCodes.has(error?.code ?? error?.errorCode)) {
      throw serviceUnavailable(message);
    }
    throw error;
  }
}

export const coreRepository = {
  findIdentity(clerkUserId) {
    return query((user) => user.findUnique({ where: { clerkUserId }, select: identityFields }));
  },
  findIdentityByEmail(email) {
    return query((user) => user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }, select: { clerkUserId: true },
    }));
  },
  createStudentIdentity({ clerkUserId, email, name }) {
    return query((user) => user.create({
      data: { clerkUserId, email, name, role: ROLES.STUDENT }, select: identityFields,
    }));
  },
  findCourseStatus(courseId) {
    return query(
      (course) => course.findUnique({
        where: { id: courseId },
        select: { id: true, code: true, name: true, active: true },
      }),
      'course',
      'Core catalog is unavailable',
    );
  },
  findAcademicYearStatus(academicYearId) {
    return query(
      (academicYear) => academicYear.findUnique({
        where: { id: academicYearId },
        select: { id: true, label: true, active: true },
      }),
      'academicYear',
      'Core catalog is unavailable',
    );
  },
  listActiveCourses() {
    return query(
      (course) => course.findMany({
        where: { active: true },
        orderBy: { code: 'asc' },
        select: { id: true, departmentId: true, code: true, name: true, durationYears: true, active: true },
      }),
      'course',
      'Core catalog is unavailable',
    );
  },
  listActiveAcademicYears() {
    return query(
      (academicYear) => academicYear.findMany({
        where: { active: true },
        orderBy: { label: 'desc' },
        select: { id: true, label: true, startDate: true, endDate: true, active: true },
      }),
      'academicYear',
      'Core catalog is unavailable',
    );
  },
  findStudentById(id, tx) {
    const run = (db) => db.student.findUnique({ where: { id } });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'student', 'Core store is unavailable');
  },
  findStudentByUserId(userId, tx) {
    const run = (db) => db.student.findUnique({ where: { userId } });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'student', 'Core store is unavailable');
  },
  findAcademicTermById(id, tx) {
    const run = (db) => db.academicTerm.findUnique({ where: { id } });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'academicTerm', 'Core store is unavailable');
  },
  findInitialAcademicTerm(academicYearId, tx) {
    const run = (db) => db.academicTerm.findFirst({
      where: { academicYearId, active: true },
      orderBy: { ordinal: 'asc' },
    });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'academicTerm', 'Core store is unavailable');
  },
  findCourseById(id, tx) {
    const run = (db) => db.course.findUnique({ where: { id } });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'course', 'Core catalog is unavailable');
  },
  findAcademicYearById(id, tx) {
    const run = (db) => db.academicYear.findUnique({ where: { id } });
    return tx ? run(tx) : query((_u) => run(getPrismaClient()), 'academicYear', 'Core catalog is unavailable');
  },
  createStudentRecord(tx, data) {
    return tx.student.create({ data });
  },
  createStudentEnrollment(tx, data) {
    return tx.studentEnrollment.create({ data });
  },
  async allocateSequence(tx, { key, count }) {
    try {
      const rows = await tx.$queryRaw`
        INSERT INTO "id_sequences" ("key", "value")
        VALUES (${key}, ${count})
        ON CONFLICT ("key")
        DO UPDATE SET "value" = "id_sequences"."value" + EXCLUDED."value"
        RETURNING "value"
      `;
      const end = Number(rows?.[0]?.value);
      if (!Number.isInteger(end) || end < count) {
        throw serviceUnavailable('Sequence generator returned an invalid value');
      }
      return { start: end - count + 1, end };
    } catch (error) {
      if (error?.name === 'PrismaClientInitializationError' ||
          unavailableCodes.has(error?.code ?? error?.errorCode)) {
        throw serviceUnavailable('Sequence store is unavailable');
      }
      throw error;
    }
  },
};
