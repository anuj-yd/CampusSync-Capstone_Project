import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/common/errors/AppError.js';
import {
  HOSTEL_ALLOCATION_STATUS,
  HOSTEL_BED_STATUS,
  HOSTEL_ERROR_CODES,
  HOSTEL_GENDER,
  HOSTEL_REQUEST_KIND,
  HOSTEL_REQUEST_STATUS,
  HOSTEL_ROOM_STATUS,
} from '../src/modules/hostel/constants/hostel.constants.js';
import { createHostelTestHarness } from './helpers/hostelTestHarness.js';

const WARDEN = { id: 900, role: 'WARDEN' };

async function setupBaseInventory(harness) {
  const boysBlock = await harness.service.createBlock(
    { code: 'BH1', name: 'Boys Block 1', genderType: HOSTEL_GENDER.MALE, active: true },
    WARDEN
  );
  const girlsBlock = await harness.service.createBlock(
    { code: 'GH1', name: 'Girls Block 1', genderType: HOSTEL_GENDER.FEMALE, active: true },
    WARDEN
  );
  const doubleStandard = await harness.service.createRoomType(
    {
      code: 'DBL_STD',
      name: 'Double Standard',
      capacity: 2,
      annualRent: '36000.00',
      annualMessCharge: '24000.00',
      active: true,
    },
    WARDEN
  );
  const doubleAltSamePrice = await harness.service.createRoomType(
    {
      code: 'DBL_WINGB',
      name: 'Double Wing B',
      capacity: 2,
      annualRent: '36000.00',
      annualMessCharge: '24000.00',
      active: true,
    },
    WARDEN
  );
  const singlePremium = await harness.service.createRoomType(
    {
      code: 'SGL_PRM',
      name: 'Single Premium',
      capacity: 1,
      annualRent: '60000.00',
      annualMessCharge: '24000.00',
      active: true,
    },
    WARDEN
  );

  const bRoom1 = await harness.service.createRoom(
    { blockId: boysBlock.id, roomNo: 'B-101', floor: 1, roomTypeId: doubleStandard.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );
  const bRoom2 = await harness.service.createRoom(
    { blockId: boysBlock.id, roomNo: 'B-102', floor: 1, roomTypeId: doubleAltSamePrice.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );
  const bRoomPremium = await harness.service.createRoom(
    { blockId: boysBlock.id, roomNo: 'B-201', floor: 2, roomTypeId: singlePremium.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );
  const gRoom1 = await harness.service.createRoom(
    { blockId: girlsBlock.id, roomNo: 'G-101', floor: 1, roomTypeId: doubleStandard.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );

  return {
    boysBlock,
    girlsBlock,
    doubleStandard,
    doubleAltSamePrice,
    singlePremium,
    bRoom1,
    bRoom2,
    bRoomPremium,
    gRoom1,
  };
}

test('Acceptance: gender mismatch, inactive student, blocked bed, and maintenance room are rejected', async () => {
  const harness = createHostelTestHarness({
    students: [
      { id: 1, userId: 101, name: 'Ananya', gender: 'FEMALE', status: 'ACTIVE', termId: 1 },
      { id: 2, userId: 102, name: 'Vikram', gender: 'MALE', status: 'INACTIVE', termId: 1 },
      { id: 3, userId: 103, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 },
    ],
  });
  const inv = await setupBaseInventory(harness);

  // Gender mismatch
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 422 && err.code === HOSTEL_ERROR_CODES.GENDER_POLICY_MISMATCH
  );

  // Inactive student
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 2, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 422 && err.code === HOSTEL_ERROR_CODES.STUDENT_INACTIVE
  );

  // Blocked bed
  await harness.service.updateBed(
    inv.bRoom1.beds[0].id,
    { status: HOSTEL_BED_STATUS.BLOCKED, blockReason: 'Water leak' },
    WARDEN
  );
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 3, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.BED_UNAVAILABLE
  );

  // Maintenance room
  await harness.service.updateRoom(inv.bRoom2.id, { status: HOSTEL_ROOM_STATUS.MAINTENANCE }, WARDEN);
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 3, bedId: inv.bRoom2.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.ROOM_UNAVAILABLE
  );
});

test('Acceptance: missing tuition clearance returns 422 with Fees details and unavailable Fees returns 503', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
    initialEligibility: false,
  });
  const inv = await setupBaseInventory(harness);

  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) =>
      err.statusCode === 422 &&
      err.code === HOSTEL_ERROR_CODES.TUITION_ELIGIBILITY_FAILED &&
      err.details?.pendingAmount === '30000.00'
  );

  harness.hooks.checkEligibility = async () => {
    throw new AppError('Fees DB unreachable', 503, 'SERVICE_UNAVAILABLE');
  };
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 503
  );
});

test('Acceptance: room/mess second charge failure rolls back entire allocation and keeps bed AVAILABLE', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const inv = await setupBaseInventory(harness);

  // First charge (HOSTEL_ROOM) succeeds, second charge (HOSTEL_MESS) fails!
  let demandAttempts = 0;
  harness.hooks.createDemand = async (tx, payload) => {
    demandAttempts += 1;
    if (payload.type === 'HOSTEL_MESS') {
      throw new AppError('Fees demand engine failed on second charge', 503, 'SERVICE_UNAVAILABLE');
    }
    tx.draft.demands.push({ id: 1, ...payload, feeType: payload.type, status: 'PENDING' });
    return { demandId: 1, status: 'PENDING', amount: payload.amount };
  };

  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 503
  );

  assert.equal(demandAttempts, 2);
  // Complete rollback verified: zero allocations, zero demands, bed still AVAILABLE
  assert.equal(harness.getState().allocations.length, 0);
  assert.equal(harness.getState().demands.length, 0);
  const bedAfter = harness.getState().beds.find((b) => b.id === inv.bRoom1.beds[0].id);
  assert.equal(bedAfter.status, HOSTEL_BED_STATUS.AVAILABLE);
});

test('Acceptance: concurrent same bed / same student conflict and deadlock retry', async () => {
  const harness = createHostelTestHarness({
    students: [
      { id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 },
      { id: 2, userId: 102, name: 'Rohan', gender: 'MALE', status: 'ACTIVE', termId: 1 },
    ],
  });
  const inv = await setupBaseInventory(harness);

  // Simulate one transient deadlock error (40P01) that succeeds on bounded retry
  let deadlockThrown = false;
  harness.hooks.beforeTxCommit = async () => {
    if (!deadlockThrown) {
      deadlockThrown = true;
      const err = new Error('deadlock detected');
      err.code = '40P01';
      throw err;
    }
  };

  const first = await harness.service.allocateBed(
    { studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 },
    WARDEN
  );
  assert.equal(first.allocation.status, HOSTEL_ALLOCATION_STATUS.ACTIVE);
  assert.equal(first.allocation.feeRefId, first.allocation.id);
  assert.equal(harness.getState().demands.length, 2);

  // Second student attempting same bed gets 409 conflict
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 2, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.BED_UNAVAILABLE
  );

  // Same student attempting second bed gets 409 conflict
  await assert.rejects(
    () => harness.service.allocateBed({ studentId: 1, bedId: inv.bRoom1.beds[1].id, academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.STUDENT_ALREADY_ALLOCATED
  );
});

test('Acceptance: room transfer preserves feeRefId, locks beds ascending, rejects occupied/price mismatch, and rolls back on error', async () => {
  const harness = createHostelTestHarness({
    students: [
      { id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 },
      { id: 2, userId: 102, name: 'Rohan', gender: 'MALE', status: 'ACTIVE', termId: 1 },
    ],
  });
  const inv = await setupBaseInventory(harness);

  const alloc1 = await harness.service.allocateBed(
    { studentId: 1, bedId: inv.bRoom2.beds[0].id, academicYearId: 2026 },
    WARDEN
  );
  const alloc2 = await harness.service.allocateBed(
    { studentId: 2, bedId: inv.bRoom1.beds[1].id, academicYearId: 2026 },
    WARDEN
  );

  // Reject occupied target bed
  await assert.rejects(
    () =>
      harness.service.transferAllocation(
        alloc1.allocation.id,
        { bedId: alloc2.allocation.bedId, reason: 'Near friend' },
        WARDEN
      ),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.BED_UNAVAILABLE
  );

  // Reject different price room type in v1
  await assert.rejects(
    () =>
      harness.service.transferAllocation(
        alloc1.allocation.id,
        { bedId: inv.bRoomPremium.beds[0].id, reason: 'Upgrade attempt' },
        WARDEN
      ),
    (err) => err.statusCode === 422 && err.code === HOSTEL_ERROR_CODES.TRANSFER_PRICE_MISMATCH
  );

  // Transfer rollback on mid-transaction failure
  const demandsBefore = harness.getState().demands.length;
  harness.hooks.onUpdateBed = async (bedId) => {
    if (bedId === inv.bRoom1.beds[0].id) {
      throw new Error('Simulated DB crash while occupying target bed');
    }
  };
  await assert.rejects(() =>
    harness.service.transferAllocation(
      alloc1.allocation.id,
      { bedId: inv.bRoom1.beds[0].id, reason: 'Floor preference' },
      WARDEN
    )
  );
  harness.hooks.onUpdateBed = null;
  // Old allocation must still be ACTIVE and old bed OCCUPIED
  const afterFailedTransfer = await harness.service.getAllocationById(alloc1.allocation.id);
  assert.equal(afterFailedTransfer.status, HOSTEL_ALLOCATION_STATUS.ACTIVE);

  // Valid same-price transfer: old bed ID > target bed ID -> verify ascending lock order!
  harness.lockLog.length = 0;
  const transfer = await harness.service.transferAllocation(
    alloc1.allocation.id,
    { bedId: inv.bRoom1.beds[0].id, reason: 'Same-price room shift' },
    WARDEN
  );

  assert.equal(transfer.previousAllocation.status, HOSTEL_ALLOCATION_STATUS.TRANSFERRED);
  assert.equal(transfer.allocation.status, HOSTEL_ALLOCATION_STATUS.ACTIVE);
  assert.equal(transfer.allocation.previousAllocationId, alloc1.allocation.id);
  assert.equal(transfer.allocation.feeRefId, alloc1.allocation.feeRefId);
  // Zero duplicate annual demands created on transfer!
  assert.equal(harness.getState().demands.length, demandsBefore);
  // Verify lock order: student first, then beds strictly ascending
  const expectedSmallBed = Math.min(inv.bRoom2.beds[0].id, inv.bRoom1.beds[0].id);
  const expectedLargeBed = Math.max(inv.bRoom2.beds[0].id, inv.bRoom1.beds[0].id);
  assert.deepEqual(harness.lockLog, [
    'student:1',
    `bed:${expectedSmallBed}`,
    `bed:${expectedLargeBed}`,
  ]);
});

test('Acceptance: vacate releases bed with outstanding dues, closes pending requests, allows inactive student, and rejects repeat vacate', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const inv = await setupBaseInventory(harness);

  const allocated = await harness.service.allocateBed(
    { studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 },
    WARDEN
  );

  // Student submits a CHANGE_ROOM request that remains PENDING
  const changeReq = await harness.service.submitRequest(
    {
      kind: HOSTEL_REQUEST_KIND.CHANGE_ROOM,
      allocationId: allocated.allocation.id,
      remark: 'Prefer ground floor',
    },
    { id: 101, role: 'STUDENT' }
  );
  assert.equal(changeReq.request.status, HOSTEL_REQUEST_STATUS.PENDING);

  // Student becomes INACTIVE (e.g., dropped) — still allowed to vacate!
  harness.setStudent({ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'INACTIVE', termId: 1 });

  const vacated = await harness.service.vacateAllocation(
    allocated.allocation.id,
    { reason: 'Student withdrawing from hostel' },
    WARDEN
  );

  assert.equal(vacated.allocation.status, HOSTEL_ALLOCATION_STATUS.VACATED);
  assert.equal(vacated.bedReleasedTo, HOSTEL_BED_STATUS.AVAILABLE);
  // Pending request auto-closed on vacate
  assert.equal(vacated.closedPendingRequestsCount, 1);
  // Outstanding dues remain payable in Fees (no auto cancellation/refund)
  assert.equal(vacated.outstandingDues.hasOutstandingDues, true);
  assert.equal(vacated.outstandingDues.demands.length, 2);

  // Repeat vacate rejected with 409
  await assert.rejects(
    () => harness.service.vacateAllocation(allocated.allocation.id, { reason: 'Duplicate vacate' }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.ALLOCATION_ALREADY_CLOSED
  );
});

test('Acceptance: year-end renewal creates new year charges and blocks duplicate annual billing', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 1, userId: 101, name: 'Kabir', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const inv = await setupBaseInventory(harness);

  const alloc2026 = await harness.service.allocateBed(
    { studentId: 1, bedId: inv.bRoom1.beds[0].id, academicYearId: 2026 },
    WARDEN
  );

  // Duplicate renewal for same academic year refused
  await assert.rejects(
    () => harness.service.renewAllocation(alloc2026.allocation.id, { academicYearId: 2026 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.DUPLICATE_YEAR_ALLOCATION
  );

  // Valid renewal for 2027 creates new allocation + fresh room/mess demands
  const renewed = await harness.service.renewAllocation(
    alloc2026.allocation.id,
    { academicYearId: 2027 },
    WARDEN
  );

  assert.equal(renewed.previousAllocation.status, HOSTEL_ALLOCATION_STATUS.TRANSFERRED);
  assert.equal(renewed.allocation.status, HOSTEL_ALLOCATION_STATUS.ACTIVE);
  assert.equal(renewed.allocation.academicYearId, 2027);
  assert.equal(renewed.allocation.bedId, alloc2026.allocation.bedId);
  assert.notEqual(renewed.allocation.feeRefId, alloc2026.allocation.feeRefId);
  assert.equal(harness.getState().demands.length, 4);
});
