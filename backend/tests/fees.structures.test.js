import test from 'node:test';
import assert from 'node:assert/strict';
import { feesValidations } from '../src/modules/fees/validations/fees.validation.js';
import { validateRequest } from '../src/common/middleware/validateRequest.js';
import { requireRole } from '../src/common/auth/clerkAuth.js';
import { ROLES } from '../src/common/constants/roles.js';
import { feesController } from '../src/modules/fees/controllers/fees.controller.js';
import { feesService } from '../src/modules/fees/services/fees.service.js';
import { feesRepository } from '../src/modules/fees/repositories/fees.repository.js';
import { coreService } from '../src/modules/core/index.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

// 1. Validation tests
test('createStructureBody rejects invalid calendar date 2026-02-31', () => {
  const result = feesValidations.createStructureBody.safeParse({
    courseId: 1,
    academicYearId: 1,
    termId: 1,
    category: 'GENERAL',
    type: 'TUITION',
    amount: 50000,
    dueDate: '2026-02-31',
  });
  assert.equal(result.success, false);
});

test('createStructureBody rejects string courseId', () => {
  const result = feesValidations.createStructureBody.safeParse({
    courseId: '1',
    academicYearId: 1,
    termId: 1,
    category: 'GENERAL',
    type: 'TUITION',
    amount: 50000,
    dueDate: '2026-08-15',
  });
  assert.equal(result.success, false);
});

test('updateStructureBody rejects empty body', () => {
  const result = feesValidations.updateStructureBody.safeParse({});
  assert.equal(result.success, false);
});

test('validateRequest stores parsed query in req.validatedQuery', () => {
  const req = { query: { page: '2', limit: '10', courseId: '3' } };
  let nextErr = null;
  validateRequest(feesValidations.listStructuresQuery, 'query')(req, {}, (err) => {
    nextErr = err;
  });
  assert.equal(nextErr, undefined);
  assert.deepEqual(req.validatedQuery, { page: 2, limit: 10, courseId: 3 });
});

// 2. Authorization tests
test('requireRole(ACCOUNTANT) rejects STUDENT and allows ACCOUNTANT', () => {
  let studentErr = null;
  requireRole(ROLES.ACCOUNTANT)({ user: { id: 1, role: ROLES.STUDENT } }, {}, (err) => {
    studentErr = err;
  });
  assert.equal(studentErr.statusCode, 403);

  let accountantErr = null;
  requireRole(ROLES.ACCOUNTANT)({ user: { id: 2, role: ROLES.ACCOUNTANT } }, {}, (err) => {
    accountantErr = err;
  });
  assert.equal(accountantErr, undefined);
});

test('requireRole(ACCOUNTANT, ADMIN) allows ADMIN', () => {
  let adminErr = null;
  requireRole(ROLES.ACCOUNTANT, ROLES.ADMIN)(
    { user: { id: 3, role: ROLES.ADMIN } },
    {},
    (err) => {
      adminErr = err;
    }
  );
  assert.equal(adminErr, undefined);
});

// 3. Service scope validation & mocked DB operations
test('createFeeStructure rejects TUITION without termId with 422', async () => {
  await assert.rejects(
    () =>
      feesService.createFeeStructure({
        courseId: 1,
        academicYearId: 1,
        termId: null,
        category: 'GENERAL',
        type: 'TUITION',
        amount: 50000,
        dueDate: '2026-08-15',
        actorUserId: 10,
      }),
    (err) => err.statusCode === 422
  );
});

test('createFeeStructure rejects HOSTEL_ROOM with termId with 422', async () => {
  await assert.rejects(
    () =>
      feesService.createFeeStructure({
        courseId: 1,
        academicYearId: 1,
        termId: 2,
        category: 'GENERAL',
        type: 'HOSTEL_ROOM',
        amount: 30000,
        dueDate: '2026-08-15',
        actorUserId: 10,
      }),
    (err) => err.statusCode === 422
  );
});

test('createFeeStructure creates structure and writes audit log in caller tx', async (t) => {
  const fakeCreated = { id: 42, feeType: 'TUITION', amount: '50000.00' };
  const fakeTx = {};

  t.mock.method(feesRepository.feeStructure, 'create', async () => fakeCreated);
  const auditMock = t.mock.method(coreService, 'writeAuditLog', async () => ({ id: 99 }));

  const result = await feesService.createFeeStructure(
    {
      courseId: 1,
      academicYearId: 1,
      termId: 1,
      category: 'GENERAL',
      type: 'TUITION',
      amount: 50000,
      dueDate: '2026-08-15',
      actorUserId: 10,
    },
    fakeTx
  );

  assert.deepEqual(result, fakeCreated);
  assert.equal(auditMock.mock.callCount(), 1);
  assert.equal(auditMock.mock.calls[0].arguments[1].userId, 10);
});

test('listFeeStructures returns paginated items and total', async (t) => {
  t.mock.method(feesRepository.feeStructure, 'list', async () => [{ id: 1 }, { id: 2 }]);
  t.mock.method(feesRepository.feeStructure, 'count', async () => 12);

  const result = await feesService.listFeeStructures({ page: 1, limit: 2, courseId: 1 });
  assert.deepEqual(result, { items: [{ id: 1 }, { id: 2 }], page: 1, limit: 2, total: 12 });
});

test('feesController.createStructure passes req.user.id as actorUserId and returns 201', async (t) => {
  const serviceMock = t.mock.method(feesService, 'createFeeStructure', async (data) => ({
    id: 7,
    ...data,
  }));
  const req = {
    user: { id: 55, role: ROLES.ACCOUNTANT },
    body: {
      courseId: 1,
      academicYearId: 1,
      termId: 1,
      category: 'GENERAL',
      type: 'TUITION',
      amount: 50000,
      dueDate: '2026-08-15',
    },
  };
  const res = createMockRes();

  await feesController.createStructure(req, res, () => {});
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(serviceMock.mock.calls[0].arguments[0].actorUserId, 55);
});

test('feesController.listStructures uses req.validatedQuery', async (t) => {
  const serviceMock = t.mock.method(feesService, 'listFeeStructures', async () => ({
    items: [],
    page: 2,
    limit: 10,
    total: 0,
  }));
  const req = { validatedQuery: { page: 2, limit: 10 } };
  const res = createMockRes();

  await feesController.listStructures(req, res, () => {});
  assert.equal(res.statusCode, 200);
  assert.deepEqual(serviceMock.mock.calls[0].arguments[0], { page: 2, limit: 10 });
});

test('feesController.updateStructure passes req.params.id and req.user.id', async (t) => {
  const serviceMock = t.mock.method(feesService, 'updateFeeStructure', async (id, data) => ({
    id,
    ...data,
  }));
  const req = {
    params: { id: 9 },
    user: { id: 55, role: ROLES.ACCOUNTANT },
    body: { active: false },
  };
  const res = createMockRes();

  await feesController.updateStructure(req, res, () => {});
  assert.equal(res.statusCode, 200);
  assert.equal(serviceMock.mock.calls[0].arguments[0], 9);
  assert.equal(serviceMock.mock.calls[0].arguments[1].actorUserId, 55);
});
