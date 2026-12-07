import { requireRole } from '../../../common/auth/clerkAuth.js';
import { ROLES } from '../../../common/constants/roles.js';
import { unauthorized } from '../../../common/errors/AppError.js';
import { validateRequest } from '../../../common/middleware/validateRequest.js';
import {
  HOSTEL_STAFF_READ_ROLES,
  HOSTEL_STUDENT_ROLES,
  HOSTEL_WARDEN_ROLES,
} from '../constants/hostel.constants.js';
import { createHostelController } from '../controllers/hostel.controller.js';
import { hostelService as defaultHostelService } from '../services/hostel.service.js';
import { hostelValidations as v } from '../validations/hostel.validation.js';

/**
 * Fail-closed auth guard used when no upstream Clerk+Core local identity middleware is attached.
 */
export function requireAuthenticatedUser(req, _res, next) {
  if (!req.user || !req.user.id || !req.user.role) {
    return next(unauthorized('Authentication required'));
  }
  return next();
}

export function registerHostelRoutes(
  router,
  { service = defaultHostelService, auth = requireAuthenticatedUser } = {}
) {
  const controller = createHostelController(service);

  const authMiddlewares = Array.isArray(auth) ? auth : [auth];
  const wardenOnly = requireRole(...HOSTEL_WARDEN_ROLES);
  const staffRead = requireRole(...HOSTEL_STAFF_READ_ROLES);
  const availabilityRead = requireRole(...HOSTEL_STAFF_READ_ROLES, ROLES.STUDENT);
  const studentOnly = requireRole(...HOSTEL_STUDENT_ROLES);

  const idParam = validateRequest(v.idParam, 'params');
  const settingKeyParam = validateRequest(v.settingKeyParam, 'params');

  // Public health check
  router.get('/health', controller.health);

  // --- Inventory: Blocks ---
  router.get(
    '/blocks',
    ...authMiddlewares,
    availabilityRead,
    validateRequest(v.listBlocksQuery, 'query'),
    controller.listBlocks
  );
  router.post(
    '/blocks',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.createBlock, 'body'),
    controller.createBlock
  );
  router.patch(
    '/blocks/:id',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.updateBlock, 'body'),
    controller.updateBlock
  );

  // --- Inventory: Room Types ---
  router.get(
    '/room-types',
    ...authMiddlewares,
    availabilityRead,
    validateRequest(v.listRoomTypesQuery, 'query'),
    controller.listRoomTypes
  );
  router.post(
    '/room-types',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.createRoomType, 'body'),
    controller.createRoomType
  );
  router.patch(
    '/room-types/:id',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.updateRoomType, 'body'),
    controller.updateRoomType
  );

  // --- Inventory: Rooms ---
  router.get(
    '/rooms',
    ...authMiddlewares,
    staffRead,
    validateRequest(v.listRoomsQuery, 'query'),
    controller.listRooms
  );
  router.post(
    '/rooms',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.createRoom, 'body'),
    controller.createRoom
  );
  router.post(
    '/rooms/import-csv',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.importRoomsCsv, 'body'),
    controller.importRoomsCsv
  );
  router.patch(
    '/rooms/:id',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.updateRoom, 'body'),
    controller.updateRoom
  );

  // --- Inventory: Beds & Vacancy Tracking ---
  router.get(
    '/beds/suggestions',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.bedSuggestionsQuery, 'query'),
    controller.suggestBeds
  );
  router.get(
    '/beds',
    ...authMiddlewares,
    staffRead,
    validateRequest(v.listBedsQuery, 'query'),
    controller.listBeds
  );
  router.post(
    '/beds',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.createBed, 'body'),
    controller.createBed
  );
  router.patch(
    '/beds/:id',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.updateBed, 'body'),
    controller.updateBed
  );
  router.get('/vacancy/summary', ...authMiddlewares, availabilityRead, controller.getVacancySummary);

  // --- Student Self-Service ---
  router.post(
    '/requests',
    ...authMiddlewares,
    studentOnly,
    validateRequest(v.createRequest, 'body'),
    controller.submitRequest
  );
  router.get(
    '/me/requests',
    ...authMiddlewares,
    studentOnly,
    validateRequest(v.listRequestsQuery, 'query'),
    controller.listOwnRequests
  );
  router.patch(
    '/me/requests/:id/cancel',
    ...authMiddlewares,
    studentOnly,
    idParam,
    controller.cancelOwnRequest
  );
  router.get('/me/allocation', ...authMiddlewares, studentOnly, controller.getOwnAllocation);
  router.get(
    '/me/fines',
    ...authMiddlewares,
    studentOnly,
    validateRequest(v.listFinesQuery, 'query'),
    controller.listOwnFines
  );
  router.get('/me/dues', ...authMiddlewares, studentOnly, controller.getOwnHostelDues);

  // --- Staff Request Management ---
  router.get(
    '/requests',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.listRequestsQuery, 'query'),
    controller.listRequests
  );
  router.post(
    '/requests/:id/reject',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.rejectRequest, 'body'),
    controller.rejectRequest
  );

  // --- Allocations, Room Transfer, Vacate, Renewal ---
  router.get(
    '/allocations',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.listAllocationsQuery, 'query'),
    controller.listAllocations
  );
  router.get('/allocations/:id', ...authMiddlewares, wardenOnly, idParam, controller.getAllocationById);
  router.get(
    '/allocations/:id/dues',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    controller.getAllocationDues
  );
  router.post(
    '/allocations',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.createAllocation, 'body'),
    controller.allocateBed
  );
  router.post(
    '/allocations/:id/transfer',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.transferAllocation, 'body'),
    controller.transferAllocation
  );
  router.post(
    '/allocations/:id/vacate',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.vacateAllocation, 'body'),
    controller.vacateAllocation
  );
  router.post(
    '/allocations/:id/renew',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.renewAllocation, 'body'),
    controller.renewAllocation
  );

  // --- Hostel Fines ---
  router.get(
    '/fines',
    ...authMiddlewares,
    wardenOnly,
    validateRequest(v.listFinesQuery, 'query'),
    controller.listFines
  );
  router.post(
    '/allocations/:id/fines',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.imposeFine, 'body'),
    controller.imposeFine
  );
  router.patch(
    '/fines/:id/cancel',
    ...authMiddlewares,
    wardenOnly,
    idParam,
    validateRequest(v.cancelFine, 'body'),
    controller.cancelFine
  );

  // --- Settings ---
  router.get('/settings', ...authMiddlewares, wardenOnly, controller.listSettings);
  router.patch(
    '/settings/:key',
    ...authMiddlewares,
    wardenOnly,
    settingKeyParam,
    validateRequest(v.updateSetting, 'body'),
    controller.updateSetting
  );

  return router;
}
