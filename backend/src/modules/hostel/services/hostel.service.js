import { hostelRepository as defaultHostelRepository } from '../repositories/hostel.repository.js';
import { createInventoryService } from './inventory.service.js';
import { createRequestService } from './request.service.js';
import { createAllocationService } from './allocation.service.js';
import { createFinesService } from './fines.service.js';

function createLazyPublicService(loader, exportName) {
  let cached = null;
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === 'symbol' || prop === 'then') return undefined;
        return async (...args) => {
          if (!cached) {
            const mod = await loader();
            cached = mod[exportName];
          }
          if (typeof cached?.[prop] !== 'function') {
            throw new Error(`${exportName}.${String(prop)} is not available`);
          }
          return cached[prop](...args);
        };
      },
    }
  );
}

const defaultCoreService = createLazyPublicService(() => import('../../core/index.js'), 'coreService');
const defaultFeesService = createLazyPublicService(() => import('../../fees/index.js'), 'feesService');

export function createHostelService({
  repository = defaultHostelRepository,
  coreService = defaultCoreService,
  feesService = defaultFeesService,
  nowFn = () => new Date(),
} = {}) {
  const inventory = createInventoryService({ repository, coreService });
  const requests = createRequestService({ repository, coreService });
  const allocations = createAllocationService({ repository, coreService, feesService, nowFn });
  const fines = createFinesService({ repository, coreService, feesService, nowFn });

  return {
    // --- Public Cross-Module Contracts (Revision 0.3) ---
    // Portal reads hostel.getAllocation(studentId)
    async getAllocation(studentId) {
      return allocations.getAllocationForStudent(studentId);
    },

    // Admin Dashboard reads hostel.getHostelSummary() (counts only, zero money)
    async getHostelSummary() {
      return inventory.getVacancySummary();
    },

    // --- Inventory & Vacancy Tracking ---
    listBlocks: inventory.listBlocks,
    createBlock: inventory.createBlock,
    updateBlock: inventory.updateBlock,

    listRoomTypes: inventory.listRoomTypes,
    createRoomType: inventory.createRoomType,
    updateRoomType: inventory.updateRoomType,

    listRooms: inventory.listRooms,
    createRoom: inventory.createRoom,
    updateRoom: inventory.updateRoom,
    importRoomsCsv: inventory.importRoomsCsv,

    listBeds: inventory.listBeds,
    createBed: inventory.createBed,
    updateBed: inventory.updateBed,
    getVacancySummary: inventory.getVacancySummary,
    suggestBeds: inventory.suggestBeds,

    listSettings: inventory.listSettings,
    updateSetting: inventory.updateSetting,

    // --- Requests (Allocation, Room Change, Vacate) ---
    submitRequest: requests.submitRequest,
    listOwnRequests: requests.listOwnRequests,
    cancelOwnRequest: requests.cancelOwnRequest,
    listRequests: requests.listRequests,
    rejectRequest: requests.rejectRequest,

    // --- Allocations, Transfer, Vacate, Renewal ---
    listAllocations: allocations.listAllocations,
    getAllocationById: allocations.getAllocationById,
    getOwnAllocation: allocations.getOwnAllocation,
    allocateBed: allocations.allocateBed,
    transferAllocation: allocations.transferAllocation,
    vacateAllocation: allocations.vacateAllocation,
    renewAllocation: allocations.renewAllocation,

    // --- Fines & Hostel Dues Integration ---
    imposeFine: fines.imposeFine,
    cancelFine: fines.cancelFine,
    listFines: fines.listFines,
    listOwnFines: fines.listOwnFines,
    getAllocationDues: fines.getAllocationDues,
    getOwnHostelDues: fines.getOwnHostelDues,
  };
}

export const hostelService = createHostelService();
