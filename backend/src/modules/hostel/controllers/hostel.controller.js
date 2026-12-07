import { sendSuccess } from '../../../common/responses/apiResponse.js';
import { hostelService as defaultHostelService } from '../services/hostel.service.js';

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function createHostelController(service = defaultHostelService) {
  return {
    health: asyncHandler(async (_req, res) => {
      return sendSuccess(res, { module: 'hostel', status: 'ready' }, 'Hostel module ready');
    }),

    // --- Blocks ---
    listBlocks: asyncHandler(async (req, res) => {
      const data = await service.listBlocks(req.query);
      return sendSuccess(res, data, 'Hostel blocks fetched');
    }),

    createBlock: asyncHandler(async (req, res) => {
      const data = await service.createBlock(req.body, req.user);
      return sendSuccess(res, data, 'Hostel block created', 201);
    }),

    updateBlock: asyncHandler(async (req, res) => {
      const data = await service.updateBlock(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel block updated');
    }),

    // --- Room Types ---
    listRoomTypes: asyncHandler(async (req, res) => {
      const data = await service.listRoomTypes(req.query);
      return sendSuccess(res, data, 'Hostel room types fetched');
    }),

    createRoomType: asyncHandler(async (req, res) => {
      const data = await service.createRoomType(req.body, req.user);
      return sendSuccess(res, data, 'Hostel room type created', 201);
    }),

    updateRoomType: asyncHandler(async (req, res) => {
      const data = await service.updateRoomType(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel room type updated');
    }),

    // --- Rooms ---
    listRooms: asyncHandler(async (req, res) => {
      const data = await service.listRooms(req.query);
      return sendSuccess(res, data, 'Hostel rooms fetched');
    }),

    createRoom: asyncHandler(async (req, res) => {
      const data = await service.createRoom(req.body, req.user);
      return sendSuccess(res, data, 'Hostel room created with beds', 201);
    }),

    updateRoom: asyncHandler(async (req, res) => {
      const data = await service.updateRoom(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel room updated');
    }),

    importRoomsCsv: asyncHandler(async (req, res) => {
      const data = await service.importRoomsCsv(req.body.csv, req.user);
      return sendSuccess(res, data, `Imported ${data.importedCount} hostel room(s)`, 201);
    }),

    // --- Beds & Vacancy ---
    listBeds: asyncHandler(async (req, res) => {
      const data = await service.listBeds(req.query);
      return sendSuccess(res, data, 'Hostel beds fetched');
    }),

    createBed: asyncHandler(async (req, res) => {
      const data = await service.createBed(req.body, req.user);
      return sendSuccess(res, data, 'Hostel bed created', 201);
    }),

    updateBed: asyncHandler(async (req, res) => {
      const data = await service.updateBed(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel bed updated');
    }),

    suggestBeds: asyncHandler(async (req, res) => {
      const data = await service.suggestBeds(req.query);
      return sendSuccess(res, { items: data }, 'Hostel bed suggestions generated');
    }),

    getVacancySummary: asyncHandler(async (_req, res) => {
      const data = await service.getVacancySummary();
      return sendSuccess(res, data, 'Hostel vacancy summary fetched');
    }),

    // --- Requests ---
    submitRequest: asyncHandler(async (req, res) => {
      const data = await service.submitRequest(req.body, req.user);
      return sendSuccess(res, data, 'Hostel request submitted', 201);
    }),

    listOwnRequests: asyncHandler(async (req, res) => {
      const data = await service.listOwnRequests(req.query, req.user);
      return sendSuccess(res, data, 'Student hostel requests fetched');
    }),

    cancelOwnRequest: asyncHandler(async (req, res) => {
      const data = await service.cancelOwnRequest(req.params.id, req.user);
      return sendSuccess(res, data, 'Hostel request cancelled');
    }),

    listRequests: asyncHandler(async (req, res) => {
      const data = await service.listRequests(req.query);
      return sendSuccess(res, data, 'Hostel requests fetched');
    }),

    rejectRequest: asyncHandler(async (req, res) => {
      const data = await service.rejectRequest(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel request rejected');
    }),

    // --- Allocations, Transfers, Vacate, Renewal ---
    listAllocations: asyncHandler(async (req, res) => {
      const data = await service.listAllocations(req.query);
      return sendSuccess(res, data, 'Hostel allocations fetched');
    }),

    getAllocationById: asyncHandler(async (req, res) => {
      const data = await service.getAllocationById(req.params.id);
      return sendSuccess(res, data, 'Hostel allocation fetched');
    }),

    getOwnAllocation: asyncHandler(async (req, res) => {
      const data = await service.getOwnAllocation(req.user);
      return sendSuccess(res, data, 'Current hostel allocation fetched');
    }),

    allocateBed: asyncHandler(async (req, res) => {
      const data = await service.allocateBed(req.body, req.user);
      return sendSuccess(res, data, 'Hostel bed allocated and fee demands generated', 201);
    }),

    transferAllocation: asyncHandler(async (req, res) => {
      const data = await service.transferAllocation(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel room transfer completed', 201);
    }),

    vacateAllocation: asyncHandler(async (req, res) => {
      const data = await service.vacateAllocation(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel allocation vacated and bed released');
    }),

    renewAllocation: asyncHandler(async (req, res) => {
      const data = await service.renewAllocation(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel allocation renewed for new academic year', 201);
    }),

    // --- Fines & Dues ---
    listFines: asyncHandler(async (req, res) => {
      const data = await service.listFines(req.query);
      return sendSuccess(res, data, 'Hostel fines fetched');
    }),

    listOwnFines: asyncHandler(async (req, res) => {
      const data = await service.listOwnFines(req.query, req.user);
      return sendSuccess(res, data, 'Student hostel fines fetched');
    }),

    imposeFine: asyncHandler(async (req, res) => {
      const data = await service.imposeFine(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel fine imposed and fee demand created', 201);
    }),

    cancelFine: asyncHandler(async (req, res) => {
      const data = await service.cancelFine(req.params.id, req.body, req.user);
      return sendSuccess(res, data, 'Hostel fine cancelled');
    }),

    getAllocationDues: asyncHandler(async (req, res) => {
      const data = await service.getAllocationDues(req.params.id);
      return sendSuccess(res, data, 'Allocation hostel dues fetched');
    }),

    getOwnHostelDues: asyncHandler(async (req, res) => {
      const data = await service.getOwnHostelDues(req.user);
      return sendSuccess(res, data, 'Student hostel dues fetched');
    }),

    // --- Settings ---
    listSettings: asyncHandler(async (_req, res) => {
      const data = await service.listSettings();
      return sendSuccess(res, { items: data }, 'Hostel settings fetched');
    }),

    updateSetting: asyncHandler(async (req, res) => {
      const data = await service.updateSetting(req.params.key, req.body, req.user);
      return sendSuccess(res, data, 'Hostel setting updated');
    }),
  };
}

export const hostelController = createHostelController();
