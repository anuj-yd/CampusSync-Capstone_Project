import { getPrismaClient } from '../../../infrastructure/database/prisma.js';
import { serviceUnavailable } from '../../../common/errors/AppError.js';

const unavailableCodes = new Set(['P1000', 'P1001', 'P1002', 'P1017', 'P2021', 'P2022', 'P2024']);
async function query(run) {
  try {
    return await run(getPrismaClient());
  } catch (error) {
    if (error?.name === 'PrismaClientInitializationError' ||
        unavailableCodes.has(error?.code ?? error?.errorCode)) {
      throw serviceUnavailable('Admissions storage is unavailable');
    }
    throw error;
  }
}

export const admissionsRepository = {
  transaction(run) {
    return query((db) => db.$transaction(run));
  },
  create(data, tx) {
    return tx.admission.create({ data });
  },
  find(id, tx) {
    const read = (db) => db.admission.findUnique({
      where: { id },
      include: { student: { select: { studentNo: true } } },
    });
    return tx ? read(tx) : query(read);
  },
  async lockOwned(id, applicantUserId, tx) {
    const rows = await tx.$queryRaw`
      SELECT id FROM admissions WHERE id = ${id} AND applicant_user_id = ${applicantUserId} FOR UPDATE
    `;
    return rows.length ? this.find(id, tx) : null;
  },
  async lock(id, tx) {
    const rows = await tx.$queryRaw`SELECT id FROM admissions WHERE id = ${id} FOR UPDATE`;
    return rows.length ? this.find(id, tx) : null;
  },
  async reviewState(application, tx) {
    const admissionId = application.id;
    const cycle = await tx.admissionStatusHistory.findFirst({
      where: { admissionId, toStatus: 'SUBMITTED' }, orderBy: { id: 'desc' }, select: { id: true },
    });
    const documents = await tx.admissionDocument.findMany({
      where: { admissionId }, orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
    });
    return { application, submissionId: cycle?.id ?? null, documents };
  },
  readReview(id) {
    return query((db) => db.$transaction(async (tx) => {
      const application = await this.find(id, tx);
      return application ? this.reviewState(application, tx) : null;
    }, { isolationLevel: 'RepeatableRead' }));
  },
  updateVerification(id, data, tx) {
    return tx.admissionDocument.update({ where: { id }, data });
  },
  update(id, data, tx) {
    return tx.admission.update({ where: { id }, data });
  },
  list(where, { skip, limit }) {
    return query((db) => db.$transaction(async (tx) => {
      const items = await tx.admission.findMany({
        where, skip, take: limit, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, courseId: true, academicYearId: true, status: true,
          createdAt: true, updatedAt: true, submittedAt: true,
          student: { select: { studentNo: true } } },
      });
      const total = await tx.admission.count({ where });
      return { items, total };
    }, { isolationLevel: 'RepeatableRead' }));
  },
  documentMetadata(admissionId, tx) {
    return tx.admissionDocument.findMany({
      where: { admissionId },
      select: {
        admissionId: true, docType: true, verificationStatus: true,
        filePath: true, mimeType: true, sizeBytes: true,
      },
    });
  },
  listDocuments(admissionId) {
    return query((db) => db.admissionDocument.findMany({
      where: { admissionId }, orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }],
    }));
  },
  findDocument(admissionId, id, tx) {
    const read = (db) => db.admissionDocument.findFirst({ where: { admissionId, id } });
    return tx ? read(tx) : query(read);
  },
  findDocumentSlot(admissionId, docType, tx) {
    return tx.admissionDocument.findUnique({ where: { admissionId_docType: { admissionId, docType } } });
  },
  saveDocument(data, previous, tx) {
    return previous
      ? tx.admissionDocument.update({ where: { id: previous.id }, data })
      : tx.admissionDocument.create({ data });
  },
  deleteDocument(id, tx) {
    return tx.admissionDocument.delete({ where: { id } });
  },
  addHistory(data, tx) {
    return tx.admissionStatusHistory.create({ data });
  },
  history(admissionId) {
    return query((db) => db.admissionStatusHistory.findMany({
      where: { admissionId }, orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
      select: { fromStatus: true, toStatus: true, changedAt: true, remark: true },
    }));
  },
};
