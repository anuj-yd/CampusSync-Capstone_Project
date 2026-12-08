import { badRequest, conflict } from '../../../common/errors/AppError.js';
import { env } from '../../../config/env.js';
import { getPrismaClient } from '../../../infrastructure/database/prisma.js';
import { coreRepository } from '../repositories/core.repository.js';

const MAX_SEQUENCE_BATCH = 10000;
const ACADEMIC_YEAR_LABEL_RE = /^[A-Za-z0-9_-]{2,32}$/;

export function createAdmissionYearPolicy(rawOpenYears = '') {
  if (typeof rawOpenYears !== 'string' || !rawOpenYears.trim()) {
    return null;
  }
  const tokens = rawOpenYears.split(',').map((item) => item.trim()).filter(Boolean);
  if (!tokens.length || tokens.some((label) => !ACADEMIC_YEAR_LABEL_RE.test(label))) {
    return null;
  }
  const openLabels = new Set(tokens);
  return ({ course, academicYear }) =>
    Boolean(course?.active) && Boolean(academicYear?.active) && openLabels.has(academicYear.label);
}

export async function seedCoreCatalog(prisma = getPrismaClient()) {
  return prisma.$transaction(async (tx) => {
    const department = await tx.department.upsert({
      where: { code: 'CSE' },
      update: { name: 'Computer Science and Engineering', active: true },
      create: { code: 'CSE', name: 'Computer Science and Engineering', active: true },
    });
    const course = await tx.course.upsert({
      where: { code: 'BTECH' },
      update: { departmentId: department.id, name: 'Bachelor of Technology', durationYears: 4, active: true },
      create: { departmentId: department.id, code: 'BTECH', name: 'Bachelor of Technology', durationYears: 4, active: true },
    });
    const academicYear = await tx.academicYear.upsert({
      where: { label: '2026-27' },
      update: {
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2027-06-30T00:00:00.000Z'),
        active: true,
      },
      create: {
        label: '2026-27',
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2027-06-30T00:00:00.000Z'),
        active: true,
      },
    });
    const academicTerm = await tx.academicTerm.upsert({
      where: { academicYearId_ordinal: { academicYearId: academicYear.id, ordinal: 1 } },
      update: {
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        active: true,
      },
      create: {
        academicYearId: academicYear.id,
        ordinal: 1,
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        active: true,
      },
    });
    return { department, course, academicYear, academicTerm };
  });
}

export function studentSequenceKey({ year, courseCode }) {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) {
    throw badRequest('Academic year must be a 4-digit integer', 'VALIDATION_ERROR');
  }
  if (typeof courseCode !== 'string' || !courseCode.trim()) {
    throw badRequest('Course code is required', 'VALIDATION_ERROR');
  }
  return `CS-${year}-${courseCode.trim().toUpperCase()}`;
}

export function formatStudentNo({ year, courseCode, sequence }) {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw badRequest('Sequence number must be a positive integer', 'VALIDATION_ERROR');
  }
  return `${studentSequenceKey({ year, courseCode })}-${String(sequence).padStart(4, '0')}`;
}

export function createCoreService({
  repository = coreRepository,
  isYearOpenForAdmission = null,
} = {}) {
  return {
    async getStudent(id, tx) {
      if (!Number.isInteger(id) || id <= 0) return null;
      return repository.findStudentById(id, tx);
    },
    async getStudentByUserId(userId, tx) {
      if (!Number.isInteger(userId) || userId <= 0) return null;
      return repository.findStudentByUserId(userId, tx);
    },
    async searchStudents(_filters) {
      throw new Error('core.searchStudents not implemented in Phase 1 skeleton');
    },
    async listCourses() {
      return repository.listActiveCourses();
    },
    async listAcademicYears() {
      const years = await repository.listActiveAcademicYears();
      return years.map((academicYear) => ({
        ...academicYear,
        openForAdmissions: typeof isYearOpenForAdmission === 'function'
          ? isYearOpenForAdmission({ course: { active: true }, academicYear }) === true
          : false,
      }));
    },
    async listSubjects(_filters) {
      throw new Error('core.listSubjects not implemented in Phase 1 skeleton');
    },
    async getAcademicTerm(id, tx) {
      if (!Number.isInteger(id) || id <= 0) return null;
      return repository.findAcademicTermById(id, tx);
    },
    async resolveEnrollmentContext(tx, { courseId, academicYearId }) {
      const [course, academicYear, term] = await Promise.all([
        repository.findCourseById(courseId, tx),
        repository.findAcademicYearById(academicYearId, tx),
        repository.findInitialAcademicTerm(academicYearId, tx),
      ]);
      if (!course || !course.active) {
        throw badRequest('Course is unavailable for enrolment', 'VALIDATION_ERROR');
      }
      if (!academicYear || !academicYear.active) {
        throw badRequest('Academic year is unavailable for enrolment', 'VALIDATION_ERROR');
      }
      if (!term || !term.active) {
        throw badRequest('Initial academic term is unavailable for enrolment', 'VALIDATION_ERROR');
      }
      return { course, academicYear, term };
    },
    async createStudentFromAdmission(tx, {
      userId, courseId, academicYearId, termId,
      name, email, phone, dob, gender, address, category,
      guardianName, guardianPhone, photoPath = null,
    }) {
      if (typeof tx?.$queryRaw !== 'function') {
        throw badRequest('A Prisma transaction is required', 'VALIDATION_ERROR');
      }
      const existing = await repository.findStudentByUserId(userId, tx);
      if (existing) {
        throw conflict('Applicant already has a master Student record', 'STUDENT_ALREADY_EXISTS');
      }
      const { course, academicYear, term } = await this.resolveEnrollmentContext(tx, { courseId, academicYearId });
      const resolvedTermId = termId ?? term.id;
      const year = academicYear.startDate instanceof Date
        ? academicYear.startDate.getUTCFullYear()
        : new Date(academicYear.startDate).getUTCFullYear();
      const seqKey = studentSequenceKey({ year, courseCode: course.code });
      const { start } = await this.nextSequence(tx, { key: seqKey, count: 1 });
      const studentNo = formatStudentNo({ year, courseCode: course.code, sequence: start });

      const student = await repository.createStudentRecord(tx, {
        studentNo,
        userId,
        courseId: course.id,
        name,
        email,
        phone,
        dob,
        gender,
        address,
        category,
        guardianName,
        guardianPhone,
        photoPath,
        status: 'ACTIVE',
      });
      const enrollment = await repository.createStudentEnrollment(tx, {
        studentId: student.id,
        termId: resolvedTermId,
        courseId: course.id,
        status: 'ACTIVE',
      });
      return { student, enrollment, course, academicYear, termId: resolvedTermId };
    },
    async getAdmissionAvailability(courseId, academicYearId, { isYearOpenForAdmission: policyOverride } = {}) {
      if (!Number.isInteger(courseId) || courseId <= 0) {
        return 'COURSE_NOT_FOUND';
      }
      if (!Number.isInteger(academicYearId) || academicYearId <= 0) {
        return 'YEAR_UNAVAILABLE';
      }

      const course = await repository.findCourseStatus(courseId);
      if (!course) return 'COURSE_NOT_FOUND';
      if (!course.active) return 'COURSE_INACTIVE';

      const academicYear = await repository.findAcademicYearStatus(academicYearId);
      if (!academicYear || !academicYear.active) return 'YEAR_UNAVAILABLE';

      const policy = policyOverride ?? isYearOpenForAdmission;
      if (typeof policy !== 'function') {
        return 'UNAVAILABLE';
      }

      const open = await policy({ course, academicYear });
      if (open === true) return 'AVAILABLE';
      if (open === false) return 'YEAR_UNAVAILABLE';
      return 'UNAVAILABLE';
    },
    async writeAuditLog(tx, { userId, action, entity, entityId, before, after }) {
      return tx.auditLog.create({ data: {
        userId, action, entity, entityId: String(entityId),
        ...(before != null && { before }),
        ...(after != null && { after }),
      } });
    },
    async nextSequence(tx, params = {}) {
      if (typeof tx?.$queryRaw !== 'function') {
        throw badRequest('A Prisma transaction or client is required', 'VALIDATION_ERROR');
      }
      const key = typeof params?.key === 'string' ? params.key.trim() : '';
      if (!key || key.length > 128) {
        throw badRequest('Sequence key must be a non-empty string up to 128 characters', 'VALIDATION_ERROR');
      }
      const count = params?.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > MAX_SEQUENCE_BATCH) {
        throw badRequest(`Sequence count must be an integer between 1 and ${MAX_SEQUENCE_BATCH}`, 'VALIDATION_ERROR');
      }
      return repository.allocateSequence(tx, { key, count });
    },
  };
}

export const coreService = createCoreService({
  isYearOpenForAdmission: createAdmissionYearPolicy(env.admissionsOpenAcademicYears),
});
