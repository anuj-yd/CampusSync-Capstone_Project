import {
  HOSTEL_ALLOCATION_STATUS,
  HOSTEL_BED_STATUS,
  HOSTEL_FINE_STATUS,
  HOSTEL_GENDER,
  HOSTEL_REQUEST_KIND,
  HOSTEL_REQUEST_STATUS,
  HOSTEL_ROOM_STATUS,
} from '../constants/hostel.constants.js';
import { formatMoney, toUtcDateOnly } from '../utils/hostel.utils.js';

const MAX_INT = 2_147_483_647;
const MONEY_REGEX = /^\d{1,10}(\.\d{1,2})?$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CODE_REGEX = /^[A-Za-z0-9_-]{2,32}$/;

function createSchema(validatorFn) {
  return {
    safeParse(input) {
      const issues = [];
      const data = validatorFn(input, issues);
      if (issues.length > 0) {
        return { success: false, error: { issues } };
      }
      return { success: true, data };
    },
  };
}

function addIssue(issues, path, message) {
  issues.push({ path: Array.isArray(path) ? path : [path], message });
}

function ensureObject(input, issues) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    addIssue(issues, [], 'Expected a JSON object');
    return null;
  }
  return input;
}

function parsePositiveInt(value, field, issues, { optional = false, coerce = false, max = MAX_INT } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    addIssue(issues, field, 'Required positive integer');
    return undefined;
  }
  const num = coerce ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isInteger(num) || num <= 0 || num > max) {
    addIssue(issues, field, `Must be an integer between 1 and ${max}`);
    return undefined;
  }
  return num;
}

function parseNonNegativeInt(value, field, issues, { optional = false, coerce = false, max = 50 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    addIssue(issues, field, 'Required non-negative integer');
    return undefined;
  }
  const num = coerce ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isInteger(num) || num < 0 || num > max) {
    addIssue(issues, field, `Must be an integer between 0 and ${max}`);
    return undefined;
  }
  return num;
}

function parseString(value, field, issues, { optional = false, min = 1, max = 255, uppercase = false, pattern = null } = {}) {
  if (value === undefined || value === null) {
    if (optional) return undefined;
    addIssue(issues, field, 'Required string');
    return undefined;
  }
  if (typeof value !== 'string') {
    addIssue(issues, field, 'Must be a string');
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 && optional) return undefined;
  if (trimmed.length < min || trimmed.length > max) {
    addIssue(issues, field, `Must be between ${min} and ${max} characters`);
    return undefined;
  }
  if (pattern && !pattern.test(trimmed)) {
    addIssue(issues, field, 'Invalid format');
    return undefined;
  }
  return uppercase ? trimmed.toUpperCase() : trimmed;
}

function parseEnum(value, field, allowedValues, issues, { optional = false, defaultValue = undefined } = {}) {
  if (value === undefined || value === null || value === '') {
    if (defaultValue !== undefined) return defaultValue;
    if (optional) return undefined;
    addIssue(issues, field, `Must be one of: ${allowedValues.join(', ')}`);
    return undefined;
  }
  if (typeof value !== 'string') {
    addIssue(issues, field, `Must be one of: ${allowedValues.join(', ')}`);
    return undefined;
  }
  const normalized = value.trim().toUpperCase();
  if (!allowedValues.includes(normalized)) {
    addIssue(issues, field, `Must be one of: ${allowedValues.join(', ')}`);
    return undefined;
  }
  return normalized;
}

function parseBoolean(value, field, issues, { optional = false, coerce = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    addIssue(issues, field, 'Must be a boolean');
    return undefined;
  }
  if (typeof value === 'boolean') return value;
  if (coerce && typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  addIssue(issues, field, 'Must be a boolean');
  return undefined;
}

function parseMoney(value, field, issues, { optional = false, allowZero = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    addIssue(issues, field, 'Required monetary amount');
    return undefined;
  }
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!MONEY_REGEX.test(raw)) {
    addIssue(issues, field, 'Must be a non-negative decimal with at most 2 decimal places');
    return undefined;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || (!allowZero && num <= 0) || (allowZero && num < 0)) {
    addIssue(issues, field, allowZero ? 'Must be >= 0' : 'Must be > 0');
    return undefined;
  }
  return formatMoney(num);
}

function parseDateString(value, field, issues, { optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    addIssue(issues, field, 'Required date in YYYY-MM-DD format');
    return undefined;
  }
  if (typeof value !== 'string' || !DATE_REGEX.test(value.trim())) {
    addIssue(issues, field, 'Must be a valid YYYY-MM-DD date');
    return undefined;
  }
  const trimmed = value.trim();
  try {
    toUtcDateOnly(trimmed);
    return trimmed;
  } catch {
    addIssue(issues, field, 'Must be a valid calendar date in YYYY-MM-DD format');
    return undefined;
  }
}

function parsePaginationQuery(obj, issues) {
  const page = parsePositiveInt(obj.page, 'page', issues, { optional: true, coerce: true }) ?? 1;
  const limit = parsePositiveInt(obj.limit, 'limit', issues, { optional: true, coerce: true, max: 100 }) ?? 20;
  return { page, limit };
}

function stripUndefined(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

export const hostelValidations = {
  idParam: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return { id: parsePositiveInt(obj.id, 'id', issues, { coerce: true }) };
  }),

  settingKeyParam: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      key: parseString(obj.key, 'key', issues, {
        min: 2,
        max: 64,
        uppercase: true,
        pattern: /^[A-Z0-9_]+$/,
      }),
    };
  }),

  // --- Blocks ---
  listBlocksQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      genderType: parseEnum(obj.genderType, 'genderType', Object.values(HOSTEL_GENDER), issues, { optional: true }),
      active: parseBoolean(obj.active, 'active', issues, { optional: true, coerce: true }),
      search: parseString(obj.search, 'search', issues, { optional: true, max: 100 }),
    });
  }),

  createBlock: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      code: parseString(obj.code, 'code', issues, { min: 2, max: 32, uppercase: true, pattern: CODE_REGEX }),
      name: parseString(obj.name, 'name', issues, { min: 2, max: 120 }),
      genderType: parseEnum(obj.genderType, 'genderType', Object.values(HOSTEL_GENDER), issues),
      wardenUserId: parsePositiveInt(obj.wardenUserId, 'wardenUserId', issues, { optional: true }),
      active: parseBoolean(obj.active, 'active', issues, { optional: true }) ?? true,
    });
  }),

  updateBlock: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const parsed = stripUndefined({
      name: parseString(obj.name, 'name', issues, { optional: true, min: 2, max: 120 }),
      wardenUserId:
        obj.wardenUserId === null
          ? null
          : parsePositiveInt(obj.wardenUserId, 'wardenUserId', issues, { optional: true }),
      active: parseBoolean(obj.active, 'active', issues, { optional: true }),
    });
    if (Object.keys(parsed).length === 0) {
      addIssue(issues, [], 'Provide at least one updatable field');
    }
    return parsed;
  }),

  // --- Room Types ---
  listRoomTypesQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      active: parseBoolean(obj.active, 'active', issues, { optional: true, coerce: true }),
      search: parseString(obj.search, 'search', issues, { optional: true, max: 100 }),
    });
  }),

  createRoomType: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      code: parseString(obj.code, 'code', issues, { min: 2, max: 32, uppercase: true, pattern: CODE_REGEX }),
      name: parseString(obj.name, 'name', issues, { min: 2, max: 120 }),
      capacity: parsePositiveInt(obj.capacity, 'capacity', issues, { max: 20 }),
      annualRent: parseMoney(obj.annualRent, 'annualRent', issues, { allowZero: true }),
      annualMessCharge: parseMoney(obj.annualMessCharge, 'annualMessCharge', issues, { allowZero: true }),
      active: parseBoolean(obj.active, 'active', issues, { optional: true }) ?? true,
    });
  }),

  updateRoomType: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const parsed = stripUndefined({
      name: parseString(obj.name, 'name', issues, { optional: true, min: 2, max: 120 }),
      capacity: parsePositiveInt(obj.capacity, 'capacity', issues, { optional: true, max: 20 }),
      annualRent: parseMoney(obj.annualRent, 'annualRent', issues, { optional: true, allowZero: true }),
      annualMessCharge: parseMoney(obj.annualMessCharge, 'annualMessCharge', issues, {
        optional: true,
        allowZero: true,
      }),
      active: parseBoolean(obj.active, 'active', issues, { optional: true }),
    });
    if (Object.keys(parsed).length === 0) {
      addIssue(issues, [], 'Provide at least one updatable field');
    }
    return parsed;
  }),

  // --- Rooms ---
  listRoomsQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      blockId: parsePositiveInt(obj.blockId, 'blockId', issues, { optional: true, coerce: true }),
      roomTypeId: parsePositiveInt(obj.roomTypeId, 'roomTypeId', issues, { optional: true, coerce: true }),
      floor: parseNonNegativeInt(obj.floor, 'floor', issues, { optional: true, coerce: true }),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_ROOM_STATUS), issues, { optional: true }),
      search: parseString(obj.search, 'search', issues, { optional: true, max: 60 }),
    });
  }),

  createRoom: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      blockId: parsePositiveInt(obj.blockId, 'blockId', issues),
      roomNo: parseString(obj.roomNo, 'roomNo', issues, { min: 1, max: 32 }),
      floor: parseNonNegativeInt(obj.floor, 'floor', issues),
      roomTypeId: parsePositiveInt(obj.roomTypeId, 'roomTypeId', issues),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_ROOM_STATUS), issues, {
        defaultValue: HOSTEL_ROOM_STATUS.ACTIVE,
      }),
    });
  }),

  updateRoom: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const parsed = stripUndefined({
      roomNo: parseString(obj.roomNo, 'roomNo', issues, { optional: true, min: 1, max: 32 }),
      floor: parseNonNegativeInt(obj.floor, 'floor', issues, { optional: true }),
      roomTypeId: parsePositiveInt(obj.roomTypeId, 'roomTypeId', issues, { optional: true }),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_ROOM_STATUS), issues, { optional: true }),
    });
    if (Object.keys(parsed).length === 0) {
      addIssue(issues, [], 'Provide at least one updatable field');
    }
    return parsed;
  }),

  importRoomsCsv: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      csv: parseString(obj.csv, 'csv', issues, { min: 5, max: 200_000 }),
    };
  }),

  // --- Beds ---
  listBedsQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      blockId: parsePositiveInt(obj.blockId, 'blockId', issues, { optional: true, coerce: true }),
      roomId: parsePositiveInt(obj.roomId, 'roomId', issues, { optional: true, coerce: true }),
      roomTypeId: parsePositiveInt(obj.roomTypeId, 'roomTypeId', issues, { optional: true, coerce: true }),
      genderType: parseEnum(obj.genderType, 'genderType', Object.values(HOSTEL_GENDER), issues, { optional: true }),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_BED_STATUS), issues, { optional: true }),
      availableOnly: parseBoolean(obj.availableOnly, 'availableOnly', issues, { optional: true, coerce: true }),
    });
  }),

  createBed: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const status = parseEnum(obj.status, 'status', [HOSTEL_BED_STATUS.AVAILABLE, HOSTEL_BED_STATUS.BLOCKED], issues, {
      defaultValue: HOSTEL_BED_STATUS.AVAILABLE,
    });
    const blockReason = parseString(obj.blockReason, 'blockReason', issues, { optional: true, max: 500 });
    if (status === HOSTEL_BED_STATUS.BLOCKED && !blockReason) {
      addIssue(issues, 'blockReason', 'Reason is required when creating a BLOCKED bed');
    }
    return stripUndefined({
      roomId: parsePositiveInt(obj.roomId, 'roomId', issues),
      bedNo: parsePositiveInt(obj.bedNo, 'bedNo', issues, { max: 20 }),
      status,
      blockReason,
    });
  }),

  updateBed: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const status = parseEnum(
      obj.status,
      'status',
      [HOSTEL_BED_STATUS.AVAILABLE, HOSTEL_BED_STATUS.BLOCKED],
      issues
    );
    const blockReason = parseString(obj.blockReason, 'blockReason', issues, { optional: true, max: 500 });
    if (status === HOSTEL_BED_STATUS.BLOCKED && !blockReason) {
      addIssue(issues, 'blockReason', 'Reason is required when blocking a bed');
    }
    return stripUndefined({
      status,
      blockReason: status === HOSTEL_BED_STATUS.AVAILABLE ? null : blockReason,
    });
  }),

  bedSuggestionsQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      studentId: parsePositiveInt(obj.studentId, 'studentId', issues, { optional: true, coerce: true }),
      genderType: parseEnum(obj.genderType, 'genderType', Object.values(HOSTEL_GENDER), issues, { optional: true }),
      preferredRoomTypeId: parsePositiveInt(obj.preferredRoomTypeId, 'preferredRoomTypeId', issues, {
        optional: true,
        coerce: true,
      }),
      preferredBlockId: parsePositiveInt(obj.preferredBlockId, 'preferredBlockId', issues, {
        optional: true,
        coerce: true,
      }),
      limit: parsePositiveInt(obj.limit, 'limit', issues, { optional: true, coerce: true, max: 50 }) ?? 10,
    });
  }),

  // --- Requests (Allocation, Room Change, Vacate) ---
  createRequest: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const kind = parseEnum(obj.kind, 'kind', Object.values(HOSTEL_REQUEST_KIND), issues, {
      defaultValue: HOSTEL_REQUEST_KIND.ALLOCATION,
    });
    const academicYearId = parsePositiveInt(obj.academicYearId, 'academicYearId', issues, {
      optional: kind !== HOSTEL_REQUEST_KIND.ALLOCATION,
    });
    const roomTypeInput = obj.roomTypeId ?? obj.preferredRoomTypeId;
    const preferredRoomTypeId = parsePositiveInt(roomTypeInput, 'roomTypeId', issues, {
      optional: kind !== HOSTEL_REQUEST_KIND.ALLOCATION,
    });
    const preferredBlockId = parsePositiveInt(obj.preferredBlockId, 'preferredBlockId', issues, {
      optional: true,
    });
    const allocationId = parsePositiveInt(obj.allocationId, 'allocationId', issues, {
      optional: kind === HOSTEL_REQUEST_KIND.ALLOCATION,
    });
    const remarkRaw = obj.remark ?? obj.reason;
    const remark = parseString(remarkRaw, 'remark', issues, {
      optional: kind === HOSTEL_REQUEST_KIND.ALLOCATION,
      min: 3,
      max: 500,
    });

    return stripUndefined({
      kind,
      academicYearId,
      preferredRoomTypeId,
      preferredBlockId,
      allocationId,
      remark,
    });
  }),

  listRequestsQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      kind: parseEnum(obj.kind, 'kind', Object.values(HOSTEL_REQUEST_KIND), issues, { optional: true }),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_REQUEST_STATUS), issues, { optional: true }),
      academicYearId: parsePositiveInt(obj.academicYearId, 'academicYearId', issues, {
        optional: true,
        coerce: true,
      }),
      studentId: parsePositiveInt(obj.studentId, 'studentId', issues, { optional: true, coerce: true }),
    });
  }),

  rejectRequest: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      reason: parseString(obj.reason, 'reason', issues, { min: 3, max: 500 }),
    };
  }),

  // --- Allocations, Transfer, Vacate, Renewal ---
  listAllocationsQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_ALLOCATION_STATUS), issues, {
        optional: true,
      }),
      academicYearId: parsePositiveInt(obj.academicYearId, 'academicYearId', issues, {
        optional: true,
        coerce: true,
      }),
      studentId: parsePositiveInt(obj.studentId, 'studentId', issues, { optional: true, coerce: true }),
      blockId: parsePositiveInt(obj.blockId, 'blockId', issues, { optional: true, coerce: true }),
      roomId: parsePositiveInt(obj.roomId, 'roomId', issues, { optional: true, coerce: true }),
    });
  }),

  createAllocation: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      studentId: parsePositiveInt(obj.studentId, 'studentId', issues),
      bedId: parsePositiveInt(obj.bedId, 'bedId', issues),
      academicYearId: parsePositiveInt(obj.academicYearId, 'academicYearId', issues),
      requestId: parsePositiveInt(obj.requestId, 'requestId', issues, { optional: true }),
    });
  }),

  transferAllocation: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      bedId: parsePositiveInt(obj.bedId, 'bedId', issues),
      reason: parseString(obj.reason, 'reason', issues, { min: 3, max: 500 }),
      requestId: parsePositiveInt(obj.requestId, 'requestId', issues, { optional: true }),
    });
  }),

  vacateAllocation: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    const markBedBlocked = parseBoolean(obj.markBedBlocked, 'markBedBlocked', issues, { optional: true }) ?? false;
    const blockReason = parseString(obj.blockReason, 'blockReason', issues, { optional: true, max: 500 });
    if (markBedBlocked && !blockReason) {
      addIssue(issues, 'blockReason', 'blockReason is required when markBedBlocked is true');
    }
    return stripUndefined({
      reason: parseString(obj.reason, 'reason', issues, { min: 3, max: 500 }),
      vacatedOn: parseDateString(obj.vacatedOn, 'vacatedOn', issues, { optional: true }),
      markBedBlocked,
      blockReason,
      cancelErroneousCharges:
        parseBoolean(obj.cancelErroneousCharges, 'cancelErroneousCharges', issues, { optional: true }) ?? false,
      requestId: parsePositiveInt(obj.requestId, 'requestId', issues, { optional: true }),
    });
  }),

  renewAllocation: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      academicYearId: parsePositiveInt(obj.academicYearId, 'academicYearId', issues),
    };
  }),

  // --- Fines ---
  listFinesQuery: createSchema((input, issues) => {
    const obj = ensureObject(input || {}, issues);
    if (!obj) return {};
    return stripUndefined({
      ...parsePaginationQuery(obj, issues),
      studentId: parsePositiveInt(obj.studentId, 'studentId', issues, { optional: true, coerce: true }),
      allocationId: parsePositiveInt(obj.allocationId, 'allocationId', issues, { optional: true, coerce: true }),
      status: parseEnum(obj.status, 'status', Object.values(HOSTEL_FINE_STATUS), issues, { optional: true }),
    });
  }),

  imposeFine: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      amount: parseMoney(obj.amount, 'amount', issues, { allowZero: false }),
      reason: parseString(obj.reason, 'reason', issues, { min: 3, max: 500 }),
      dueDate: parseDateString(obj.dueDate, 'dueDate', issues),
    };
  }),

  cancelFine: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return {
      reason: parseString(obj.reason, 'reason', issues, { min: 3, max: 500 }),
    };
  }),

  // --- Settings ---
  updateSetting: createSchema((input, issues) => {
    const obj = ensureObject(input, issues);
    if (!obj) return {};
    return stripUndefined({
      value: parseString(obj.value, 'value', issues, { min: 1, max: 120 }),
      description: parseString(obj.description, 'description', issues, { optional: true, min: 3, max: 500 }),
    });
  }),
};
