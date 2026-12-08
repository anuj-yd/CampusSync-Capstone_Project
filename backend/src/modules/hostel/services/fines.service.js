import { AppError } from '../../../common/errors/AppError.js';
import {
  HOSTEL_AUDIT_ENTITIES,
  HOSTEL_ERROR_CODES,
  HOSTEL_EVENTS,
  HOSTEL_FEE_REF_TYPES,
  HOSTEL_FEE_TYPES,
  HOSTEL_FINE_STATUS,
} from '../constants/hostel.constants.js';
import {
  buildPaginatedResult,
  createHostelError,
  formatMoney,
  getBusinessDateIST,
  toUtcDateOnly,
  withTransactionRetry,
} from '../utils/hostel.utils.js';

function serializeFine(fine, liveDemand = null) {
  if (!fine) return null;
  const amount = formatMoney(fine.amount);
  const paidAmount = liveDemand ? formatMoney(liveDemand.paidAmount ?? 0) : null;
  const pendingAmount = liveDemand
    ? formatMoney(Math.max(0, Number(formatMoney(liveDemand.amount ?? amount)) - Number(paidAmount)))
    : null;

  return {
    ...fine,
    amount,
    paymentStatus: liveDemand ? liveDemand.status : null,
    paidAmount,
    pendingAmount,
    demandId: liveDemand?.id ?? liveDemand?.demandId ?? fine.demandId ?? null,
  };
}

function wrapFeesError(err, fallbackMessage) {
  if (err instanceof AppError) return err;
  if (err?.statusCode === 503 || err?.code === 'SERVICE_UNAVAILABLE') {
    return createHostelError(503, HOSTEL_ERROR_CODES.FEES_UNAVAILABLE, err.message || fallbackMessage);
  }
  if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
    return createHostelError(err.statusCode, err.code || 'FEES_ERROR', err.message || fallbackMessage);
  }
  return createHostelError(503, HOSTEL_ERROR_CODES.FEES_UNAVAILABLE, err?.message || fallbackMessage);
}

export function createFinesService({ repository, coreService, feesService, nowFn = () => new Date() }) {
  async function writeAudit(tx, actorUserId, action, entityId, before, after) {
    if (!coreService || typeof coreService.writeAuditLog !== 'function') return;
    await coreService.writeAuditLog(tx, {
      userId: actorUserId,
      action,
      entity: HOSTEL_AUDIT_ENTITIES.FINE,
      entityId: String(entityId),
      before,
      after,
    });
  }

  async function enrichFineWithLiveFeeStatus(fine) {
    if (!feesService || typeof feesService.getDemandByRef !== 'function') {
      return serializeFine(fine, null);
    }
    try {
      const demand = await feesService.getDemandByRef({
        studentId: fine.studentId,
        type: HOSTEL_FEE_TYPES.FINE,
        refType: HOSTEL_FEE_REF_TYPES.FINE,
        refId: fine.id,
      });
      return serializeFine(fine, demand);
    } catch {
      return serializeFine(fine, null);
    }
  }

  return {
    async imposeFine(allocationId, { amount, reason, dueDate }, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          const allocation = await repository.findAllocationById(allocationId, tx);
          if (!allocation) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
              `Hostel allocation ${allocationId} not found`
            );
          }

          await repository.lockStudentRow(tx, allocation.studentId);

          const imposedOn = getBusinessDateIST(nowFn());
          const formattedAmount = formatMoney(amount);

          const insertedFine = await repository.createFine(
            {
              studentId: allocation.studentId,
              allocationId: allocation.id,
              amount: formattedAmount,
              reason,
              imposedBy: actor.id,
              imposedOn: toUtcDateOnly(imposedOn),
              dueDate: toUtcDateOnly(dueDate),
              status: HOSTEL_FINE_STATUS.IMPOSED,
            },
            tx
          );

          let demand;
          try {
            demand = await feesService.createDemand(tx, {
              studentId: allocation.studentId,
              type: HOSTEL_FEE_TYPES.FINE,
              amount: formattedAmount,
              dueDate,
              mandatory: true,
              reason,
              refType: HOSTEL_FEE_REF_TYPES.FINE,
              refId: insertedFine.id,
              academicYearId: allocation.academicYearId,
              termId: null,
            });
          } catch (err) {
            throw wrapFeesError(err, 'Failed to create hostel fine demand in Fees');
          }

          const demandId = demand?.demandId ?? demand?.id ?? null;
          const updatedFine = demandId
            ? await repository.updateFine(insertedFine.id, { demandId }, tx)
            : insertedFine;

          const serialized = serializeFine(updatedFine, {
            id: demandId,
            status: demand?.status || 'PENDING',
            amount: formattedAmount,
            paidAmount: '0.00',
          });

          await writeAudit(tx, actor.id, 'IMPOSE_FINE', updatedFine.id, null, {
            fine: serialized,
            demandId,
          });

          return {
            fine: serialized,
            demandId,
            demand,
            event: {
              name: HOSTEL_EVENTS.FINE_IMPOSED,
              payload: {
                fineId: updatedFine.id,
                demandId,
                studentId: allocation.studentId,
                allocationId: allocation.id,
                amount: formattedAmount,
                reason,
              },
            },
          };
        })
      );
    },

    async cancelFine(fineId, { reason }, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          const existing = await repository.findFineById(fineId, tx);
          if (!existing) {
            throw createHostelError(404, HOSTEL_ERROR_CODES.FINE_NOT_FOUND, `Hostel fine ${fineId} not found`);
          }
          if (existing.status === HOSTEL_FINE_STATUS.CANCELLED) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.FINE_ALREADY_CANCELLED,
              `Hostel fine ${fineId} is already cancelled`
            );
          }

          await repository.lockStudentRow(tx, existing.studentId);

          let demand = null;
          try {
            if (typeof feesService.getDemandByRef === 'function') {
              demand = await feesService.getDemandByRef(
                {
                  studentId: existing.studentId,
                  type: HOSTEL_FEE_TYPES.FINE,
                  refType: HOSTEL_FEE_REF_TYPES.FINE,
                  refId: existing.id,
                },
                tx
              );
            }
          } catch (err) {
            throw wrapFeesError(err, 'Unable to verify hostel fine payment status in Fees');
          }

          if (demand && (demand.status === 'PAID' || demand.status === 'PARTIAL')) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.FINE_PAID_CANNOT_CANCEL,
              `Cannot cancel fine #${fineId} because its fee demand is already ${demand.status}`
            );
          }

          const demandId = demand?.id ?? demand?.demandId ?? existing.demandId;
          let cancelledDemand = null;
          if (demandId) {
            try {
              cancelledDemand = await feesService.cancelDemand(tx, {
                demandId,
                reason,
                actorUserId: actor.id,
              });
            } catch (err) {
              throw wrapFeesError(err, `Fees refused cancellation for fine #${fineId}`);
            }
          }

          const updated = await repository.updateFine(
            fineId,
            {
              status: HOSTEL_FINE_STATUS.CANCELLED,
              cancelledBy: actor.id,
              cancelReason: reason,
            },
            tx
          );

          const serialized = serializeFine(updated, {
            id: demandId,
            status: cancelledDemand?.status || 'CANCELLED',
            amount: formatMoney(updated.amount),
            paidAmount: '0.00',
          });

          await writeAudit(tx, actor.id, 'CANCEL_FINE', fineId, serializeFine(existing), serialized);

          return {
            fine: serialized,
            status: serialized.status,
            demandStatus: cancelledDemand?.status || 'CANCELLED',
            event: {
              name: HOSTEL_EVENTS.FINE_CANCELLED,
              payload: { fineId, studentId: existing.studentId, demandId, reason },
            },
          };
        })
      );
    },

    async listFines(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listFines({ ...filters, skip, limit });
      const enriched = await Promise.all(items.map(enrichFineWithLiveFeeStatus));
      return buildPaginatedResult(enriched, total, { page, limit });
    },

    async listOwnFines(filters = {}, actor) {
      const student = await coreService.getStudentByUserId(actor.id);
      if (!student) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
          'Enrolled student profile not found for current user'
        );
      }
      return this.listFines({ ...filters, studentId: student.id });
    },

    async getAllocationDues(allocationId) {
      const allocation = await repository.findAllocationById(allocationId);
      if (!allocation) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
          `Hostel allocation ${allocationId} not found`
        );
      }

      const feeRefId = allocation.feeRefId || allocation.id;
      const { items: fineRecords } = await repository.listFines({
        allocationId: allocation.id,
        skip: 0,
        limit: 100,
      });

      let roomDemand = null;
      let messDemand = null;
      let finesCleared = null;

      try {
        [roomDemand, messDemand, finesCleared] = await Promise.all([
          feesService.getDemandByRef({
            studentId: allocation.studentId,
            type: HOSTEL_FEE_TYPES.ROOM,
            refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
            refId: feeRefId,
          }),
          feesService.getDemandByRef({
            studentId: allocation.studentId,
            type: HOSTEL_FEE_TYPES.MESS,
            refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
            refId: feeRefId,
          }),
          typeof feesService.isTypeCleared === 'function'
            ? feesService.isTypeCleared(allocation.studentId, HOSTEL_FEE_TYPES.FINE)
            : null,
        ]);
      } catch (err) {
        throw wrapFeesError(err, 'Unable to fetch live hostel dues from Fees service');
      }

      const enrichedFines = await Promise.all(fineRecords.map(enrichFineWithLiveFeeStatus));

      const formatDemandSummary = (demand, type) => {
        if (!demand) return null;
        const amount = formatMoney(demand.amount);
        const paidAmount = formatMoney(demand.paidAmount ?? 0);
        const pendingAmount = formatMoney(Math.max(0, Number(amount) - Number(paidAmount)));
        return {
          demandId: demand.id ?? demand.demandId,
          type,
          status: demand.status,
          amount,
          paidAmount,
          pendingAmount,
          dueDate: demand.dueDate ?? null,
        };
      };

      const roomSummary = formatDemandSummary(roomDemand, HOSTEL_FEE_TYPES.ROOM);
      const messSummary = formatDemandSummary(messDemand, HOSTEL_FEE_TYPES.MESS);

      const activeItems = [
        roomSummary,
        messSummary,
        ...enrichedFines.filter((f) => f.status !== HOSTEL_FINE_STATUS.CANCELLED),
      ].filter(Boolean);

      const totals = activeItems.reduce(
        (acc, item) => {
          if (item.paymentStatus === 'CANCELLED' || item.status === 'CANCELLED') return acc;
          acc.billed += Number(item.amount || 0);
          acc.paid += Number(item.paidAmount || 0);
          acc.pending += Number(item.pendingAmount ?? item.amount ?? 0);
          return acc;
        },
        { billed: 0, paid: 0, pending: 0 }
      );

      return {
        allocationId: allocation.id,
        studentId: allocation.studentId,
        academicYearId: allocation.academicYearId,
        feeRefId,
        roomRent: roomSummary,
        messCharge: messSummary,
        fines: enrichedFines,
        hostelFinesCleared: finesCleared,
        totals: {
          billedAmount: formatMoney(totals.billed),
          paidAmount: formatMoney(totals.paid),
          pendingAmount: formatMoney(totals.pending),
        },
      };
    },

    async getOwnHostelDues(actor) {
      const student = await coreService.getStudentByUserId(actor.id);
      if (!student) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
          'Enrolled student profile not found for current user'
        );
      }

      const activeAllocation = await repository.findActiveAllocationByStudent(student.id);
      if (activeAllocation) {
        return this.getAllocationDues(activeAllocation.id);
      }

      // Even after vacate, student can still view remaining fines & hostel dues
      const { items: fines } = await repository.listFines({
        studentId: student.id,
        skip: 0,
        limit: 100,
      });
      const enrichedFines = await Promise.all(fines.map(enrichFineWithLiveFeeStatus));
      return {
        allocationId: null,
        studentId: student.id,
        academicYearId: null,
        feeRefId: null,
        roomRent: null,
        messCharge: null,
        fines: enrichedFines,
        hostelFinesCleared:
          typeof feesService.isTypeCleared === 'function'
            ? await feesService.isTypeCleared(student.id, HOSTEL_FEE_TYPES.FINE).catch(() => null)
            : null,
        totals: {
          billedAmount: formatMoney(
            enrichedFines
              .filter((f) => f.status !== HOSTEL_FINE_STATUS.CANCELLED)
              .reduce((sum, f) => sum + Number(f.amount || 0), 0)
          ),
          paidAmount: formatMoney(
            enrichedFines.reduce((sum, f) => sum + Number(f.paidAmount || 0), 0)
          ),
          pendingAmount: formatMoney(
            enrichedFines
              .filter((f) => f.status !== HOSTEL_FINE_STATUS.CANCELLED)
              .reduce((sum, f) => sum + Number(f.pendingAmount ?? f.amount ?? 0), 0)
          ),
        },
      };
    },
  };
}
