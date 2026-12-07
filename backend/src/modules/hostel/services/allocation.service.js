import { AppError } from '../../../common/errors/AppError.js';
import {
  HOSTEL_ALLOCATION_STATUS,
  HOSTEL_AUDIT_ENTITIES,
  HOSTEL_BED_STATUS,
  HOSTEL_ELIGIBILITY_PURPOSE,
  HOSTEL_ERROR_CODES,
  HOSTEL_EVENTS,
  HOSTEL_FEE_REF_TYPES,
  HOSTEL_FEE_TYPES,
  HOSTEL_REQUEST_KIND,
  HOSTEL_REQUEST_STATUS,
  HOSTEL_ROOM_STATUS,
} from '../constants/hostel.constants.js';
import {
  addDaysToDateString,
  buildPaginatedResult,
  createHostelError,
  formatMoney,
  getBusinessDateIST,
  isSameMoney,
  isUniqueConstraintError,
  normalizeStudentGender,
  parsePositiveIntSetting,
  toUtcDateOnly,
  withTransactionRetry,
} from '../utils/hostel.utils.js';

function serializeAllocation(allocation) {
  if (!allocation) return null;
  const roomType = allocation.bed?.room?.roomType;
  return {
    ...allocation,
    annualRentSnapshot:
      allocation.annualRentSnapshot !== null && allocation.annualRentSnapshot !== undefined
        ? formatMoney(allocation.annualRentSnapshot)
        : roomType
          ? formatMoney(roomType.annualRent)
          : null,
    annualMessSnapshot:
      allocation.annualMessSnapshot !== null && allocation.annualMessSnapshot !== undefined
        ? formatMoney(allocation.annualMessSnapshot)
        : roomType
          ? formatMoney(roomType.annualMessCharge)
          : null,
    bed: allocation.bed
      ? {
          ...allocation.bed,
          room: allocation.bed.room
            ? {
                ...allocation.bed.room,
                roomType: roomType
                  ? {
                      ...roomType,
                      annualRent: formatMoney(roomType.annualRent),
                      annualMessCharge: formatMoney(roomType.annualMessCharge),
                    }
                  : undefined,
              }
            : undefined,
        }
      : undefined,
  };
}

function wrapFeesCallError(err, fallbackMessage) {
  if (err instanceof AppError) {
    return err;
  }
  if (err?.statusCode === 503 || err?.code === 'SERVICE_UNAVAILABLE') {
    return createHostelError(503, HOSTEL_ERROR_CODES.FEES_UNAVAILABLE, err.message || fallbackMessage);
  }
  if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
    return createHostelError(err.statusCode, err.code || 'FEES_ERROR', err.message || fallbackMessage);
  }
  return createHostelError(503, HOSTEL_ERROR_CODES.FEES_UNAVAILABLE, err?.message || fallbackMessage);
}

export function createAllocationService({ repository, coreService, feesService, nowFn = () => new Date() }) {
  async function writeAudit(tx, actorUserId, action, entityId, before, after) {
    if (!coreService || typeof coreService.writeAuditLog !== 'function') return;
    await coreService.writeAuditLog(tx, {
      userId: actorUserId,
      action,
      entity: HOSTEL_AUDIT_ENTITIES.ALLOCATION,
      entityId: String(entityId),
      before,
      after,
    });
  }

  async function fetchStudent(studentId, tx) {
    try {
      const student = await coreService.getStudent(studentId, tx);
      if (!student) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
          `Student ${studentId} not found`
        );
      }
      return student;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw createHostelError(
        503,
        HOSTEL_ERROR_CODES.CORE_UNAVAILABLE,
        err?.message || 'Core student service is unavailable'
      );
    }
  }

  async function assertTuitionEligible(student, academicYearId, tx) {
    let eligibility;
    try {
      eligibility = await feesService.checkEligibility(
        student.id,
        HOSTEL_ELIGIBILITY_PURPOSE,
        {
          academicYearId,
          termId: student.termId ?? null,
        },
        tx
      );
    } catch (err) {
      throw wrapFeesCallError(err, 'Fees eligibility service is unavailable');
    }

    if (!eligibility || eligibility.eligible !== true) {
      throw createHostelError(
        422,
        HOSTEL_ERROR_CODES.TUITION_ELIGIBILITY_FAILED,
        eligibility?.reason || 'Student is not eligible for hostel allocation due to pending tuition dues',
        {
          reasonCode: eligibility?.reasonCode || 'TUITION_NOT_CLEARED',
          reason: eligibility?.reason || null,
          requiredAmount: eligibility?.requiredAmount ? formatMoney(eligibility.requiredAmount) : null,
          paidAmount: eligibility?.paidAmount ? formatMoney(eligibility.paidAmount) : null,
          pendingAmount: eligibility?.pendingAmount ? formatMoney(eligibility.pendingAmount) : null,
        }
      );
    }
    return eligibility;
  }

  async function createAnnualHostelDemands(tx, { student, allocationId, academicYearId, roomType, dueDate }) {
    const annualRent = formatMoney(roomType.annualRent);
    const annualMessCharge = formatMoney(roomType.annualMessCharge);

    try {
      const roomDemand = await feesService.createDemand(tx, {
        studentId: student.id,
        type: HOSTEL_FEE_TYPES.ROOM,
        amount: annualRent,
        dueDate,
        mandatory: true,
        reason: `Annual hostel room rent (${roomType.name})`,
        refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
        refId: allocationId,
        academicYearId,
        termId: student.termId ?? null,
      });

      const messDemand = await feesService.createDemand(tx, {
        studentId: student.id,
        type: HOSTEL_FEE_TYPES.MESS,
        amount: annualMessCharge,
        dueDate,
        mandatory: true,
        reason: `Annual hostel mess charge (${roomType.name})`,
        refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
        refId: allocationId,
        academicYearId,
        termId: student.termId ?? null,
      });

      return { room: roomDemand, mess: messDemand };
    } catch (err) {
      throw wrapFeesCallError(err, 'Failed to create hostel fee demands');
    }
  }

  async function fetchLiveOutstandingDues(studentId, feeRefId) {
    if (!feesService) return { available: false, items: [] };
    try {
      const [roomDemand, messDemand, hostelFinesCleared] = await Promise.all([
        typeof feesService.getDemandByRef === 'function'
          ? feesService.getDemandByRef({
              studentId,
              type: HOSTEL_FEE_TYPES.ROOM,
              refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
              refId: feeRefId,
            })
          : null,
        typeof feesService.getDemandByRef === 'function'
          ? feesService.getDemandByRef({
              studentId,
              type: HOSTEL_FEE_TYPES.MESS,
              refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
              refId: feeRefId,
            })
          : null,
        typeof feesService.isTypeCleared === 'function'
          ? feesService.isTypeCleared(studentId, HOSTEL_FEE_TYPES.FINE)
          : null,
      ]);

      const demands = [roomDemand, messDemand].filter(Boolean).map((d) => ({
        demandId: d.id ?? d.demandId,
        type: d.feeType ?? d.type,
        status: d.status,
        amount: formatMoney(d.amount),
        paidAmount: formatMoney(d.paidAmount ?? 0),
        pendingAmount: formatMoney(
          Math.max(0, Number(formatMoney(d.amount)) - Number(formatMoney(d.paidAmount ?? 0)))
        ),
      }));

      const hasUnpaidRoomOrMess = demands.some((d) => d.status === 'PENDING' || d.status === 'PARTIAL');
      return {
        available: true,
        hasOutstandingDues: hasUnpaidRoomOrMess || hostelFinesCleared === false,
        hostelFinesCleared,
        demands,
      };
    } catch {
      return { available: false, hasOutstandingDues: null, demands: [] };
    }
  }

  return {
    async listAllocations(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listAllocations({ ...filters, skip, limit });
      return buildPaginatedResult(items.map(serializeAllocation), total, { page, limit });
    },

    async getAllocationById(id) {
      const allocation = await repository.findAllocationById(id);
      if (!allocation) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
          `Hostel allocation ${id} not found`
        );
      }
      const feeRefId = allocation.feeRefId || allocation.id;
      const dues = await fetchLiveOutstandingDues(allocation.studentId, feeRefId);
      return {
        ...serializeAllocation(allocation),
        dues,
      };
    },

    // Public cross-module read contract: hostel.getAllocation(studentId)
    async getAllocationForStudent(studentId) {
      const allocation = await repository.findActiveAllocationByStudent(studentId);
      if (!allocation) return null;
      const serialized = serializeAllocation(allocation);
      const feeRefId = allocation.feeRefId || allocation.id;
      const dues = await fetchLiveOutstandingDues(studentId, feeRefId);
      return {
        ...serialized,
        dues,
      };
    },

    async getOwnAllocation(actor) {
      const student = await coreService.getStudentByUserId(actor.id);
      if (!student) {
        throw createHostelError(
          404,
          HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
          'Enrolled student profile not found for current user'
        );
      }
      return this.getAllocationForStudent(student.id);
    },

    async allocateBed({ studentId, bedId, academicYearId, requestId }, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          // 1. Consistent lock ordering: student first, then affected bed in ascending ID order
          await repository.lockStudentRow(tx, studentId);
          await repository.lockBedRows(tx, [bedId]);

          // 2. Verify active student under lock
          const student = await fetchStudent(studentId, tx);
          if (student.status !== 'ACTIVE') {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.STUDENT_INACTIVE,
              `Cannot allocate hostel bed to student with status "${student.status}"`
            );
          }

          // 3. Re-verify inventory under lock
          const bed = await repository.findBedById(bedId, tx);
          if (!bed) {
            throw createHostelError(404, HOSTEL_ERROR_CODES.BED_NOT_FOUND, `Bed ${bedId} not found`);
          }
          if (!bed.room?.block?.active) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.BLOCK_INACTIVE,
              `Block "${bed.room?.block?.code || ''}" is inactive`
            );
          }
          if (bed.room.status !== HOSTEL_ROOM_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_UNAVAILABLE,
              `Room "${bed.room.roomNo}" is currently ${bed.room.status} and cannot be allocated`
            );
          }
          if (bed.status !== HOSTEL_BED_STATUS.AVAILABLE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BED_UNAVAILABLE,
              `Bed #${bed.bedNo} in room "${bed.room.roomNo}" is currently ${bed.status}`
            );
          }

          // 4. Gender policy check
          const studentGender = normalizeStudentGender(student.gender);
          if (!studentGender || bed.room.block.genderType !== studentGender) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.GENDER_POLICY_MISMATCH,
              `Student gender (${student.gender}) does not match block "${bed.room.block.code}" (${bed.room.block.genderType})`
            );
          }

          // 5. Enforce one active allocation per student and bed, and prevent duplicate annual billing
          const existingStudentAlloc = await repository.findActiveAllocationByStudent(studentId, tx);
          if (existingStudentAlloc) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.STUDENT_ALREADY_ALLOCATED,
              `Student ${studentId} already has active allocation #${existingStudentAlloc.id}`
            );
          }

          const existingBedAlloc = await repository.findActiveAllocationByBed(bedId, tx);
          if (existingBedAlloc) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BED_UNAVAILABLE,
              `Bed ${bedId} is already assigned to active allocation #${existingBedAlloc.id}`
            );
          }

          const existingYearAlloc = await repository.findAllocationByStudentAndYear(
            studentId,
            academicYearId,
            tx
          );
          if (existingYearAlloc) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.DUPLICATE_YEAR_ALLOCATION,
              `Student ${studentId} already has an allocation for academic year ${academicYearId}`
            );
          }

          // 6. Optional request validation
          let pendingRequest = null;
          if (requestId) {
            pendingRequest = await repository.findRequestById(requestId, tx);
            if (!pendingRequest) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.REQUEST_NOT_FOUND,
                `Hostel request ${requestId} not found`
              );
            }
            if (pendingRequest.status !== HOSTEL_REQUEST_STATUS.PENDING) {
              throw createHostelError(
                409,
                HOSTEL_ERROR_CODES.REQUEST_NOT_PENDING,
                `Request ${requestId} is already ${pendingRequest.status}`
              );
            }
            if (pendingRequest.kind !== HOSTEL_REQUEST_KIND.ALLOCATION) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.REQUEST_KIND_MISMATCH,
                `Request ${requestId} has kind "${pendingRequest.kind}", expected ALLOCATION`
              );
            }
            if (pendingRequest.studentId !== studentId) {
              throw createHostelError(
                422,
                'HOSTEL_REQUEST_STUDENT_MISMATCH',
                `Request ${requestId} does not belong to student ${studentId}`
              );
            }
          }

          // 7. Check tuition clearance INSIDE allocation transaction under lock
          await assertTuitionEligible(student, academicYearId, tx);

          // 8. Insert allocation with snapshot rates, set feeRefId = id, and mark bed OCCUPIED
          const roomType = bed.room.roomType;
          const businessDate = getBusinessDateIST(nowFn());
          const dueDaysSetting = await repository.getSetting('HOSTEL_FEE_DUE_DAYS', tx);
          const dueDays = parsePositiveIntSetting(dueDaysSetting?.value, 15);
          const dueDate = addDaysToDateString(businessDate, dueDays);

          let createdAllocation;
          try {
            const inserted = await repository.createAllocation(
              {
                studentId,
                bedId,
                academicYearId,
                status: HOSTEL_ALLOCATION_STATUS.ACTIVE,
                allocatedOn: toUtcDateOnly(businessDate),
                allocatedBy: actor.id,
                requestId: requestId ?? null,
                annualRentSnapshot: formatMoney(roomType.annualRent),
                annualMessSnapshot: formatMoney(roomType.annualMessCharge),
              },
              tx
            );

            createdAllocation = await repository.updateAllocation(
              inserted.id,
              { feeRefId: inserted.id },
              tx
            );

            await repository.updateBed(
              bedId,
              { status: HOSTEL_BED_STATUS.OCCUPIED, blockReason: null },
              tx
            );
          } catch (err) {
            if (isUniqueConstraintError(err)) {
              throw createHostelError(
                409,
                HOSTEL_ERROR_CODES.BED_UNAVAILABLE,
                'Concurrent allocation conflict: student or bed is already allocated'
              );
            }
            throw err;
          }

          // 9. Create HOSTEL_ROOM and HOSTEL_MESS demands in the SAME transaction
          //    If either demand creation fails, the entire transaction rolls back cleanly.
          const demands = await createAnnualHostelDemands(tx, {
            student,
            allocationId: createdAllocation.id,
            academicYearId,
            roomType,
            dueDate,
          });

          // 10. Mark source request ALLOCATED if applicable
          if (pendingRequest) {
            await repository.updateRequest(
              pendingRequest.id,
              {
                status: HOSTEL_REQUEST_STATUS.ALLOCATED,
                newAllocationId: createdAllocation.id,
                decidedBy: actor.id,
                decidedAt: nowFn(),
              },
              tx
            );
          }

          const serialized = serializeAllocation(createdAllocation);
          await writeAudit(tx, actor.id, 'ALLOCATE_BED', createdAllocation.id, null, {
            allocation: serialized,
            demands,
          });

          return {
            allocation: serialized,
            demands,
            event: {
              name: HOSTEL_EVENTS.ALLOCATED,
              payload: {
                allocationId: createdAllocation.id,
                studentId,
                bedId,
                academicYearId,
              },
            },
          };
        })
      );
    },

    async transferAllocation(allocationId, { bedId: targetBedId, reason, requestId }, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          const preCheck = await repository.findAllocationById(allocationId, tx);
          if (!preCheck) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
              `Allocation ${allocationId} not found`
            );
          }
          if (preCheck.bedId === targetBedId) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.TRANSFER_SAME_BED,
              'Target bed must be different from the currently allocated bed'
            );
          }

          // 1. Lock student first, then BOTH beds in strictly ascending ID order
          await repository.lockStudentRow(tx, preCheck.studentId);
          await repository.lockBedRows(tx, [preCheck.bedId, targetBedId]);

          // 2. Re-read under lock
          const current = await repository.findAllocationById(allocationId, tx);
          if (!current || current.status !== HOSTEL_ALLOCATION_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_ACTIVE,
              `Allocation ${allocationId} is not ACTIVE and cannot be transferred`
            );
          }

          const student = await fetchStudent(current.studentId, tx);
          if (student.status !== 'ACTIVE') {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.STUDENT_INACTIVE,
              `Cannot transfer room for student with status "${student.status}"`
            );
          }

          const targetBed = await repository.findBedById(targetBedId, tx);
          if (!targetBed) {
            throw createHostelError(404, HOSTEL_ERROR_CODES.BED_NOT_FOUND, `Target bed ${targetBedId} not found`);
          }
          if (!targetBed.room?.block?.active) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.BLOCK_INACTIVE,
              `Target block "${targetBed.room?.block?.code || ''}" is inactive`
            );
          }
          if (targetBed.room.status !== HOSTEL_ROOM_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_UNAVAILABLE,
              `Target room "${targetBed.room.roomNo}" is ${targetBed.room.status}`
            );
          }
          if (targetBed.status !== HOSTEL_BED_STATUS.AVAILABLE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BED_UNAVAILABLE,
              `Target bed #${targetBed.bedNo} is currently ${targetBed.status}`
            );
          }

          const existingTargetAlloc = await repository.findActiveAllocationByBed(targetBedId, tx);
          if (existingTargetAlloc) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BED_UNAVAILABLE,
              `Target bed ${targetBedId} already has an active allocation`
            );
          }

          // 3. Gender policy check
          const studentGender = normalizeStudentGender(student.gender);
          if (!studentGender || targetBed.room.block.genderType !== studentGender) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.GENDER_POLICY_MISMATCH,
              `Target block "${targetBed.room.block.code}" (${targetBed.room.block.genderType}) does not match student gender`
            );
          }

          // 4. v1 Same-price room type rule: never cancel/recreate annual charges on transfer
          const currentRent = current.annualRentSnapshot ?? current.bed?.room?.roomType?.annualRent;
          const currentMess = current.annualMessSnapshot ?? current.bed?.room?.roomType?.annualMessCharge;
          const targetRoomType = targetBed.room.roomType;
          if (
            !isSameMoney(currentRent, targetRoomType.annualRent) ||
            !isSameMoney(currentMess, targetRoomType.annualMessCharge)
          ) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.TRANSFER_PRICE_MISMATCH,
              'Transfer is restricted to same-price room types in v1 (annual rent and mess charge must match)'
            );
          }

          // 5. Optional CHANGE_ROOM request check
          let changeRequest = null;
          if (requestId) {
            changeRequest = await repository.findRequestById(requestId, tx);
            if (!changeRequest) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.REQUEST_NOT_FOUND,
                `Change request ${requestId} not found`
              );
            }
            if (changeRequest.status !== HOSTEL_REQUEST_STATUS.PENDING) {
              throw createHostelError(
                409,
                HOSTEL_ERROR_CODES.REQUEST_NOT_PENDING,
                `Change request ${requestId} is already ${changeRequest.status}`
              );
            }
            if (changeRequest.kind !== HOSTEL_REQUEST_KIND.CHANGE_ROOM) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.REQUEST_KIND_MISMATCH,
                `Request ${requestId} is not a CHANGE_ROOM request`
              );
            }
          }

          // 6. Close old allocation, release old bed, open new allocation preserving feeRefId, occupy new bed
          const businessDate = getBusinessDateIST(nowFn());
          const preservedFeeRefId = current.feeRefId || current.id;

          const closedOld = await repository.updateAllocation(
            current.id,
            {
              status: HOSTEL_ALLOCATION_STATUS.TRANSFERRED,
              vacatedOn: toUtcDateOnly(businessDate),
              vacatedBy: actor.id,
              vacateReason: reason,
            },
            tx
          );

          await repository.updateBed(
            current.bedId,
            { status: HOSTEL_BED_STATUS.AVAILABLE, blockReason: null },
            tx
          );

          const openedNew = await repository.createAllocation(
            {
              studentId: current.studentId,
              bedId: targetBedId,
              academicYearId: current.academicYearId,
              status: HOSTEL_ALLOCATION_STATUS.ACTIVE,
              allocatedOn: toUtcDateOnly(businessDate),
              allocatedBy: actor.id,
              requestId: requestId ?? null,
              previousAllocationId: current.id,
              feeRefId: preservedFeeRefId,
              annualRentSnapshot: formatMoney(currentRent),
              annualMessSnapshot: formatMoney(currentMess),
            },
            tx
          );

          await repository.updateBed(
            targetBedId,
            { status: HOSTEL_BED_STATUS.OCCUPIED, blockReason: null },
            tx
          );

          if (changeRequest) {
            await repository.updateRequest(
              changeRequest.id,
              {
                status: HOSTEL_REQUEST_STATUS.APPROVED,
                newAllocationId: openedNew.id,
                decidedBy: actor.id,
                decisionReason: reason,
                decidedAt: nowFn(),
              },
              tx
            );
          }

          const serializedOld = serializeAllocation(closedOld);
          const serializedNew = serializeAllocation(openedNew);
          await writeAudit(tx, actor.id, 'TRANSFER_ALLOCATION', openedNew.id, serializedOld, serializedNew);

          return {
            previousAllocation: serializedOld,
            allocation: serializedNew,
            billingReferencePreserved: preservedFeeRefId,
            event: {
              name: HOSTEL_EVENTS.ROOM_CHANGED,
              payload: {
                previousAllocationId: current.id,
                newAllocationId: openedNew.id,
                studentId: current.studentId,
                fromBedId: current.bedId,
                toBedId: targetBedId,
                reason,
              },
            },
          };
        })
      );
    },

    async vacateAllocation(
      allocationId,
      {
        reason,
        vacatedOn,
        markBedBlocked = false,
        blockReason = null,
        cancelErroneousCharges = false,
        requestId = null,
      },
      actor
    ) {
      const txResult = await withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          const preCheck = await repository.findAllocationById(allocationId, tx);
          if (!preCheck) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
              `Allocation ${allocationId} not found`
            );
          }

          await repository.lockStudentRow(tx, preCheck.studentId);
          await repository.lockBedRows(tx, [preCheck.bedId]);

          const current = await repository.findAllocationById(allocationId, tx);
          if (!current || current.status !== HOSTEL_ALLOCATION_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ALLOCATION_ALREADY_CLOSED,
              `Allocation ${allocationId} is already ${current?.status || 'closed'} and cannot be vacated again`
            );
          }

          // Optional VACATE request check
          let vacateRequest = null;
          if (requestId) {
            vacateRequest = await repository.findRequestById(requestId, tx);
            if (!vacateRequest) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.REQUEST_NOT_FOUND,
                `Vacate request ${requestId} not found`
              );
            }
            if (vacateRequest.status !== HOSTEL_REQUEST_STATUS.PENDING) {
              throw createHostelError(
                409,
                HOSTEL_ERROR_CODES.REQUEST_NOT_PENDING,
                `Vacate request ${requestId} is already ${vacateRequest.status}`
              );
            }
            if (vacateRequest.kind !== HOSTEL_REQUEST_KIND.VACATE) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.REQUEST_KIND_MISMATCH,
                `Request ${requestId} is not a VACATE request`
              );
            }
          }

          // Revision 0.3: Cancel ONLY erroneous unpaid charges with no reservation through Fees
          // when explicitly requested. Vacate releases bed even with outstanding dues; no auto refund.
          const cancelledDemands = [];
          const feeRefId = current.feeRefId || current.id;
          if (cancelErroneousCharges) {
            for (const feeType of [HOSTEL_FEE_TYPES.ROOM, HOSTEL_FEE_TYPES.MESS]) {
              let demand;
              try {
                demand = await feesService.getDemandByRef(
                  {
                    studentId: current.studentId,
                    type: feeType,
                    refType: HOSTEL_FEE_REF_TYPES.ALLOCATION,
                    refId: feeRefId,
                  },
                  tx
                );
              } catch (err) {
                throw wrapFeesCallError(err, 'Failed to inspect hostel demands in Fees');
              }

              if (demand && demand.status !== 'CANCELLED') {
                try {
                  const cancelled = await feesService.cancelDemand(tx, {
                    demandId: demand.id ?? demand.demandId,
                    reason: `Erroneous charge cancelled on hostel vacate: ${reason}`,
                    actorUserId: actor.id,
                  });
                  cancelledDemands.push(cancelled);
                } catch (err) {
                  throw wrapFeesCallError(err, `Failed to cancel ${feeType} demand in Fees`);
                }
              }
            }
          }

          const effectiveVacateDate = vacatedOn || getBusinessDateIST(nowFn());
          const closedAllocation = await repository.updateAllocation(
            current.id,
            {
              status: HOSTEL_ALLOCATION_STATUS.VACATED,
              vacatedOn: toUtcDateOnly(effectiveVacateDate),
              vacatedBy: actor.id,
              vacateReason: reason,
            },
            tx
          );

          const nextBedStatus = markBedBlocked ? HOSTEL_BED_STATUS.BLOCKED : HOSTEL_BED_STATUS.AVAILABLE;
          await repository.updateBed(
            current.bedId,
            {
              status: nextBedStatus,
              blockReason: markBedBlocked ? blockReason : null,
            },
            tx
          );

          if (vacateRequest) {
            await repository.updateRequest(
              vacateRequest.id,
              {
                status: HOSTEL_REQUEST_STATUS.APPROVED,
                decidedBy: actor.id,
                decisionReason: reason,
                decidedAt: nowFn(),
              },
              tx
            );
          }

          // Revision 0.3: Close pending requests on vacate
          const closedPending = await repository.closePendingRequestsOnVacate(
            {
              studentId: current.studentId,
              allocationId: current.id,
              decidedBy: actor.id,
              reason: `Auto-closed because allocation #${current.id} was vacated`,
              excludeRequestId: vacateRequest?.id ?? null,
            },
            tx
          );

          const serializedBefore = serializeAllocation(current);
          const serializedAfter = serializeAllocation(closedAllocation);
          await writeAudit(tx, actor.id, 'VACATE_ALLOCATION', current.id, serializedBefore, {
            allocation: serializedAfter,
            bedStatus: nextBedStatus,
            cancelledDemands,
            closedPendingRequestsCount: closedPending?.count ?? 0,
          });

          return {
            allocation: serializedAfter,
            bedReleasedTo: nextBedStatus,
            cancelledDemands,
            closedPendingRequestsCount: closedPending?.count ?? 0,
            feeRefId,
            studentId: current.studentId,
            bedId: current.bedId,
          };
        })
      );

      // Read live outstanding dues from Fees so Warden sees remaining payable dues after vacate
      const outstandingDues = await fetchLiveOutstandingDues(txResult.studentId, txResult.feeRefId);

      return {
        allocation: txResult.allocation,
        bedReleasedTo: txResult.bedReleasedTo,
        cancelledDemands: txResult.cancelledDemands,
        closedPendingRequestsCount: txResult.closedPendingRequestsCount,
        outstandingDues,
        event: {
          name: HOSTEL_EVENTS.VACATED,
          payload: {
            allocationId: txResult.allocation.id,
            studentId: txResult.studentId,
            bedId: txResult.bedId,
            reason,
          },
        },
      };
    },

    async renewAllocation(allocationId, { academicYearId: nextAcademicYearId }, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          const preCheck = await repository.findAllocationById(allocationId, tx);
          if (!preCheck) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
              `Allocation ${allocationId} not found`
            );
          }

          await repository.lockStudentRow(tx, preCheck.studentId);
          await repository.lockBedRows(tx, [preCheck.bedId]);

          const current = await repository.findAllocationById(allocationId, tx);
          if (!current || current.status !== HOSTEL_ALLOCATION_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_ACTIVE,
              `Allocation ${allocationId} is not ACTIVE and cannot be renewed`
            );
          }

          if (current.academicYearId === nextAcademicYearId) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.DUPLICATE_YEAR_ALLOCATION,
              `Allocation ${allocationId} is already active for academic year ${nextAcademicYearId}`
            );
          }

          const existingTargetYear = await repository.findAllocationByStudentAndYear(
            current.studentId,
            nextAcademicYearId,
            tx
          );
          if (existingTargetYear) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.DUPLICATE_YEAR_ALLOCATION,
              `Student ${current.studentId} already has an allocation for academic year ${nextAcademicYearId}`
            );
          }

          const student = await fetchStudent(current.studentId, tx);
          if (student.status !== 'ACTIVE') {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.STUDENT_INACTIVE,
              `Inactive student ("${student.status}") cannot renew hostel allocation; vacate instead`
            );
          }

          const bed = await repository.findBedById(current.bedId, tx);
          if (!bed?.room?.block?.active || bed.room.status !== HOSTEL_ROOM_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_UNAVAILABLE,
              'Current room or block is no longer active for renewal'
            );
          }

          // Check tuition clearance for the NEW academic year under lock
          await assertTuitionEligible(student, nextAcademicYearId, tx);

          const businessDate = getBusinessDateIST(nowFn());
          const dueDaysSetting = await repository.getSetting('HOSTEL_FEE_DUE_DAYS', tx);
          const dueDays = parsePositiveIntSetting(dueDaysSetting?.value, 15);
          const dueDate = addDaysToDateString(businessDate, dueDays);
          const roomType = bed.room.roomType;

          // Close previous year allocation and open new academic year allocation on the same bed
          const closedPrev = await repository.updateAllocation(
            current.id,
            {
              status: HOSTEL_ALLOCATION_STATUS.TRANSFERRED,
              vacatedOn: toUtcDateOnly(businessDate),
              vacatedBy: actor.id,
              vacateReason: `Renewed for academic year ${nextAcademicYearId}`,
            },
            tx
          );

          const inserted = await repository.createAllocation(
            {
              studentId: current.studentId,
              bedId: current.bedId,
              academicYearId: nextAcademicYearId,
              status: HOSTEL_ALLOCATION_STATUS.ACTIVE,
              allocatedOn: toUtcDateOnly(businessDate),
              allocatedBy: actor.id,
              previousAllocationId: current.id,
              annualRentSnapshot: formatMoney(roomType.annualRent),
              annualMessSnapshot: formatMoney(roomType.annualMessCharge),
            },
            tx
          );

          const renewedAllocation = await repository.updateAllocation(
            inserted.id,
            { feeRefId: inserted.id },
            tx
          );

          // Renewal creates new year HOSTEL_ROOM and HOSTEL_MESS charges in the same tx
          const demands = await createAnnualHostelDemands(tx, {
            student,
            allocationId: renewedAllocation.id,
            academicYearId: nextAcademicYearId,
            roomType,
            dueDate,
          });

          const serializedPrev = serializeAllocation(closedPrev);
          const serializedNew = serializeAllocation(renewedAllocation);
          await writeAudit(tx, actor.id, 'RENEW_ALLOCATION', renewedAllocation.id, serializedPrev, {
            allocation: serializedNew,
            demands,
          });

          return {
            previousAllocation: serializedPrev,
            allocation: serializedNew,
            demands,
            event: {
              name: HOSTEL_EVENTS.ALLOCATION_RENEWED,
              payload: {
                previousAllocationId: current.id,
                newAllocationId: renewedAllocation.id,
                studentId: current.studentId,
                bedId: current.bedId,
                academicYearId: nextAcademicYearId,
              },
            },
          };
        })
      );
    },
  };
}
