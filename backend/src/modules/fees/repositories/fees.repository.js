import { getPrismaClient } from '../../../infrastructure/database/prisma.js';

function getDb(tx) {
  return tx ?? getPrismaClient();
}

export const feesRepository = {
  feeStructure: {
    create(data, tx) {
      return getDb(tx).feeStructure.create({ data });
    },
    findById(id, tx) {
      return getDb(tx).feeStructure.findUnique({ where: { id } });
    },
    list(filters = {}, tx) {
      const { skip, take, ...where } = filters;
      return getDb(tx).feeStructure.findMany({
        where,
        skip,
        take,
        orderBy: { id: 'asc' },
      });
    },
    update(id, data, tx) {
      return getDb(tx).feeStructure.update({ where: { id }, data });
    },
    count(filters = {}, tx) {
      const { skip: _skip, take: _take, ...where } = filters;
      return getDb(tx).feeStructure.count({ where });
    },
  },

  feeDemand: {
    create(data, tx) {
      return getDb(tx).feeDemand.create({ data });
    },
    findById(id, tx) {
      return getDb(tx).feeDemand.findUnique({ where: { id } });
    },
    listByStudent(studentId, filters = {}, tx) {
      const { skip, take, ...rest } = filters;
      return getDb(tx).feeDemand.findMany({
        where: { ...rest, studentId },
        skip,
        take,
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      });
    },
  },

  payment: {
    create(data, tx) {
      return getDb(tx).payment.create({ data });
    },
    findById(id, tx) {
      return getDb(tx).payment.findUnique({ where: { id } });
    },
    findByIdempotencyKey(idempotencyKey, tx) {
      return getDb(tx).payment.findUnique({ where: { idempotencyKey } });
    },
  },

  paymentAllocation: {
    create(data, tx) {
      return getDb(tx).paymentAllocation.create({ data });
    },
    listByPayment(paymentId, tx) {
      return getDb(tx).paymentAllocation.findMany({
        where: { paymentId },
        orderBy: { id: 'asc' },
      });
    },
  },

  receipt: {
    create(data, tx) {
      return getDb(tx).receipt.create({ data });
    },
    findByPaymentId(paymentId, tx) {
      return getDb(tx).receipt.findUnique({ where: { paymentId } });
    },
  },

  feeWebhookEvent: {
    findByEventId(eventId, tx) {
      return getDb(tx).feeWebhookEvent.findUnique({ where: { eventId } });
    },
    create(data, tx) {
      return getDb(tx).feeWebhookEvent.create({ data });
    },
  },

  reconciliationCase: {
    create(data, tx) {
      return getDb(tx).reconciliationCase.create({ data });
    },
    findByPaymentId(paymentId, tx) {
      return getDb(tx).reconciliationCase.findUnique({ where: { paymentId } });
    },
  },

  feeSetting: {
    findByKey(key, tx) {
      return getDb(tx).feeSetting.findUnique({ where: { key } });
    },
    upsert(key, value, description, tx) {
      return getDb(tx).feeSetting.upsert({
        where: { key },
        update: { value, description },
        create: { key, value, description },
      });
    },
  },
};
