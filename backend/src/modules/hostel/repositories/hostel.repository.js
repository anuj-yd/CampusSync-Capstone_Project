import {
  HOSTEL_ALLOCATION_STATUS,
  HOSTEL_BED_STATUS,
  HOSTEL_DEFAULT_SETTINGS,
  HOSTEL_REQUEST_STATUS,
} from '../constants/hostel.constants.js';
import { sortBedIdsForLocking } from '../utils/hostel.utils.js';

let cachedGetPrismaClient = null;

async function resolveDefaultPrisma() {
  if (!cachedGetPrismaClient) {
    const mod = await import('../../../infrastructure/database/prisma.js');
    cachedGetPrismaClient = mod.getPrismaClient;
  }
  return cachedGetPrismaClient();
}

export function createHostelRepository(prismaProvider = resolveDefaultPrisma) {
  async function getClient(tx) {
    if (tx) return tx;
    return typeof prismaProvider === 'function' ? prismaProvider() : prismaProvider;
  }

  return {
    async runInTransaction(work, options = {}) {
      const db = await getClient();
      return db.$transaction((tx) => work(tx), options);
    },

    // --- Row-level locking (Revision 0.3 concurrency contract) ---
    async lockStudentRow(tx, studentId) {
      const db = await getClient(tx);
      if (typeof db.$queryRaw === 'function') {
        await db.$queryRaw`SELECT id FROM students WHERE id = ${studentId} FOR UPDATE`;
      }
    },

    async lockBedRows(tx, bedIds) {
      const db = await getClient(tx);
      const orderedIds = sortBedIdsForLocking(bedIds);
      if (orderedIds.length === 0) return [];
      if (typeof db.$queryRaw === 'function') {
        for (const bedId of orderedIds) {
          await db.$queryRaw`SELECT id FROM hostel_beds WHERE id = ${bedId} FOR UPDATE`;
        }
      }
      return orderedIds;
    },

    // --- Blocks ---
    async createBlock(data, tx) {
      const db = await getClient(tx);
      return db.hostelBlock.create({ data });
    },

    async findBlockById(id, tx) {
      const db = await getClient(tx);
      return db.hostelBlock.findUnique({ where: { id } });
    },

    async findBlockByCode(code, tx) {
      const db = await getClient(tx);
      return db.hostelBlock.findUnique({ where: { code } });
    },

    async listBlocks({ genderType, active, search, skip = 0, limit = 20 } = {}, tx) {
      const db = await getClient(tx);
      const where = {};
      if (genderType) where.genderType = genderType;
      if (active !== undefined) where.active = active;
      if (search) {
        where.OR = [
          { code: { contains: search, mode: 'insensitive' } },
          { name: { contains: search, mode: 'insensitive' } },
        ];
      }
      const [items, total] = await Promise.all([
        db.hostelBlock.findMany({
          where,
          orderBy: [{ code: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        db.hostelBlock.count({ where }),
      ]);
      return { items, total };
    },

    async updateBlock(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelBlock.update({ where: { id }, data });
    },

    async countOccupiedBedsInBlock(blockId, tx) {
      const db = await getClient(tx);
      return db.hostelBed.count({
        where: {
          status: HOSTEL_BED_STATUS.OCCUPIED,
          room: { blockId },
        },
      });
    },

    // --- Room Types ---
    async createRoomType(data, tx) {
      const db = await getClient(tx);
      return db.hostelRoomType.create({ data });
    },

    async findRoomTypeById(id, tx) {
      const db = await getClient(tx);
      return db.hostelRoomType.findUnique({ where: { id } });
    },

    async findRoomTypeByCode(code, tx) {
      const db = await getClient(tx);
      return db.hostelRoomType.findUnique({ where: { code } });
    },

    async listRoomTypes({ active, search, skip = 0, limit = 20 } = {}, tx) {
      const db = await getClient(tx);
      const where = {};
      if (active !== undefined) where.active = active;
      if (search) {
        where.OR = [
          { code: { contains: search, mode: 'insensitive' } },
          { name: { contains: search, mode: 'insensitive' } },
        ];
      }
      const [items, total] = await Promise.all([
        db.hostelRoomType.findMany({
          where,
          orderBy: [{ code: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        db.hostelRoomType.count({ where }),
      ]);
      return { items, total };
    },

    async updateRoomType(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelRoomType.update({ where: { id }, data });
    },

    async countOccupiedBedsAboveBedNoForRoomType(roomTypeId, newCapacity, tx) {
      const db = await getClient(tx);
      return db.hostelBed.count({
        where: {
          bedNo: { gt: newCapacity },
          status: HOSTEL_BED_STATUS.OCCUPIED,
          room: { roomTypeId },
        },
      });
    },

    async countOccupiedBedsByRoomType(roomTypeId, tx) {
      const db = await getClient(tx);
      return db.hostelBed.count({
        where: {
          status: HOSTEL_BED_STATUS.OCCUPIED,
          room: { roomTypeId },
        },
      });
    },

    // --- Rooms ---
    async createRoomWithBeds(roomData, capacity, tx) {
      const db = await getClient(tx);
      const bedsToCreate = Array.from({ length: capacity }, (_, idx) => ({
        bedNo: idx + 1,
        status: HOSTEL_BED_STATUS.AVAILABLE,
      }));
      return db.hostelRoom.create({
        data: {
          ...roomData,
          beds: {
            create: bedsToCreate,
          },
        },
        include: {
          block: true,
          roomType: true,
          beds: { orderBy: { bedNo: 'asc' } },
        },
      });
    },

    async findRoomById(id, tx) {
      const db = await getClient(tx);
      return db.hostelRoom.findUnique({
        where: { id },
        include: {
          block: true,
          roomType: true,
          beds: { orderBy: { bedNo: 'asc' } },
        },
      });
    },

    async findRoomByBlockAndNo(blockId, roomNo, tx) {
      const db = await getClient(tx);
      return db.hostelRoom.findUnique({
        where: { blockId_roomNo: { blockId, roomNo } },
      });
    },

    async listRooms({ blockId, roomTypeId, floor, status, search, skip = 0, limit = 20 } = {}, tx) {
      const db = await getClient(tx);
      const where = {};
      if (blockId) where.blockId = blockId;
      if (roomTypeId) where.roomTypeId = roomTypeId;
      if (floor !== undefined) where.floor = floor;
      if (status) where.status = status;
      if (search) {
        where.roomNo = { contains: search, mode: 'insensitive' };
      }
      const [items, total] = await Promise.all([
        db.hostelRoom.findMany({
          where,
          include: {
            block: true,
            roomType: true,
            beds: { orderBy: { bedNo: 'asc' } },
          },
          orderBy: [{ blockId: 'asc' }, { floor: 'asc' }, { roomNo: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        db.hostelRoom.count({ where }),
      ]);
      return { items, total };
    },

    async updateRoom(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelRoom.update({
        where: { id },
        data,
        include: {
          block: true,
          roomType: true,
          beds: { orderBy: { bedNo: 'asc' } },
        },
      });
    },

    async countOccupiedBedsInRoom(roomId, tx) {
      const db = await getClient(tx);
      return db.hostelBed.count({
        where: { roomId, status: HOSTEL_BED_STATUS.OCCUPIED },
      });
    },

    // --- Beds ---
    async createBed(data, tx) {
      const db = await getClient(tx);
      return db.hostelBed.create({
        data,
        include: {
          room: { include: { block: true, roomType: true } },
        },
      });
    },

    async findBedById(id, tx) {
      const db = await getClient(tx);
      return db.hostelBed.findUnique({
        where: { id },
        include: {
          room: {
            include: {
              block: true,
              roomType: true,
            },
          },
        },
      });
    },

    async findBedByRoomAndNo(roomId, bedNo, tx) {
      const db = await getClient(tx);
      return db.hostelBed.findUnique({
        where: { roomId_bedNo: { roomId, bedNo } },
      });
    },

    async countBedsInRoom(roomId, tx) {
      const db = await getClient(tx);
      return db.hostelBed.count({ where: { roomId } });
    },

    async listBeds(
      { blockId, roomId, roomTypeId, genderType, status, availableOnly, skip = 0, limit = 20 } = {},
      tx
    ) {
      const db = await getClient(tx);
      const where = {};
      if (roomId) where.roomId = roomId;
      if (availableOnly) {
        where.status = HOSTEL_BED_STATUS.AVAILABLE;
        where.room = {
          status: 'ACTIVE',
          block: { active: true },
        };
      } else if (status) {
        where.status = status;
      }

      if (blockId || roomTypeId || genderType) {
        where.room = {
          ...(where.room || {}),
          ...(blockId ? { blockId } : {}),
          ...(roomTypeId ? { roomTypeId } : {}),
          ...(genderType ? { block: { ...(where.room?.block || {}), genderType } } : {}),
        };
      }

      const [items, total] = await Promise.all([
        db.hostelBed.findMany({
          where,
          include: {
            room: {
              include: {
                block: true,
                roomType: true,
              },
            },
          },
          orderBy: [{ roomId: 'asc' }, { bedNo: 'asc' }, { id: 'asc' }],
          skip,
          take: limit,
        }),
        db.hostelBed.count({ where }),
      ]);
      return { items, total };
    },

    async updateBed(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelBed.update({
        where: { id },
        data,
        include: {
          room: { include: { block: true, roomType: true } },
        },
      });
    },

    async listAllActiveBlocksWithBeds(tx) {
      const db = await getClient(tx);
      return db.hostelBlock.findMany({
        include: {
          rooms: {
            include: {
              roomType: true,
              beds: true,
            },
          },
        },
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
      });
    },

    // --- Requests ---
    async createRequest(data, tx) {
      const db = await getClient(tx);
      return db.hostelRequest.create({
        data,
        include: {
          preferredRoomType: true,
          preferredBlock: true,
        },
      });
    },

    async findRequestById(id, tx) {
      const db = await getClient(tx);
      return db.hostelRequest.findUnique({
        where: { id },
        include: {
          preferredRoomType: true,
          preferredBlock: true,
          allocation: {
            include: {
              bed: { include: { room: { include: { block: true, roomType: true } } } },
            },
          },
        },
      });
    },

    async findPendingRequest({ studentId, academicYearId, kind }, tx) {
      const db = await getClient(tx);
      return db.hostelRequest.findFirst({
        where: {
          studentId,
          academicYearId,
          kind,
          status: HOSTEL_REQUEST_STATUS.PENDING,
        },
      });
    },

    async listRequests({ kind, status, academicYearId, studentId, skip = 0, limit = 20 } = {}, tx) {
      const db = await getClient(tx);
      const where = {};
      if (kind) where.kind = kind;
      if (status) where.status = status;
      if (academicYearId) where.academicYearId = academicYearId;
      if (studentId) where.studentId = studentId;

      const [items, total] = await Promise.all([
        db.hostelRequest.findMany({
          where,
          include: {
            preferredRoomType: true,
            preferredBlock: true,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.hostelRequest.count({ where }),
      ]);
      return { items, total };
    },

    async updateRequest(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelRequest.update({
        where: { id },
        data,
        include: {
          preferredRoomType: true,
          preferredBlock: true,
        },
      });
    },

    async closePendingRequestsOnVacate({ studentId, allocationId, decidedBy, reason, excludeRequestId }, tx) {
      const db = await getClient(tx);
      const where = {
        status: HOSTEL_REQUEST_STATUS.PENDING,
        OR: [
          { allocationId },
          { studentId },
        ],
      };
      if (excludeRequestId) {
        where.NOT = { id: excludeRequestId };
      }
      return db.hostelRequest.updateMany({
        where,
        data: {
          status: HOSTEL_REQUEST_STATUS.CANCELLED,
          decidedBy,
          decisionReason: reason,
          decidedAt: new Date(),
        },
      });
    },

    async countPendingRequests(tx) {
      const db = await getClient(tx);
      return db.hostelRequest.count({
        where: { status: HOSTEL_REQUEST_STATUS.PENDING },
      });
    },

    // --- Allocations ---
    async createAllocation(data, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.create({
        data,
        include: {
          bed: {
            include: {
              room: {
                include: {
                  block: true,
                  roomType: true,
                },
              },
            },
          },
        },
      });
    },

    async findAllocationById(id, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.findUnique({
        where: { id },
        include: {
          bed: {
            include: {
              room: {
                include: {
                  block: true,
                  roomType: true,
                },
              },
            },
          },
        },
      });
    },

    async findActiveAllocationByStudent(studentId, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.findFirst({
        where: {
          studentId,
          status: HOSTEL_ALLOCATION_STATUS.ACTIVE,
        },
        include: {
          bed: {
            include: {
              room: {
                include: {
                  block: true,
                  roomType: true,
                },
              },
            },
          },
        },
      });
    },

    async findActiveAllocationByBed(bedId, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.findFirst({
        where: {
          bedId,
          status: HOSTEL_ALLOCATION_STATUS.ACTIVE,
        },
      });
    },

    async findAllocationByStudentAndYear(studentId, academicYearId, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.findFirst({
        where: {
          studentId,
          academicYearId,
          status: { in: [HOSTEL_ALLOCATION_STATUS.ACTIVE, HOSTEL_ALLOCATION_STATUS.TRANSFERRED] },
        },
      });
    },

    async listAllocations(
      { status, academicYearId, studentId, blockId, roomId, skip = 0, limit = 20 } = {},
      tx
    ) {
      const db = await getClient(tx);
      const where = {};
      if (status) where.status = status;
      if (academicYearId) where.academicYearId = academicYearId;
      if (studentId) where.studentId = studentId;
      if (blockId || roomId) {
        where.bed = {
          ...(roomId ? { roomId } : {}),
          ...(blockId ? { room: { blockId } } : {}),
        };
      }

      const [items, total] = await Promise.all([
        db.hostelAllocation.findMany({
          where,
          include: {
            bed: {
              include: {
                room: {
                  include: {
                    block: true,
                    roomType: true,
                  },
                },
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.hostelAllocation.count({ where }),
      ]);
      return { items, total };
    },

    async updateAllocation(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.update({
        where: { id },
        data,
        include: {
          bed: {
            include: {
              room: {
                include: {
                  block: true,
                  roomType: true,
                },
              },
            },
          },
        },
      });
    },

    async countActiveAllocations(tx) {
      const db = await getClient(tx);
      return db.hostelAllocation.count({
        where: { status: HOSTEL_ALLOCATION_STATUS.ACTIVE },
      });
    },

    // --- Fines ---
    async createFine(data, tx) {
      const db = await getClient(tx);
      return db.hostelFine.create({ data });
    },

    async findFineById(id, tx) {
      const db = await getClient(tx);
      return db.hostelFine.findUnique({ where: { id } });
    },

    async listFines({ studentId, allocationId, status, skip = 0, limit = 20 } = {}, tx) {
      const db = await getClient(tx);
      const where = {};
      if (studentId) where.studentId = studentId;
      if (allocationId) where.allocationId = allocationId;
      if (status) where.status = status;

      const [items, total] = await Promise.all([
        db.hostelFine.findMany({
          where,
          orderBy: [{ imposedOn: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        db.hostelFine.count({ where }),
      ]);
      return { items, total };
    },

    async updateFine(id, data, tx) {
      const db = await getClient(tx);
      return db.hostelFine.update({ where: { id }, data });
    },

    // --- Settings ---
    async getSetting(key, tx) {
      const db = await getClient(tx);
      const existing = await db.hostelSetting.findUnique({ where: { key } });
      if (existing) return existing;
      const fallback = HOSTEL_DEFAULT_SETTINGS[key];
      if (!fallback) return null;
      return { key, value: fallback.value, description: fallback.description, isDefault: true };
    },

    async listSettings(tx) {
      const db = await getClient(tx);
      const stored = await db.hostelSetting.findMany({ orderBy: { key: 'asc' } });
      const byKey = new Map(stored.map((s) => [s.key, s]));
      for (const [key, def] of Object.entries(HOSTEL_DEFAULT_SETTINGS)) {
        if (!byKey.has(key)) {
          byKey.set(key, { key, value: def.value, description: def.description, isDefault: true });
        }
      }
      return Array.from(byKey.values()).sort((a, b) => a.key.localeCompare(b.key));
    },

    async upsertSetting(key, { value, description }, tx) {
      const db = await getClient(tx);
      const resolvedDescription =
        description || HOSTEL_DEFAULT_SETTINGS[key]?.description || `Hostel setting ${key}`;
      return db.hostelSetting.upsert({
        where: { key },
        create: { key, value, description: resolvedDescription },
        update: { value, ...(description ? { description } : {}) },
      });
    },
  };
}

export const hostelRepository = createHostelRepository();
