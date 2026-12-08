import test from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { ROLES } from '../src/common/constants/roles.js';
import {
  HOSTEL_ERROR_CODES,
  HOSTEL_FINE_STATUS,
  HOSTEL_GENDER,
  HOSTEL_ROOM_STATUS,
} from '../src/modules/hostel/constants/hostel.constants.js';
import { registerHostelRoutes } from '../src/modules/hostel/routes/hostel.routeRegistry.js';
import { createHostelTestHarness } from './helpers/hostelTestHarness.js';

const WARDEN = { id: 900, role: ROLES.WARDEN };
const STUDENT_USER = { id: 101, role: ROLES.STUDENT };

function createMockRouter() {
  const routes = [];
  const register = (method) => (path, ...handlers) => {
    routes.push({ method, path, handlers });
  };
  return {
    routes,
    get: register('GET'),
    post: register('POST'),
    patch: register('PATCH'),
  };
}

async function dispatchRoute(router, { method, path, user = null, body = {}, query = {}, params = {} }) {
  const route = router.routes.find((r) => r.method === method && r.path === path);
  assert.ok(route, `Expected route ${method} ${path} to be registered`);

  const req = { user, body, query, params, headers: {} };
  const res = {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    },
  };

  let idx = 0;
  async function next(err) {
    if (err) {
      errorHandler(err, req, res, () => {});
      return;
    }
    const handler = route.handlers[idx++];
    if (!handler) return;
    await handler(req, res, next);
  }

  await next();
  return res;
}

test('Acceptance: impose fine creates HOSTEL_FINE demand, unpaid fine cancels cleanly, paid fine cancellation is refused', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const block = await harness.service.createBlock(
    { code: 'BH1', name: 'Boys Block', genderType: HOSTEL_GENDER.MALE, active: true },
    WARDEN
  );
  const rt = await harness.service.createRoomType(
    {
      code: 'DBL',
      name: 'Double',
      capacity: 2,
      annualRent: '30000.00',
      annualMessCharge: '20000.00',
      active: true,
    },
    WARDEN
  );
  const room = await harness.service.createRoom(
    { blockId: block.id, roomNo: '101', floor: 1, roomTypeId: rt.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );
  const alloc = await harness.service.allocateBed(
    { studentId: 1, bedId: room.beds[0].id, academicYearId: 2026 },
    WARDEN
  );

  // Impose Fine 1 (will be cancelled while unpaid)
  const fine1 = await harness.service.imposeFine(
    alloc.allocation.id,
    { amount: '500.00', reason: 'Late entry after curfew', dueDate: '2026-08-20' },
    WARDEN
  );
  assert.ok(fine1.demandId);
  assert.equal(fine1.fine.status, HOSTEL_FINE_STATUS.IMPOSED);
  assert.equal(fine1.fine.paymentStatus, 'PENDING');

  // Cancel Fine 1 cleanly
  const cancelled = await harness.service.cancelFine(
    fine1.fine.id,
    { reason: 'Approved medical exemption' },
    WARDEN
  );
  assert.equal(cancelled.status, HOSTEL_FINE_STATUS.CANCELLED);
  assert.equal(cancelled.demandStatus, 'CANCELLED');

  // Impose Fine 2 and mark it PAID in Fees
  const fine2 = await harness.service.imposeFine(
    alloc.allocation.id,
    { amount: '1200.00', reason: 'Window glass damage', dueDate: '2026-08-25' },
    WARDEN
  );
  harness.markDemandPaid(fine2.demandId);

  // Attempting to cancel a PAID fine is refused with 409
  await assert.rejects(
    () => harness.service.cancelFine(fine2.fine.id, { reason: 'Trying to cancel paid fine' }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.FINE_PAID_CANNOT_CANCEL
  );

  // Live dues endpoint reflects room + mess + paid fine accurately
  const dues = await harness.service.getAllocationDues(alloc.allocation.id);
  assert.equal(dues.roomRent.amount, '30000.00');
  assert.equal(dues.messCharge.amount, '20000.00');
  assert.equal(dues.totals.billedAmount, '51200.00');
  assert.equal(dues.totals.paidAmount, '1200.00');
  assert.equal(dues.totals.pendingAmount, '50000.00');

  // Portal read contract hostel.getAllocation(studentId)
  const portalCard = await harness.service.getAllocation(1);
  assert.equal(portalCard.id, alloc.allocation.id);
  assert.equal(portalCard.bed.room.roomNo, '101');
  assert.equal(portalCard.dues.available, true);
});

test('Hostel routes enforce authentication, RBAC roles, payload validation, and standard envelopes', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const router = createMockRouter();
  registerHostelRoutes(router, { service: harness.service });

  // Public health endpoint works without auth
  const healthRes = await dispatchRoute(router, { method: 'GET', path: '/health' });
  assert.equal(healthRes.statusCode, 200);
  assert.equal(healthRes.payload.success, true);

  // Unauthenticated access fails closed with 401
  const unauthRes = await dispatchRoute(router, { method: 'GET', path: '/blocks' });
  assert.equal(unauthRes.statusCode, 401);
  assert.equal(unauthRes.payload.success, false);

  // Student cannot create a block (403)
  const forbiddenRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/blocks',
    user: STUDENT_USER,
    body: { code: 'BH1', name: 'Boys Block', genderType: 'MALE' },
  });
  assert.equal(forbiddenRes.statusCode, 403);

  // Warden creates block (201)
  const createRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/blocks',
    user: WARDEN,
    body: { code: 'bh1', name: 'Boys Block 1', genderType: 'MALE' },
  });
  assert.equal(createRes.statusCode, 201);
  assert.equal(createRes.payload.success, true);
  assert.equal(createRes.payload.data.code, 'BH1');

  // Validation rejects invalid block payload (400)
  const badRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/blocks',
    user: WARDEN,
    body: { code: 'X', name: '', genderType: 'OTHER' },
  });
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.payload.error.code, 'VALIDATION_ERROR');

  // Student can submit own hostel request via POST /requests
  const rtRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/room-types',
    user: WARDEN,
    body: {
      code: 'DBL',
      name: 'Double Sharing',
      capacity: 2,
      annualRent: '32000.00',
      annualMessCharge: '22000.00',
    },
  });
  assert.equal(rtRes.statusCode, 201);

  const reqRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/requests',
    user: STUDENT_USER,
    body: {
      academicYearId: 2026,
      roomTypeId: rtRes.payload.data.id,
      preferredBlockId: createRes.payload.data.id,
      remark: 'Need hostel near engineering wing',
    },
  });
  assert.equal(reqRes.statusCode, 201);
  assert.equal(reqRes.payload.data.request.status, 'PENDING');

  // Student reads own requests via GET /me/requests
  const myReqRes = await dispatchRoute(router, {
    method: 'GET',
    path: '/me/requests',
    user: STUDENT_USER,
  });
  assert.equal(myReqRes.statusCode, 200);
  assert.equal(myReqRes.payload.data.total, 1);

  // Warden rejects request with reason via POST /requests/:id/reject
  const rejectRes = await dispatchRoute(router, {
    method: 'POST',
    path: '/requests/:id/reject',
    user: WARDEN,
    params: { id: String(reqRes.payload.data.request.id) },
    body: { reason: 'Incomplete verification documents' },
  });
  assert.equal(rejectRes.statusCode, 200);
  assert.equal(rejectRes.payload.data.request.status, 'REJECTED');
});
