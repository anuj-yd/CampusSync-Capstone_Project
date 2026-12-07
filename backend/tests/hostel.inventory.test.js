import test from 'node:test';
import assert from 'node:assert/strict';
import { hostelValidations } from '../src/modules/hostel/validations/hostel.validation.js';
import {
  HOSTEL_BED_STATUS,
  HOSTEL_ERROR_CODES,
  HOSTEL_GENDER,
  HOSTEL_ROOM_STATUS,
} from '../src/modules/hostel/constants/hostel.constants.js';
import { createHostelTestHarness } from './helpers/hostelTestHarness.js';

const WARDEN = { id: 900, role: 'WARDEN' };

test('hostelValidations validates block, room type, bed block reason, and fine payloads', () => {
  const validBlock = hostelValidations.createBlock.safeParse({
    code: 'bh1',
    name: 'Boys Hostel 1',
    genderType: 'male',
  });
  assert.equal(validBlock.success, true);
  assert.equal(validBlock.data.code, 'BH1');
  assert.equal(validBlock.data.genderType, 'MALE');

  const blockedBedNoReason = hostelValidations.updateBed.safeParse({ status: 'BLOCKED' });
  assert.equal(blockedBedNoReason.success, false);

  const validFine = hostelValidations.imposeFine.safeParse({
    amount: '500.5',
    reason: 'Late return without permission',
    dueDate: '2026-09-15',
  });
  assert.equal(validFine.success, true);
  assert.equal(validFine.data.amount, '500.50');

  const zeroFine = hostelValidations.imposeFine.safeParse({
    amount: 0,
    reason: 'Zero amount invalid',
    dueDate: '2026-09-15',
  });
  assert.equal(zeroFine.success, false);
});

test('creating a room auto-generates beds equal to roomType capacity and writes audit logs', async () => {
  const harness = createHostelTestHarness();
  const block = await harness.service.createBlock(
    { code: 'BH1', name: 'Boys Hostel 1', genderType: HOSTEL_GENDER.MALE, active: true },
    WARDEN
  );
  const roomType = await harness.service.createRoomType(
    {
      code: 'DOUBLE',
      name: 'Double Sharing',
      capacity: 2,
      annualRent: '36000.00',
      annualMessCharge: '24000.00',
      active: true,
    },
    WARDEN
  );

  const room = await harness.service.createRoom(
    { blockId: block.id, roomNo: 'A-101', floor: 1, roomTypeId: roomType.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );

  assert.equal(room.beds.length, 2);
  assert.deepEqual(
    room.beds.map((b) => [b.bedNo, b.status]),
    [
      [1, HOSTEL_BED_STATUS.AVAILABLE],
      [2, HOSTEL_BED_STATUS.AVAILABLE],
    ]
  );
  assert.equal(room.bedSummary.available, 2);
  assert.equal(room.roomType.annualRent, '36000.00');
  assert.equal(harness.getState().auditLogs.length, 3);
});

test('CSV room import creates multiple rooms and beds atomically', async () => {
  const harness = createHostelTestHarness();
  await harness.service.createBlock(
    { code: 'GH1', name: 'Girls Hostel 1', genderType: HOSTEL_GENDER.FEMALE, active: true },
    WARDEN
  );
  await harness.service.createRoomType(
    {
      code: 'TRIPLE',
      name: 'Triple Sharing',
      capacity: 3,
      annualRent: '28000.00',
      annualMessCharge: '22000.00',
      active: true,
    },
    WARDEN
  );

  const csv = [
    'blockCode,roomNo,floor,roomTypeCode,status',
    'GH1,G-101,1,TRIPLE,ACTIVE',
    'GH1,G-102,1,TRIPLE,ACTIVE',
  ].join('\n');

  const imported = await harness.service.importRoomsCsv(csv, WARDEN);
  assert.equal(imported.importedCount, 2);
  assert.equal(harness.getState().beds.length, 6);
});

test('Acceptance: maintenance/block on occupied bed and capacity reduction on occupied beds are refused', async () => {
  const harness = createHostelTestHarness({
    students: [{ id: 101, userId: 11, name: 'Aarav', gender: 'MALE', status: 'ACTIVE', termId: 1 }],
  });
  const block = await harness.service.createBlock(
    { code: 'BH1', name: 'Boys Block', genderType: HOSTEL_GENDER.MALE, active: true },
    WARDEN
  );
  const rt = await harness.service.createRoomType(
    {
      code: 'DOUBLE',
      name: 'Double Sharing',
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

  const bed2 = room.beds[1];
  await harness.service.allocateBed({ studentId: 101, bedId: bed2.id, academicYearId: 2026 }, WARDEN);

  // Refuses blocking an occupied bed
  await assert.rejects(
    () =>
      harness.service.updateBed(
        bed2.id,
        { status: HOSTEL_BED_STATUS.BLOCKED, blockReason: 'Broken cot' },
        WARDEN
      ),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.BED_OCCUPIED
  );

  // Refuses placing room with occupied bed under MAINTENANCE
  await assert.rejects(
    () => harness.service.updateRoom(room.id, { status: HOSTEL_ROOM_STATUS.MAINTENANCE }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.ROOM_HAS_OCCUPIED_BEDS
  );

  // Refuses reducing roomType capacity below occupied bed #2
  await assert.rejects(
    () => harness.service.updateRoomType(rt.id, { capacity: 1 }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.ROOM_TYPE_CAPACITY_LOCKED
  );

  // Refuses deactivating block with occupied beds
  await assert.rejects(
    () => harness.service.updateBlock(block.id, { active: false }, WARDEN),
    (err) => err.statusCode === 409 && err.code === HOSTEL_ERROR_CODES.BLOCK_HAS_OCCUPIED_BEDS
  );
});

test('vacancy summary and rule-based bed suggestions rank compatible available beds accurately', async () => {
  const harness = createHostelTestHarness({
    students: [
      { id: 101, userId: 11, name: 'Aarav', gender: 'MALE', status: 'ACTIVE', termId: 1 },
      { id: 102, userId: 12, name: 'Rohan', gender: 'MALE', status: 'ACTIVE', termId: 1 },
    ],
  });
  const boysBlock = await harness.service.createBlock(
    { code: 'BH1', name: 'Boys Block 1', genderType: HOSTEL_GENDER.MALE, active: true },
    WARDEN
  );
  const girlsBlock = await harness.service.createBlock(
    { code: 'GH1', name: 'Girls Block 1', genderType: HOSTEL_GENDER.FEMALE, active: true },
    WARDEN
  );
  const rt = await harness.service.createRoomType(
    {
      code: 'DOUBLE',
      name: 'Double Sharing',
      capacity: 2,
      annualRent: '30000.00',
      annualMessCharge: '20000.00',
      active: true,
    },
    WARDEN
  );
  const room1 = await harness.service.createRoom(
    { blockId: boysBlock.id, roomNo: '101', floor: 1, roomTypeId: rt.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );
  await harness.service.createRoom(
    { blockId: girlsBlock.id, roomNo: '201', floor: 2, roomTypeId: rt.id, status: HOSTEL_ROOM_STATUS.ACTIVE },
    WARDEN
  );

  // Occupy 1 bed in room1
  await harness.service.allocateBed({ studentId: 101, bedId: room1.beds[0].id, academicYearId: 2026 }, WARDEN);

  const summary = await harness.service.getHostelSummary();
  assert.equal(summary.totalBeds, 4);
  assert.equal(summary.occupiedBeds, 1);
  assert.equal(summary.vacantBeds, 3);
  assert.equal(summary.occupancyPercentage, 25);
  assert.equal(summary.activeAllocations, 1);

  const suggestions = await harness.service.suggestBeds({
    studentId: 102,
    preferredRoomTypeId: rt.id,
    preferredBlockId: boysBlock.id,
  });
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].bedId, room1.beds[1].id);
  assert.equal(suggestions[0].blockCode, 'BH1');
  assert.ok(suggestions[0].reasons.includes('Consolidates occupancy in partially filled room'));
});
