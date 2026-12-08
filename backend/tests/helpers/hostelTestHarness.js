import { AppError } from '../../src/common/errors/AppError.js';
import { HOSTEL_DEFAULT_SETTINGS } from '../../src/modules/hostel/constants/hostel.constants.js';
import { createHostelService } from '../../src/modules/hostel/services/hostel.service.js';
import { formatMoney, sortBedIdsForLocking } from '../../src/modules/hostel/utils/hostel.utils.js';

function cloneState(state) {
  return structuredClone(state);
}

/**
 * In-memory ACID transactional harness for Hostel module unit & acceptance tests.
 * Captures lock ordering, rolls back state completely on any thrown error inside a transaction,
 * and integrates fake Core + Fees modules following Revision 0.3 contracts.
 */
export function createHostelTestHarness({ students = [], initialEligibility = true } = {}) {
  let state = {
    seq: { block: 0, roomType: 0, room: 0, bed: 0, request: 0, allocation: 0, fine: 0, demand: 0 },
    blocks: [],
    roomTypes: [],
    rooms: [],
    beds: [],
    requests: [],
    allocations: [],
    fines: [],
    settings: Object.fromEntries(
      Object.entries(HOSTEL_DEFAULT_SETTINGS).map(([key, def]) => [
        key,
        { key, value: def.value, description: def.description },
      ])
    ),
    demands: [],
    auditLogs: [],
  };

  const lockLog = [];
  const studentMap = new Map(students.map((s) => [s.id, { ...s }]));
  const hooks = {
    checkEligibility: null,
    createDemand: null,
    cancelDemand: null,
    beforeTxCommit: null,
    onUpdateBed: null,
  };

  function hydrateRoom(db, room) {
    if (!room) return null;
    const block = db.blocks.find((b) => b.id === room.blockId) || null;
    const roomType = db.roomTypes.find((rt) => rt.id === room.roomTypeId) || null;
    const beds = db.beds.filter((b) => b.roomId === room.id).sort((a, b) => a.bedNo - b.bedNo);
    return { ...room, block, roomType, beds };
  }

  function hydrateBed(db, bed) {
    if (!bed) return null;
    const room = db.rooms.find((r) => r.id === bed.roomId);
    return {
      ...bed,
      room: room
        ? {
            ...room,
            block: db.blocks.find((b) => b.id === room.blockId) || null,
            roomType: db.roomTypes.find((rt) => rt.id === room.roomTypeId) || null,
          }
        : null,
    };
  }

  function hydrateAllocation(db, alloc) {
    if (!alloc) return null;
    const bed = db.beds.find((b) => b.id === alloc.bedId);
    return { ...alloc, bed: hydrateBed(db, bed) };
  }

  function hydrateRequest(db, req) {
    if (!req) return null;
    return {
      ...req,
      preferredRoomType: db.roomTypes.find((rt) => rt.id === req.preferredRoomTypeId) || null,
      preferredBlock: db.blocks.find((b) => b.id === req.preferredBlockId) || null,
      allocation: req.allocationId
        ? hydrateAllocation(db, db.allocations.find((a) => a.id === req.allocationId))
        : null,
    };
  }

  function dbFor(tx) {
    return tx?.draft || state;
  }

  const repository = {
    async runInTransaction(work) {
      const draft = cloneState(state);
      const tx = { draft };
      const result = await work(tx);
      if (typeof hooks.beforeTxCommit === 'function') {
        await hooks.beforeTxCommit(tx);
      }
      state = draft;
      return result;
    },

    async lockStudentRow(_tx, studentId) {
      lockLog.push(`student:${studentId}`);
    },

    async lockBedRows(_tx, bedIds) {
      const sorted = sortBedIdsForLocking(bedIds);
      for (const id of sorted) {
        lockLog.push(`bed:${id}`);
      }
      return sorted;
    },

    // Blocks
    async createBlock(data, tx) {
      const db = dbFor(tx);
      const record = { id: ++db.seq.block, active: true, wardenUserId: null, ...data };
      db.blocks.push(record);
      return { ...record };
    },
    async findBlockById(id, tx) {
      const rec = dbFor(tx).blocks.find((b) => b.id === id);
      return rec ? { ...rec } : null;
    },
    async findBlockByCode(code, tx) {
      const rec = dbFor(tx).blocks.find((b) => b.code === code);
      return rec ? { ...rec } : null;
    },
    async listBlocks({ genderType, active, search, skip = 0, limit = 20 } = {}, tx) {
      let items = dbFor(tx).blocks.filter((b) => {
        if (genderType && b.genderType !== genderType) return false;
        if (active !== undefined && b.active !== active) return false;
        if (search && !`${b.code} ${b.name}`.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      });
      items = items.sort((a, b) => a.code.localeCompare(b.code));
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateBlock(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.blocks.findIndex((b) => b.id === id);
      db.blocks[idx] = { ...db.blocks[idx], ...data };
      return { ...db.blocks[idx] };
    },
    async countOccupiedBedsInBlock(blockId, tx) {
      const db = dbFor(tx);
      const roomIds = new Set(db.rooms.filter((r) => r.blockId === blockId).map((r) => r.id));
      return db.beds.filter((b) => roomIds.has(b.roomId) && b.status === 'OCCUPIED').length;
    },

    // Room Types
    async createRoomType(data, tx) {
      const db = dbFor(tx);
      const record = { id: ++db.seq.roomType, active: true, ...data };
      db.roomTypes.push(record);
      return { ...record };
    },
    async findRoomTypeById(id, tx) {
      const rec = dbFor(tx).roomTypes.find((rt) => rt.id === id);
      return rec ? { ...rec } : null;
    },
    async findRoomTypeByCode(code, tx) {
      const rec = dbFor(tx).roomTypes.find((rt) => rt.code === code);
      return rec ? { ...rec } : null;
    },
    async listRoomTypes({ active, search, skip = 0, limit = 20 } = {}, tx) {
      const items = dbFor(tx).roomTypes.filter((rt) => {
        if (active !== undefined && rt.active !== active) return false;
        if (search && !`${rt.code} ${rt.name}`.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      });
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateRoomType(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.roomTypes.findIndex((rt) => rt.id === id);
      db.roomTypes[idx] = { ...db.roomTypes[idx], ...data };
      return { ...db.roomTypes[idx] };
    },
    async countOccupiedBedsAboveBedNoForRoomType(roomTypeId, newCapacity, tx) {
      const db = dbFor(tx);
      const roomIds = new Set(db.rooms.filter((r) => r.roomTypeId === roomTypeId).map((r) => r.id));
      return db.beds.filter(
        (b) => roomIds.has(b.roomId) && b.bedNo > newCapacity && b.status === 'OCCUPIED'
      ).length;
    },
    async countOccupiedBedsByRoomType(roomTypeId, tx) {
      const db = dbFor(tx);
      const roomIds = new Set(db.rooms.filter((r) => r.roomTypeId === roomTypeId).map((r) => r.id));
      return db.beds.filter((b) => roomIds.has(b.roomId) && b.status === 'OCCUPIED').length;
    },

    // Rooms
    async createRoomWithBeds(roomData, capacity, tx) {
      const db = dbFor(tx);
      const room = { id: ++db.seq.room, status: 'ACTIVE', ...roomData };
      db.rooms.push(room);
      for (let i = 1; i <= capacity; i += 1) {
        db.beds.push({
          id: ++db.seq.bed,
          roomId: room.id,
          bedNo: i,
          status: 'AVAILABLE',
          blockReason: null,
        });
      }
      return hydrateRoom(db, room);
    },
    async findRoomById(id, tx) {
      const db = dbFor(tx);
      return hydrateRoom(db, db.rooms.find((r) => r.id === id));
    },
    async findRoomByBlockAndNo(blockId, roomNo, tx) {
      const rec = dbFor(tx).rooms.find((r) => r.blockId === blockId && r.roomNo === roomNo);
      return rec ? { ...rec } : null;
    },
    async listRooms({ blockId, roomTypeId, floor, status, search, skip = 0, limit = 20 } = {}, tx) {
      const db = dbFor(tx);
      const items = db.rooms
        .filter((r) => {
          if (blockId && r.blockId !== blockId) return false;
          if (roomTypeId && r.roomTypeId !== roomTypeId) return false;
          if (floor !== undefined && r.floor !== floor) return false;
          if (status && r.status !== status) return false;
          if (search && !r.roomNo.toLowerCase().includes(search.toLowerCase())) return false;
          return true;
        })
        .map((r) => hydrateRoom(db, r));
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateRoom(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.rooms.findIndex((r) => r.id === id);
      db.rooms[idx] = { ...db.rooms[idx], ...data };
      return hydrateRoom(db, db.rooms[idx]);
    },
    async countOccupiedBedsInRoom(roomId, tx) {
      return dbFor(tx).beds.filter((b) => b.roomId === roomId && b.status === 'OCCUPIED').length;
    },

    // Beds
    async createBed(data, tx) {
      const db = dbFor(tx);
      const bed = { id: ++db.seq.bed, status: 'AVAILABLE', blockReason: null, ...data };
      db.beds.push(bed);
      return hydrateBed(db, bed);
    },
    async findBedById(id, tx) {
      const db = dbFor(tx);
      return hydrateBed(db, db.beds.find((b) => b.id === id));
    },
    async findBedByRoomAndNo(roomId, bedNo, tx) {
      const rec = dbFor(tx).beds.find((b) => b.roomId === roomId && b.bedNo === bedNo);
      return rec ? { ...rec } : null;
    },
    async countBedsInRoom(roomId, tx) {
      return dbFor(tx).beds.filter((b) => b.roomId === roomId).length;
    },
    async listBeds({ blockId, roomId, roomTypeId, genderType, status, availableOnly, skip = 0, limit = 20 } = {}, tx) {
      const db = dbFor(tx);
      const items = db.beds
        .map((b) => hydrateBed(db, b))
        .filter((b) => {
          if (roomId && b.roomId !== roomId) return false;
          if (blockId && b.room?.blockId !== blockId) return false;
          if (roomTypeId && b.room?.roomTypeId !== roomTypeId) return false;
          if (genderType && b.room?.block?.genderType !== genderType) return false;
          if (availableOnly) {
            return b.status === 'AVAILABLE' && b.room?.status === 'ACTIVE' && b.room?.block?.active;
          }
          if (status && b.status !== status) return false;
          return true;
        });
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateBed(id, data, tx) {
      if (typeof hooks.onUpdateBed === 'function') {
        await hooks.onUpdateBed(id, data, tx);
      }
      const db = dbFor(tx);
      const idx = db.beds.findIndex((b) => b.id === id);
      db.beds[idx] = { ...db.beds[idx], ...data };
      return hydrateBed(db, db.beds[idx]);
    },
    async listAllActiveBlocksWithBeds(tx) {
      const db = dbFor(tx);
      return db.blocks.map((block) => ({
        ...block,
        rooms: db.rooms
          .filter((r) => r.blockId === block.id)
          .map((r) => ({
            ...r,
            roomType: db.roomTypes.find((rt) => rt.id === r.roomTypeId) || null,
            beds: db.beds.filter((b) => b.roomId === r.id),
          })),
      }));
    },

    // Requests
    async createRequest(data, tx) {
      const db = dbFor(tx);
      const record = { id: ++db.seq.request, createdAt: new Date(), ...data };
      db.requests.push(record);
      return hydrateRequest(db, record);
    },
    async findRequestById(id, tx) {
      const db = dbFor(tx);
      return hydrateRequest(db, db.requests.find((r) => r.id === id));
    },
    async findPendingRequest({ studentId, academicYearId, kind }, tx) {
      return (
        dbFor(tx).requests.find(
          (r) =>
            r.studentId === studentId &&
            r.academicYearId === academicYearId &&
            r.kind === kind &&
            r.status === 'PENDING'
        ) || null
      );
    },
    async listRequests({ kind, status, academicYearId, studentId, skip = 0, limit = 20 } = {}, tx) {
      const db = dbFor(tx);
      const items = db.requests
        .filter((r) => {
          if (kind && r.kind !== kind) return false;
          if (status && r.status !== status) return false;
          if (academicYearId && r.academicYearId !== academicYearId) return false;
          if (studentId && r.studentId !== studentId) return false;
          return true;
        })
        .map((r) => hydrateRequest(db, r));
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateRequest(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.requests.findIndex((r) => r.id === id);
      db.requests[idx] = { ...db.requests[idx], ...data };
      return hydrateRequest(db, db.requests[idx]);
    },
    async closePendingRequestsOnVacate({ studentId, allocationId, decidedBy, reason, excludeRequestId }, tx) {
      const db = dbFor(tx);
      let count = 0;
      for (const req of db.requests) {
        if (
          req.status === 'PENDING' &&
          req.id !== excludeRequestId &&
          (req.allocationId === allocationId || req.studentId === studentId)
        ) {
          req.status = 'CANCELLED';
          req.decidedBy = decidedBy;
          req.decisionReason = reason;
          req.decidedAt = new Date();
          count += 1;
        }
      }
      return { count };
    },
    async countPendingRequests(tx) {
      return dbFor(tx).requests.filter((r) => r.status === 'PENDING').length;
    },

    // Allocations
    async createAllocation(data, tx) {
      const db = dbFor(tx);
      const record = { id: ++db.seq.allocation, feeRefId: null, ...data };
      db.allocations.push(record);
      return hydrateAllocation(db, record);
    },
    async findAllocationById(id, tx) {
      const db = dbFor(tx);
      return hydrateAllocation(db, db.allocations.find((a) => a.id === id));
    },
    async findActiveAllocationByStudent(studentId, tx) {
      const db = dbFor(tx);
      return hydrateAllocation(
        db,
        db.allocations.find((a) => a.studentId === studentId && a.status === 'ACTIVE')
      );
    },
    async findActiveAllocationByBed(bedId, tx) {
      return dbFor(tx).allocations.find((a) => a.bedId === bedId && a.status === 'ACTIVE') || null;
    },
    async findAllocationByStudentAndYear(studentId, academicYearId, tx) {
      return (
        dbFor(tx).allocations.find(
          (a) =>
            a.studentId === studentId &&
            a.academicYearId === academicYearId &&
            (a.status === 'ACTIVE' || a.status === 'TRANSFERRED')
        ) || null
      );
    },
    async listAllocations({ status, academicYearId, studentId, blockId, roomId, skip = 0, limit = 20 } = {}, tx) {
      const db = dbFor(tx);
      const items = db.allocations
        .map((a) => hydrateAllocation(db, a))
        .filter((a) => {
          if (status && a.status !== status) return false;
          if (academicYearId && a.academicYearId !== academicYearId) return false;
          if (studentId && a.studentId !== studentId) return false;
          if (roomId && a.bed?.roomId !== roomId) return false;
          if (blockId && a.bed?.room?.blockId !== blockId) return false;
          return true;
        });
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateAllocation(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.allocations.findIndex((a) => a.id === id);
      db.allocations[idx] = { ...db.allocations[idx], ...data };
      return hydrateAllocation(db, db.allocations[idx]);
    },
    async countActiveAllocations(tx) {
      return dbFor(tx).allocations.filter((a) => a.status === 'ACTIVE').length;
    },

    // Fines
    async createFine(data, tx) {
      const db = dbFor(tx);
      const record = { id: ++db.seq.fine, demandId: null, ...data };
      db.fines.push(record);
      return { ...record };
    },
    async findFineById(id, tx) {
      const rec = dbFor(tx).fines.find((f) => f.id === id);
      return rec ? { ...rec } : null;
    },
    async listFines({ studentId, allocationId, status, skip = 0, limit = 20 } = {}, tx) {
      const items = dbFor(tx).fines.filter((f) => {
        if (studentId && f.studentId !== studentId) return false;
        if (allocationId && f.allocationId !== allocationId) return false;
        if (status && f.status !== status) return false;
        return true;
      });
      return { items: items.slice(skip, skip + limit), total: items.length };
    },
    async updateFine(id, data, tx) {
      const db = dbFor(tx);
      const idx = db.fines.findIndex((f) => f.id === id);
      db.fines[idx] = { ...db.fines[idx], ...data };
      return { ...db.fines[idx] };
    },

    // Settings
    async getSetting(key, tx) {
      return dbFor(tx).settings[key] || null;
    },
    async listSettings(tx) {
      return Object.values(dbFor(tx).settings);
    },
    async upsertSetting(key, { value, description }, tx) {
      const db = dbFor(tx);
      const prev = db.settings[key];
      db.settings[key] = {
        key,
        value,
        description: description || prev?.description || `Setting ${key}`,
      };
      return { ...db.settings[key] };
    },
  };

  const coreService = {
    async getStudent(id) {
      return studentMap.get(id) || null;
    },
    async getStudentByUserId(userId) {
      for (const s of studentMap.values()) {
        if (s.userId === userId) return s;
      }
      return null;
    },
    async writeAuditLog(tx, entry) {
      dbFor(tx).auditLogs.push({ ...entry });
    },
  };

  const feesService = {
    async checkEligibility(studentId, purpose, scope, tx) {
      if (typeof hooks.checkEligibility === 'function') {
        return hooks.checkEligibility(studentId, purpose, scope, tx);
      }
      return {
        eligible: initialEligibility,
        reasonCode: initialEligibility ? 'CLEARED' : 'TUITION_PENDING',
        reason: initialEligibility ? 'Tuition cleared' : 'Current term tuition fee is unpaid',
        requiredAmount: '50000.00',
        paidAmount: initialEligibility ? '50000.00' : '20000.00',
        pendingAmount: initialEligibility ? '0.00' : '30000.00',
      };
    },

    async createDemand(tx, payload) {
      if (typeof hooks.createDemand === 'function') {
        return hooks.createDemand(tx, payload);
      }
      const db = dbFor(tx);
      const existing = db.demands.find(
        (d) =>
          d.studentId === payload.studentId &&
          d.feeType === payload.type &&
          d.refType === payload.refType &&
          d.refId === payload.refId
      );
      if (existing) {
        if (formatMoney(existing.amount) !== formatMoney(payload.amount)) {
          throw new AppError('Conflicting duplicate demand payload', 409, 'DEMAND_CONFLICT');
        }
        return { demandId: existing.id, status: existing.status, amount: existing.amount };
      }
      const demand = {
        id: ++db.seq.demand,
        studentId: payload.studentId,
        feeType: payload.type,
        amount: formatMoney(payload.amount),
        paidAmount: '0.00',
        dueDate: payload.dueDate,
        mandatory: payload.mandatory,
        description: payload.reason,
        status: 'PENDING',
        refType: payload.refType,
        refId: payload.refId,
        academicYearId: payload.academicYearId,
      };
      db.demands.push(demand);
      return { demandId: demand.id, status: demand.status, amount: demand.amount };
    },

    async getDemandByRef({ studentId, type, refType, refId }, tx) {
      return (
        dbFor(tx).demands.find(
          (d) =>
            d.studentId === studentId &&
            d.feeType === type &&
            d.refType === refType &&
            d.refId === refId
        ) || null
      );
    },

    async cancelDemand(tx, { demandId, reason }) {
      if (typeof hooks.cancelDemand === 'function') {
        return hooks.cancelDemand(tx, { demandId, reason });
      }
      const db = dbFor(tx);
      const demand = db.demands.find((d) => d.id === demandId);
      if (!demand) {
        throw new AppError('Demand not found', 404, 'DEMAND_NOT_FOUND');
      }
      if (demand.status === 'PAID' || demand.status === 'PARTIAL') {
        throw new AppError('Paid or partially paid demand cannot be cancelled', 409, 'DEMAND_ALREADY_PAID');
      }
      demand.status = 'CANCELLED';
      demand.cancelReason = reason;
      return { demandId: demand.id, status: demand.status };
    },

    async isTypeCleared(studentId, type, _scope, tx) {
      const unpaid = dbFor(tx).demands.some(
        (d) =>
          d.studentId === studentId &&
          d.feeType === type &&
          d.status !== 'PAID' &&
          d.status !== 'CANCELLED'
      );
      return !unpaid;
    },
  };

  const service = createHostelService({
    repository,
    coreService,
    feesService,
    nowFn: () => new Date('2026-08-01T06:00:00.000Z'),
  });

  return {
    service,
    repository,
    coreService,
    feesService,
    hooks,
    lockLog,
    getState: () => state,
    setStudent(student) {
      studentMap.set(student.id, { ...student });
    },
    markDemandPaid(demandId, paidAmount = null) {
      const demand = state.demands.find((d) => d.id === demandId);
      if (demand) {
        demand.paidAmount = paidAmount ? formatMoney(paidAmount) : demand.amount;
        demand.status = demand.paidAmount === demand.amount ? 'PAID' : 'PARTIAL';
      }
    },
  };
}
