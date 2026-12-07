import {
  HOSTEL_ALLOCATION_STATUS,
  HOSTEL_AUDIT_ENTITIES,
  HOSTEL_ERROR_CODES,
  HOSTEL_EVENTS,
  HOSTEL_REQUEST_KIND,
  HOSTEL_REQUEST_STATUS,
} from '../constants/hostel.constants.js';
import {
  buildPaginatedResult,
  createHostelError,
  formatMoney,
  isSameMoney,
  isTruthySetting,
  isUniqueConstraintError,
  normalizeStudentGender,
} from '../utils/hostel.utils.js';

function serializeRequest(request) {
  if (!request) return null;
  return {
    ...request,
    preferredRoomType: request.preferredRoomType
      ? {
          ...request.preferredRoomType,
          annualRent: formatMoney(request.preferredRoomType.annualRent),
          annualMessCharge: formatMoney(request.preferredRoomType.annualMessCharge),
        }
      : request.preferredRoomType ?? null,
  };
}

export function createRequestService({ repository, coreService }) {
  async function writeAudit(tx, actorUserId, action, entityId, before, after) {
    if (!coreService || typeof coreService.writeAuditLog !== 'function') return;
    await coreService.writeAuditLog(tx, {
      userId: actorUserId,
      action,
      entity: HOSTEL_AUDIT_ENTITIES.REQUEST,
      entityId: String(entityId),
      before,
      after,
    });
  }

  async function resolveCurrentStudent(actor, tx) {
    const student = await coreService.getStudentByUserId(actor.id, tx);
    if (!student) {
      throw createHostelError(
        404,
        HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
        'Enrolled student profile not found for current user'
      );
    }
    return student;
  }

  return {
    async submitRequest(payload, actor) {
      const kind = payload.kind || HOSTEL_REQUEST_KIND.ALLOCATION;

      return repository.runInTransaction(async (tx) => {
        const student = await resolveCurrentStudent(actor, tx);
        await repository.lockStudentRow(tx, student.id);

        const studentGender = normalizeStudentGender(student.gender);
        let academicYearId = payload.academicYearId;
        let allocationId = payload.allocationId || null;

        if (kind === HOSTEL_REQUEST_KIND.ALLOCATION) {
          const openSetting = await repository.getSetting('HOSTEL_REQUESTS_OPEN', tx);
          if (!isTruthySetting(openSetting?.value, true)) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.REQUESTS_CLOSED,
              'Hostel allocation requests are currently closed'
            );
          }

          if (student.status !== 'ACTIVE') {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.STUDENT_INACTIVE,
              `Student status "${student.status}" is not eligible to request a hostel bed`
            );
          }

          const activeAllocation = await repository.findActiveAllocationByStudent(student.id, tx);
          if (activeAllocation) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.STUDENT_ALREADY_ALLOCATED,
              'Student already holds an active hostel allocation'
            );
          }

          if (payload.preferredRoomTypeId) {
            const roomType = await repository.findRoomTypeById(payload.preferredRoomTypeId, tx);
            if (!roomType) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.ROOM_TYPE_NOT_FOUND,
                `Room type ${payload.preferredRoomTypeId} not found`
              );
            }
            if (!roomType.active) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.ROOM_TYPE_INACTIVE,
                `Room type "${roomType.code}" is not active`
              );
            }
          }

          if (payload.preferredBlockId) {
            const block = await repository.findBlockById(payload.preferredBlockId, tx);
            if (!block) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.BLOCK_NOT_FOUND,
                `Block ${payload.preferredBlockId} not found`
              );
            }
            if (!block.active) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.BLOCK_INACTIVE,
                `Block "${block.code}" is not active`
              );
            }
            if (!studentGender || block.genderType !== studentGender) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.GENDER_POLICY_MISMATCH,
                `Block "${block.code}" (${block.genderType}) does not match student gender`
              );
            }
          }
        } else {
          // CHANGE_ROOM or VACATE request references an active allocation owned by the student
          const allocation = await repository.findAllocationById(allocationId, tx);
          if (!allocation) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_FOUND,
              `Allocation ${allocationId} not found`
            );
          }
          if (allocation.studentId !== student.id) {
            throw createHostelError(
              403,
              'FORBIDDEN',
              'You can only submit change or vacate requests for your own allocation'
            );
          }
          if (allocation.status !== HOSTEL_ALLOCATION_STATUS.ACTIVE) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ALLOCATION_NOT_ACTIVE,
              `Allocation ${allocation.id} is ${allocation.status} and cannot be changed or vacated`
            );
          }

          academicYearId = academicYearId || allocation.academicYearId;

          if (kind === HOSTEL_REQUEST_KIND.CHANGE_ROOM) {
            const changeSetting = await repository.getSetting('ROOM_CHANGE_ENABLED', tx);
            if (!isTruthySetting(changeSetting?.value, true)) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.ROOM_CHANGE_DISABLED,
                'Room change requests are currently disabled'
              );
            }
            if (student.status !== 'ACTIVE') {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.STUDENT_INACTIVE,
                `Student status "${student.status}" cannot request a room change`
              );
            }
            if (payload.preferredRoomTypeId) {
              const targetRoomType = await repository.findRoomTypeById(payload.preferredRoomTypeId, tx);
              if (!targetRoomType || !targetRoomType.active) {
                throw createHostelError(
                  422,
                  HOSTEL_ERROR_CODES.ROOM_TYPE_INACTIVE,
                  'Preferred room type is unavailable'
                );
              }
              const currentRoomType = allocation.bed?.room?.roomType;
              if (
                currentRoomType &&
                (!isSameMoney(targetRoomType.annualRent, currentRoomType.annualRent) ||
                  !isSameMoney(targetRoomType.annualMessCharge, currentRoomType.annualMessCharge))
              ) {
                throw createHostelError(
                  422,
                  HOSTEL_ERROR_CODES.TRANSFER_PRICE_MISMATCH,
                  'Room change in v1 is permitted only between room types with identical rent and mess rates'
                );
              }
            }
            if (payload.preferredBlockId) {
              const block = await repository.findBlockById(payload.preferredBlockId, tx);
              if (!block || !block.active) {
                throw createHostelError(422, HOSTEL_ERROR_CODES.BLOCK_INACTIVE, 'Preferred block is unavailable');
              }
              if (!studentGender || block.genderType !== studentGender) {
                throw createHostelError(
                  422,
                  HOSTEL_ERROR_CODES.GENDER_POLICY_MISMATCH,
                  `Block "${block.code}" does not match student gender policy`
                );
              }
            }
          }
        }

        const existingPending = await repository.findPendingRequest(
          { studentId: student.id, academicYearId, kind },
          tx
        );
        if (existingPending) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.REQUEST_DUPLICATE_PENDING,
            `A pending ${kind} request already exists for this academic year`
          );
        }

        let created;
        try {
          created = await repository.createRequest(
            {
              studentId: student.id,
              academicYearId,
              kind,
              allocationId,
              preferredRoomTypeId: payload.preferredRoomTypeId ?? null,
              preferredBlockId: payload.preferredBlockId ?? null,
              remark: payload.remark ?? null,
              status: HOSTEL_REQUEST_STATUS.PENDING,
            },
            tx
          );
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.REQUEST_DUPLICATE_PENDING,
              `A pending ${kind} request already exists for this academic year`
            );
          }
          throw err;
        }

        const serialized = serializeRequest(created);
        await writeAudit(tx, actor.id, `SUBMIT_${kind}_REQUEST`, created.id, null, serialized);

        return {
          request: serialized,
          event: {
            name: HOSTEL_EVENTS.REQUEST_SUBMITTED,
            payload: { requestId: created.id, studentId: student.id, kind, academicYearId },
          },
        };
      });
    },

    async listOwnRequests(filters = {}, actor) {
      const student = await resolveCurrentStudent(actor);
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listRequests({
        ...filters,
        studentId: student.id,
        skip,
        limit,
      });
      return buildPaginatedResult(items.map(serializeRequest), total, { page, limit });
    },

    async cancelOwnRequest(requestId, actor) {
      return repository.runInTransaction(async (tx) => {
        const student = await resolveCurrentStudent(actor, tx);
        const existing = await repository.findRequestById(requestId, tx);
        if (!existing) {
          throw createHostelError(
            404,
            HOSTEL_ERROR_CODES.REQUEST_NOT_FOUND,
            `Hostel request ${requestId} not found`
          );
        }
        if (existing.studentId !== student.id) {
          throw createHostelError(403, 'FORBIDDEN', 'You can only cancel your own hostel requests');
        }
        if (existing.status !== HOSTEL_REQUEST_STATUS.PENDING) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.REQUEST_NOT_PENDING,
            `Cannot cancel request in "${existing.status}" status`
          );
        }

        const updated = await repository.updateRequest(
          requestId,
          {
            status: HOSTEL_REQUEST_STATUS.CANCELLED,
            decidedBy: actor.id,
            decisionReason: 'Cancelled by student',
            decidedAt: new Date(),
          },
          tx
        );

        const serialized = serializeRequest(updated);
        await writeAudit(tx, actor.id, 'CANCEL_REQUEST', requestId, serializeRequest(existing), serialized);
        return {
          request: serialized,
          event: {
            name: HOSTEL_EVENTS.REQUEST_CANCELLED,
            payload: { requestId, studentId: student.id },
          },
        };
      });
    },

    async listRequests(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listRequests({ ...filters, skip, limit });
      return buildPaginatedResult(items.map(serializeRequest), total, { page, limit });
    },

    async rejectRequest(requestId, { reason }, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findRequestById(requestId, tx);
        if (!existing) {
          throw createHostelError(
            404,
            HOSTEL_ERROR_CODES.REQUEST_NOT_FOUND,
            `Hostel request ${requestId} not found`
          );
        }
        if (existing.status !== HOSTEL_REQUEST_STATUS.PENDING) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.REQUEST_NOT_PENDING,
            `Only PENDING requests can be rejected (current status: ${existing.status})`
          );
        }

        const updated = await repository.updateRequest(
          requestId,
          {
            status: HOSTEL_REQUEST_STATUS.REJECTED,
            decidedBy: actor.id,
            decisionReason: reason,
            decidedAt: new Date(),
          },
          tx
        );

        const serialized = serializeRequest(updated);
        await writeAudit(tx, actor.id, 'REJECT_REQUEST', requestId, serializeRequest(existing), serialized);
        return {
          request: serialized,
          event: {
            name: HOSTEL_EVENTS.REQUEST_REJECTED,
            payload: { requestId, studentId: existing.studentId, reason },
          },
        };
      });
    },
  };
}
