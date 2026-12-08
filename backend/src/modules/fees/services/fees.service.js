import { getPrismaClient } from '../../../infrastructure/database/prisma.js';
import { coreService } from '../../core/index.js';
import { feesRepository } from '../repositories/fees.repository.js';
import { notFound, unprocessable } from '../../../common/errors/AppError.js';
import { parsePagination } from '../../../common/utils/pagination.js';

const TERM_SCOPED_TYPES = new Set(['TUITION', 'EXAM', 'PLACEMENT']);
const YEAR_ONLY_SCOPED_TYPES = new Set(['HOSTEL_ROOM', 'HOSTEL_MESS']);

function validateStructureScope(feeType, termId) {
  if (TERM_SCOPED_TYPES.has(feeType) && termId == null) {
    throw unprocessable(`${feeType} fee structures require a termId`);
  }
  if (YEAR_ONLY_SCOPED_TYPES.has(feeType) && termId != null) {
    throw unprocessable(`${feeType} fee structures are academic-year-scoped and must not have a termId`);
  }
}

async function runInTransaction(tx, fn) {
  if (tx) {
    return fn(tx);
  }
  const prisma = getPrismaClient();
  return prisma.$transaction((newTx) => fn(newTx));
}

export const feesService = {
  async createFeeStructure(data, tx) {
    const {
      courseId,
      academicYearId,
      termId = null,
      category,
      type,
      amount,
      mandatory = true,
      dueDate,
      actorUserId,
    } = data;

    validateStructureScope(type, termId);

    return runInTransaction(tx, async (dbTx) => {
      const created = await feesRepository.feeStructure.create(
        {
          courseId,
          academicYearId,
          termId,
          category,
          feeType: type,
          amount,
          mandatory,
          dueDate: new Date(`${dueDate}T00:00:00.000Z`),
        },
        dbTx
      );

      await coreService.writeAuditLog(dbTx, {
        userId: actorUserId,
        action: 'CREATE_FEE_STRUCTURE',
        entity: 'FeeStructure',
        entityId: String(created.id),
        before: null,
        after: created,
      });

      return created;
    });
  },

  async listFeeStructures(filters = {}, tx) {
    const { page, limit, skip } = parsePagination(filters);
    const where = {};

    if (filters.courseId !== undefined) where.courseId = filters.courseId;
    if (filters.academicYearId !== undefined) where.academicYearId = filters.academicYearId;
    if (filters.termId !== undefined) where.termId = filters.termId;
    if (filters.category !== undefined) where.category = filters.category;
    if (filters.type !== undefined) where.feeType = filters.type;
    if (filters.active !== undefined) where.active = filters.active;

    const [items, total] = await Promise.all([
      feesRepository.feeStructure.list({ ...where, skip, take: limit }, tx),
      feesRepository.feeStructure.count(where, tx),
    ]);
    return { items, page, limit, total };
  },

  async updateFeeStructure(id, data, tx) {
    return runInTransaction(tx, async (dbTx) => {
      const existing = await feesRepository.feeStructure.findById(id, dbTx);
      if (!existing) {
        throw notFound(`FeeStructure ${id} not found`);
      }

      const nextType = data.type ?? existing.feeType;
      const nextTermId = data.termId !== undefined ? data.termId : existing.termId;
      validateStructureScope(nextType, nextTermId);

      const updateData = {};
      if (data.termId !== undefined) updateData.termId = data.termId;
      if (data.category !== undefined) updateData.category = data.category;
      if (data.type !== undefined) updateData.feeType = data.type;
      if (data.amount !== undefined) updateData.amount = data.amount;
      if (data.mandatory !== undefined) updateData.mandatory = data.mandatory;
      if (data.dueDate !== undefined) updateData.dueDate = new Date(`${data.dueDate}T00:00:00.000Z`);
      if (data.active !== undefined) updateData.active = data.active;

      const updated = await feesRepository.feeStructure.update(id, updateData, dbTx);

      await coreService.writeAuditLog(dbTx, {
        userId: data.actorUserId,
        action: 'UPDATE_FEE_STRUCTURE',
        entity: 'FeeStructure',
        entityId: String(id),
        before: existing,
        after: updated,
      });

      return updated;
    });
  },

  async createDemand(_tx, _payload) {
    throw new Error('fees.createDemand not implemented in Phase 1 skeleton');
  },
  async cancelDemand(_tx, _payload) {
    throw new Error('fees.cancelDemand not implemented in Phase 1 skeleton');
  },
  async generateDemands(_tx, _payload) {
    throw new Error('fees.generateDemands not implemented in Phase 1 skeleton');
  },
  async getDemandByRef(_params, _tx) {
    throw new Error('fees.getDemandByRef not implemented in Phase 1 skeleton');
  },
  async previewFees(_params) {
    throw new Error('fees.previewFees not implemented in Phase 1 skeleton');
  },
  async getBalance(_studentId) {
    throw new Error('fees.getBalance not implemented in Phase 1 skeleton');
  },
  async getStatement(_studentId) {
    throw new Error('fees.getStatement not implemented in Phase 1 skeleton');
  },
  async isTypeCleared(_studentId, _type, _scope, _tx) {
    throw new Error('fees.isTypeCleared not implemented in Phase 1 skeleton');
  },
  async checkEligibility(_studentId, _purpose, _scope, _tx) {
    throw new Error('fees.checkEligibility not implemented in Phase 1 skeleton');
  },
};
