import {
  HOSTEL_AUDIT_ENTITIES,
  HOSTEL_BED_STATUS,
  HOSTEL_ERROR_CODES,
  HOSTEL_ROOM_STATUS,
} from '../constants/hostel.constants.js';
import {
  buildPaginatedResult,
  createHostelError,
  formatMoney,
  normalizeStudentGender,
  parseRoomsCsv,
  withTransactionRetry,
} from '../utils/hostel.utils.js';

function serializeRoomType(roomType) {
  if (!roomType) return null;
  return {
    ...roomType,
    annualRent: formatMoney(roomType.annualRent),
    annualMessCharge: formatMoney(roomType.annualMessCharge),
  };
}

function summarizeRoomBeds(beds = []) {
  let available = 0;
  let occupied = 0;
  let blocked = 0;
  for (const bed of beds) {
    if (bed.status === HOSTEL_BED_STATUS.AVAILABLE) available += 1;
    else if (bed.status === HOSTEL_BED_STATUS.OCCUPIED) occupied += 1;
    else if (bed.status === HOSTEL_BED_STATUS.BLOCKED) blocked += 1;
  }
  return {
    total: beds.length,
    available,
    occupied,
    blocked,
  };
}

function serializeRoom(room) {
  if (!room) return null;
  return {
    ...room,
    roomType: room.roomType ? serializeRoomType(room.roomType) : undefined,
    bedSummary: summarizeRoomBeds(room.beds || []),
  };
}

function serializeBed(bed) {
  if (!bed) return null;
  const roomActive = bed.room ? bed.room.status === HOSTEL_ROOM_STATUS.ACTIVE : true;
  const blockActive = bed.room?.block ? Boolean(bed.room.block.active) : true;
  return {
    ...bed,
    room: bed.room
      ? {
          ...bed.room,
          roomType: bed.room.roomType ? serializeRoomType(bed.room.roomType) : undefined,
        }
      : undefined,
    isAllocatable: bed.status === HOSTEL_BED_STATUS.AVAILABLE && roomActive && blockActive,
  };
}

export function createInventoryService({ repository, coreService }) {
  async function writeAudit(tx, actorUserId, action, entity, entityId, before, after) {
    if (!coreService || typeof coreService.writeAuditLog !== 'function') return;
    await coreService.writeAuditLog(tx, {
      userId: actorUserId,
      action,
      entity,
      entityId: String(entityId),
      before,
      after,
    });
  }

  return {
    // --- Blocks ---
    async listBlocks(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listBlocks({ ...filters, skip, limit });
      return buildPaginatedResult(items, total, { page, limit });
    },

    async createBlock(payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findBlockByCode(payload.code, tx);
        if (existing) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.BLOCK_CODE_EXISTS,
            `Hostel block with code "${payload.code}" already exists`
          );
        }
        const created = await repository.createBlock(payload, tx);
        await writeAudit(tx, actor.id, 'CREATE_BLOCK', HOSTEL_AUDIT_ENTITIES.BLOCK, created.id, null, created);
        return created;
      });
    },

    async updateBlock(id, payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findBlockById(id, tx);
        if (!existing) {
          throw createHostelError(404, HOSTEL_ERROR_CODES.BLOCK_NOT_FOUND, `Hostel block ${id} not found`);
        }

        if (payload.active === false && existing.active) {
          const occupiedCount = await repository.countOccupiedBedsInBlock(id, tx);
          if (occupiedCount > 0) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BLOCK_HAS_OCCUPIED_BEDS,
              `Cannot deactivate block "${existing.code}" while ${occupiedCount} bed(s) are occupied`
            );
          }
        }

        const updated = await repository.updateBlock(id, payload, tx);
        await writeAudit(tx, actor.id, 'UPDATE_BLOCK', HOSTEL_AUDIT_ENTITIES.BLOCK, id, existing, updated);
        return updated;
      });
    },

    // --- Room Types ---
    async listRoomTypes(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listRoomTypes({ ...filters, skip, limit });
      return buildPaginatedResult(items.map(serializeRoomType), total, { page, limit });
    },

    async createRoomType(payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findRoomTypeByCode(payload.code, tx);
        if (existing) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.ROOM_TYPE_CODE_EXISTS,
            `Room type with code "${payload.code}" already exists`
          );
        }
        const created = await repository.createRoomType(payload, tx);
        const serialized = serializeRoomType(created);
        await writeAudit(
          tx,
          actor.id,
          'CREATE_ROOM_TYPE',
          HOSTEL_AUDIT_ENTITIES.ROOM_TYPE,
          created.id,
          null,
          serialized
        );
        return serialized;
      });
    },

    async updateRoomType(id, payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findRoomTypeById(id, tx);
        if (!existing) {
          throw createHostelError(
            404,
            HOSTEL_ERROR_CODES.ROOM_TYPE_NOT_FOUND,
            `Hostel room type ${id} not found`
          );
        }

        if (payload.capacity !== undefined && payload.capacity !== existing.capacity) {
          const occupiedAffected =
            payload.capacity < existing.capacity
              ? await repository.countOccupiedBedsAboveBedNoForRoomType(id, payload.capacity, tx)
              : await repository.countOccupiedBedsByRoomType(id, tx);

          if (occupiedAffected > 0) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_TYPE_CAPACITY_LOCKED,
              `Cannot change room type "${existing.code}" capacity while ${occupiedAffected} affected bed(s) are occupied`
            );
          }
        }

        const updated = await repository.updateRoomType(id, payload, tx);
        const serializedBefore = serializeRoomType(existing);
        const serializedAfter = serializeRoomType(updated);
        await writeAudit(
          tx,
          actor.id,
          'UPDATE_ROOM_TYPE',
          HOSTEL_AUDIT_ENTITIES.ROOM_TYPE,
          id,
          serializedBefore,
          serializedAfter
        );
        return serializedAfter;
      });
    },

    // --- Rooms ---
    async listRooms(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listRooms({ ...filters, skip, limit });
      return buildPaginatedResult(items.map(serializeRoom), total, { page, limit });
    },

    async createRoom(payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const block = await repository.findBlockById(payload.blockId, tx);
        if (!block) {
          throw createHostelError(404, HOSTEL_ERROR_CODES.BLOCK_NOT_FOUND, `Block ${payload.blockId} not found`);
        }
        if (!block.active) {
          throw createHostelError(
            422,
            HOSTEL_ERROR_CODES.BLOCK_INACTIVE,
            `Cannot create room in inactive block "${block.code}"`
          );
        }

        const roomType = await repository.findRoomTypeById(payload.roomTypeId, tx);
        if (!roomType) {
          throw createHostelError(
            404,
            HOSTEL_ERROR_CODES.ROOM_TYPE_NOT_FOUND,
            `Room type ${payload.roomTypeId} not found`
          );
        }
        if (!roomType.active) {
          throw createHostelError(
            422,
            HOSTEL_ERROR_CODES.ROOM_TYPE_INACTIVE,
            `Cannot create room with inactive room type "${roomType.code}"`
          );
        }

        const duplicate = await repository.findRoomByBlockAndNo(payload.blockId, payload.roomNo, tx);
        if (duplicate) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.ROOM_NUMBER_EXISTS,
            `Room "${payload.roomNo}" already exists in block "${block.code}"`
          );
        }

        const created = await repository.createRoomWithBeds(
          {
            blockId: payload.blockId,
            roomNo: payload.roomNo,
            floor: payload.floor,
            roomTypeId: payload.roomTypeId,
            status: payload.status || HOSTEL_ROOM_STATUS.ACTIVE,
          },
          roomType.capacity,
          tx
        );
        const serialized = serializeRoom(created);
        await writeAudit(tx, actor.id, 'CREATE_ROOM', HOSTEL_AUDIT_ENTITIES.ROOM, created.id, null, serialized);
        return serialized;
      });
    },

    async updateRoom(id, payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const existing = await repository.findRoomById(id, tx);
        if (!existing) {
          throw createHostelError(404, HOSTEL_ERROR_CODES.ROOM_NOT_FOUND, `Room ${id} not found`);
        }

        const occupiedCount = await repository.countOccupiedBedsInRoom(id, tx);

        if (
          payload.status &&
          payload.status !== HOSTEL_ROOM_STATUS.ACTIVE &&
          occupiedCount > 0
        ) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.ROOM_HAS_OCCUPIED_BEDS,
            `Cannot change room "${existing.roomNo}" to ${payload.status} while ${occupiedCount} bed(s) are occupied`
          );
        }

        if (payload.roomTypeId && payload.roomTypeId !== existing.roomTypeId) {
          if (occupiedCount > 0) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_HAS_OCCUPIED_BEDS,
              `Cannot change room type of room "${existing.roomNo}" while ${occupiedCount} bed(s) are occupied`
            );
          }
          const nextRoomType = await repository.findRoomTypeById(payload.roomTypeId, tx);
          if (!nextRoomType) {
            throw createHostelError(
              404,
              HOSTEL_ERROR_CODES.ROOM_TYPE_NOT_FOUND,
              `Room type ${payload.roomTypeId} not found`
            );
          }
          if (!nextRoomType.active) {
            throw createHostelError(
              422,
              HOSTEL_ERROR_CODES.ROOM_TYPE_INACTIVE,
              `Room type "${nextRoomType.code}" is inactive`
            );
          }
        }

        if (payload.roomNo && payload.roomNo !== existing.roomNo) {
          const duplicate = await repository.findRoomByBlockAndNo(existing.blockId, payload.roomNo, tx);
          if (duplicate) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_NUMBER_EXISTS,
              `Room "${payload.roomNo}" already exists in this block`
            );
          }
        }

        const updated = await repository.updateRoom(id, payload, tx);
        const serializedBefore = serializeRoom(existing);
        const serializedAfter = serializeRoom(updated);
        await writeAudit(
          tx,
          actor.id,
          'UPDATE_ROOM',
          HOSTEL_AUDIT_ENTITIES.ROOM,
          id,
          serializedBefore,
          serializedAfter
        );
        return serializedAfter;
      });
    },

    async importRoomsCsv(csvText, actor) {
      const { rows, errors } = parseRoomsCsv(csvText);
      if (errors.length > 0) {
        throw createHostelError(
          400,
          'HOSTEL_CSV_PARSE_ERROR',
          `CSV contains ${errors.length} invalid row(s): line ${errors[0].line} — ${errors[0].message}`,
          { errors }
        );
      }
      if (rows.length === 0) {
        throw createHostelError(400, 'HOSTEL_CSV_EMPTY', 'CSV contains no room records to import');
      }

      return repository.runInTransaction(async (tx) => {
        const blockCache = new Map();
        const roomTypeCache = new Map();
        const seenKeys = new Set();
        const createdRooms = [];

        for (const row of rows) {
          const key = `${row.blockCode}::${row.roomNo}`;
          if (seenKeys.has(key)) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_NUMBER_EXISTS,
              `Duplicate room "${row.roomNo}" for block "${row.blockCode}" at CSV line ${row.line}`
            );
          }
          seenKeys.add(key);

          let block = blockCache.get(row.blockCode);
          if (!block) {
            block = await repository.findBlockByCode(row.blockCode, tx);
            if (!block) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.BLOCK_NOT_FOUND,
                `Block "${row.blockCode}" not found at CSV line ${row.line}`
              );
            }
            if (!block.active) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.BLOCK_INACTIVE,
                `Block "${row.blockCode}" is inactive at CSV line ${row.line}`
              );
            }
            blockCache.set(row.blockCode, block);
          }

          let roomType = roomTypeCache.get(row.roomTypeCode);
          if (!roomType) {
            roomType = await repository.findRoomTypeByCode(row.roomTypeCode, tx);
            if (!roomType) {
              throw createHostelError(
                404,
                HOSTEL_ERROR_CODES.ROOM_TYPE_NOT_FOUND,
                `Room type "${row.roomTypeCode}" not found at CSV line ${row.line}`
              );
            }
            if (!roomType.active) {
              throw createHostelError(
                422,
                HOSTEL_ERROR_CODES.ROOM_TYPE_INACTIVE,
                `Room type "${row.roomTypeCode}" is inactive at CSV line ${row.line}`
              );
            }
            roomTypeCache.set(row.roomTypeCode, roomType);
          }

          const existing = await repository.findRoomByBlockAndNo(block.id, row.roomNo, tx);
          if (existing) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.ROOM_NUMBER_EXISTS,
              `Room "${row.roomNo}" already exists in block "${row.blockCode}" (CSV line ${row.line})`
            );
          }

          const created = await repository.createRoomWithBeds(
            {
              blockId: block.id,
              roomNo: row.roomNo,
              floor: row.floor,
              roomTypeId: roomType.id,
              status: row.status,
            },
            roomType.capacity,
            tx
          );
          createdRooms.push(serializeRoom(created));
        }

        await writeAudit(
          tx,
          actor.id,
          'IMPORT_ROOMS_CSV',
          HOSTEL_AUDIT_ENTITIES.ROOM,
          `batch:${createdRooms.length}`,
          null,
          { importedCount: createdRooms.length, roomIds: createdRooms.map((r) => r.id) }
        );

        return {
          importedCount: createdRooms.length,
          rooms: createdRooms,
        };
      });
    },

    // --- Beds ---
    async listBeds(filters = {}) {
      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const skip = (page - 1) * limit;
      const { items, total } = await repository.listBeds({ ...filters, skip, limit });
      return buildPaginatedResult(items.map(serializeBed), total, { page, limit });
    },

    async createBed(payload, actor) {
      return repository.runInTransaction(async (tx) => {
        const room = await repository.findRoomById(payload.roomId, tx);
        if (!room) {
          throw createHostelError(404, HOSTEL_ERROR_CODES.ROOM_NOT_FOUND, `Room ${payload.roomId} not found`);
        }

        const existingBed = await repository.findBedByRoomAndNo(payload.roomId, payload.bedNo, tx);
        if (existingBed) {
          throw createHostelError(
            409,
            HOSTEL_ERROR_CODES.BED_NUMBER_EXISTS,
            `Bed #${payload.bedNo} already exists in room "${room.roomNo}"`
          );
        }

        const currentBeds = await repository.countBedsInRoom(payload.roomId, tx);
        if (room.roomType && currentBeds >= room.roomType.capacity) {
          throw createHostelError(
            422,
            HOSTEL_ERROR_CODES.BED_CAPACITY_EXCEEDED,
            `Room "${room.roomNo}" already has ${currentBeds}/${room.roomType.capacity} beds`
          );
        }

        const created = await repository.createBed(payload, tx);
        const serialized = serializeBed(created);
        await writeAudit(tx, actor.id, 'CREATE_BED', HOSTEL_AUDIT_ENTITIES.BED, created.id, null, serialized);
        return serialized;
      });
    },

    async updateBed(id, payload, actor) {
      return withTransactionRetry(() =>
        repository.runInTransaction(async (tx) => {
          await repository.lockBedRows(tx, [id]);
          const existing = await repository.findBedById(id, tx);
          if (!existing) {
            throw createHostelError(404, HOSTEL_ERROR_CODES.BED_NOT_FOUND, `Bed ${id} not found`);
          }

          if (existing.status === HOSTEL_BED_STATUS.OCCUPIED) {
            throw createHostelError(
              409,
              HOSTEL_ERROR_CODES.BED_OCCUPIED,
              `Cannot modify or place maintenance block on occupied bed #${existing.bedNo}`
            );
          }

          const updated = await repository.updateBed(
            id,
            {
              status: payload.status,
              blockReason: payload.status === HOSTEL_BED_STATUS.BLOCKED ? payload.blockReason : null,
            },
            tx
          );
          const serializedBefore = serializeBed(existing);
          const serializedAfter = serializeBed(updated);
          await writeAudit(
            tx,
            actor.id,
            payload.status === HOSTEL_BED_STATUS.BLOCKED ? 'BLOCK_BED' : 'UNBLOCK_BED',
            HOSTEL_AUDIT_ENTITIES.BED,
            id,
            serializedBefore,
            serializedAfter
          );
          return serializedAfter;
        })
      );
    },

    // --- Vacancy & Occupancy Tracking ---
    async getVacancySummary() {
      const [blocks, activeAllocations, pendingRequests] = await Promise.all([
        repository.listAllActiveBlocksWithBeds(),
        repository.countActiveAllocations(),
        repository.countPendingRequests(),
      ]);

      let totalBlocks = 0;
      let activeBlocks = 0;
      let totalRooms = 0;
      let activeRooms = 0;
      let maintenanceRooms = 0;
      let closedRooms = 0;
      let totalBeds = 0;
      let availableBeds = 0;
      let occupiedBeds = 0;
      let blockedBeds = 0;
      let allocatableBeds = 0;

      const byGender = {
        MALE: { totalBeds: 0, availableBeds: 0, occupiedBeds: 0, blockedBeds: 0, allocatableBeds: 0 },
        FEMALE: { totalBeds: 0, availableBeds: 0, occupiedBeds: 0, blockedBeds: 0, allocatableBeds: 0 },
      };
      const byRoomTypeMap = new Map();
      const byBlock = [];

      for (const block of blocks) {
        totalBlocks += 1;
        if (block.active) activeBlocks += 1;

        let blockTotalBeds = 0;
        let blockAvailable = 0;
        let blockOccupied = 0;
        let blockBlocked = 0;
        let blockAllocatable = 0;

        for (const room of block.rooms || []) {
          totalRooms += 1;
          if (room.status === HOSTEL_ROOM_STATUS.ACTIVE) activeRooms += 1;
          else if (room.status === HOSTEL_ROOM_STATUS.MAINTENANCE) maintenanceRooms += 1;
          else if (room.status === HOSTEL_ROOM_STATUS.CLOSED) closedRooms += 1;

          const rtKey = room.roomType?.id || room.roomTypeId;
          if (!byRoomTypeMap.has(rtKey)) {
            byRoomTypeMap.set(rtKey, {
              roomTypeId: rtKey,
              code: room.roomType?.code || null,
              name: room.roomType?.name || null,
              totalBeds: 0,
              availableBeds: 0,
              occupiedBeds: 0,
              blockedBeds: 0,
              allocatableBeds: 0,
            });
          }
          const rtStat = byRoomTypeMap.get(rtKey);

          for (const bed of room.beds || []) {
            totalBeds += 1;
            blockTotalBeds += 1;
            rtStat.totalBeds += 1;
            if (byGender[block.genderType]) byGender[block.genderType].totalBeds += 1;

            const isAllocatable =
              block.active &&
              room.status === HOSTEL_ROOM_STATUS.ACTIVE &&
              bed.status === HOSTEL_BED_STATUS.AVAILABLE;

            if (bed.status === HOSTEL_BED_STATUS.AVAILABLE) {
              availableBeds += 1;
              blockAvailable += 1;
              rtStat.availableBeds += 1;
              if (byGender[block.genderType]) byGender[block.genderType].availableBeds += 1;
            } else if (bed.status === HOSTEL_BED_STATUS.OCCUPIED) {
              occupiedBeds += 1;
              blockOccupied += 1;
              rtStat.occupiedBeds += 1;
              if (byGender[block.genderType]) byGender[block.genderType].occupiedBeds += 1;
            } else if (bed.status === HOSTEL_BED_STATUS.BLOCKED) {
              blockedBeds += 1;
              blockBlocked += 1;
              rtStat.blockedBeds += 1;
              if (byGender[block.genderType]) byGender[block.genderType].blockedBeds += 1;
            }

            if (isAllocatable) {
              allocatableBeds += 1;
              blockAllocatable += 1;
              rtStat.allocatableBeds += 1;
              if (byGender[block.genderType]) byGender[block.genderType].allocatableBeds += 1;
            }
          }
        }

        const blockOccupancyPct =
          blockTotalBeds > 0 ? Number(((blockOccupied / blockTotalBeds) * 100).toFixed(2)) : 0;

        byBlock.push({
          blockId: block.id,
          code: block.code,
          name: block.name,
          genderType: block.genderType,
          active: block.active,
          roomCount: (block.rooms || []).length,
          totalBeds: blockTotalBeds,
          availableBeds: blockAvailable,
          occupiedBeds: blockOccupied,
          blockedBeds: blockBlocked,
          allocatableBeds: blockAllocatable,
          occupancyPercentage: blockOccupancyPct,
        });
      }

      const occupancyPercentage =
        totalBeds > 0 ? Number(((occupiedBeds / totalBeds) * 100).toFixed(2)) : 0;

      return {
        totalBlocks,
        activeBlocks,
        totalRooms,
        activeRooms,
        maintenanceRooms,
        closedRooms,
        totalBeds,
        availableBeds,
        occupiedBeds,
        blockedBeds,
        allocatableBeds,
        vacantBeds: allocatableBeds,
        occupancyPercentage,
        activeAllocations,
        pendingRequests,
        byGender,
        byRoomType: Array.from(byRoomTypeMap.values()),
        byBlock,
      };
    },

    // --- Rule-Based Bed Suggestions (HOS-R17) ---
    async suggestBeds({ studentId, genderType, preferredRoomTypeId, preferredBlockId, limit = 10 } = {}) {
      let resolvedGender = genderType || null;
      if (studentId && !resolvedGender) {
        const student = await coreService.getStudent(studentId);
        if (!student) {
          throw createHostelError(
            404,
            HOSTEL_ERROR_CODES.STUDENT_NOT_FOUND,
            `Student ${studentId} not found`
          );
        }
        resolvedGender = normalizeStudentGender(student.gender);
      }

      const blocks = await repository.listAllActiveBlocksWithBeds();
      const candidates = [];

      for (const block of blocks) {
        if (!block.active) continue;
        if (resolvedGender && block.genderType !== resolvedGender) continue;

        for (const room of block.rooms || []) {
          if (room.status !== HOSTEL_ROOM_STATUS.ACTIVE) continue;

          const beds = room.beds || [];
          const occupiedInRoom = beds.filter((b) => b.status === HOSTEL_BED_STATUS.OCCUPIED).length;

          for (const bed of beds) {
            if (bed.status !== HOSTEL_BED_STATUS.AVAILABLE) continue;

            let score = 0;
            const reasons = [];

            if (preferredRoomTypeId && room.roomTypeId === preferredRoomTypeId) {
              score += 40;
              reasons.push('Matches preferred room type');
            }
            if (preferredBlockId && block.id === preferredBlockId) {
              score += 30;
              reasons.push('Matches preferred block');
            }
            if (occupiedInRoom > 0) {
              score += 15;
              reasons.push('Consolidates occupancy in partially filled room');
            }
            const floorBonus = Math.max(0, 10 - Number(room.floor || 0));
            score += floorBonus;
            if (floorBonus >= 8) {
              reasons.push('Lower floor accessibility');
            }

            candidates.push({
              bedId: bed.id,
              bedNo: bed.bedNo,
              roomId: room.id,
              roomNo: room.roomNo,
              floor: room.floor,
              blockId: block.id,
              blockCode: block.code,
              blockName: block.name,
              genderType: block.genderType,
              roomTypeId: room.roomTypeId,
              roomTypeCode: room.roomType?.code || null,
              roomTypeName: room.roomType?.name || null,
              annualRent: room.roomType ? formatMoney(room.roomType.annualRent) : null,
              annualMessCharge: room.roomType ? formatMoney(room.roomType.annualMessCharge) : null,
              score,
              reasons,
            });
          }
        }
      }

      candidates.sort(
        (a, b) =>
          b.score - a.score ||
          a.floor - b.floor ||
          a.roomNo.localeCompare(b.roomNo) ||
          a.bedNo - b.bedNo ||
          a.bedId - b.bedId
      );

      return candidates.slice(0, limit);
    },

    // --- Settings ---
    async listSettings() {
      return repository.listSettings();
    },

    async updateSetting(key, payload, actor) {
      if (key === 'HOSTEL_FEE_DUE_DAYS') {
        const parsed = Number.parseInt(payload.value, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 180) {
          throw createHostelError(
            422,
            'HOSTEL_INVALID_SETTING_VALUE',
            'HOSTEL_FEE_DUE_DAYS must be an integer between 1 and 180'
          );
        }
      }
      if (key === 'HOSTEL_REQUESTS_OPEN' || key === 'ROOM_CHANGE_ENABLED') {
        if (payload.value !== 'true' && payload.value !== 'false') {
          throw createHostelError(
            422,
            'HOSTEL_INVALID_SETTING_VALUE',
            `${key} must be "true" or "false"`
          );
        }
      }

      return repository.runInTransaction(async (tx) => {
        const before = await repository.getSetting(key, tx);
        const updated = await repository.upsertSetting(key, payload, tx);
        await writeAudit(tx, actor.id, 'UPDATE_SETTING', HOSTEL_AUDIT_ENTITIES.SETTING, key, before, updated);
        return updated;
      });
    },
  };
}
