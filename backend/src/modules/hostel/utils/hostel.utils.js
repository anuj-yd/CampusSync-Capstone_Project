import { AppError } from '../../../common/errors/AppError.js';
import { HOSTEL_GENDER } from '../constants/hostel.constants.js';

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Formats any Decimal / numeric / string monetary value into canonical Decimal(12,2) string.
 */
export function formatMoney(value) {
  if (value === null || value === undefined || value === '') {
    return '0.00';
  }
  const numeric = typeof value === 'object' && typeof value.toString === 'function'
    ? Number(value.toString())
    : Number(value);

  if (!Number.isFinite(numeric)) {
    throw new TypeError(`Invalid monetary value: ${value}`);
  }
  return numeric.toFixed(2);
}

/**
 * Converts a monetary value to exact integer paise for drift-free comparisons.
 */
export function toPaise(value) {
  const formatted = formatMoney(value);
  const [rupees, paise = '00'] = formatted.split('.');
  const sign = rupees.startsWith('-') ? -1 : 1;
  const absRupees = Math.abs(Number.parseInt(rupees, 10));
  return sign * (absRupees * 100 + Number.parseInt(paise, 10));
}

export function isSameMoney(a, b) {
  return toPaise(a) === toPaise(b);
}

/**
 * Returns the business date in Asia/Kolkata timezone as YYYY-MM-DD.
 */
export function getBusinessDateIST(now = new Date()) {
  return IST_DATE_FORMATTER.format(now);
}

/**
 * Converts a YYYY-MM-DD business date string into a UTC Date object at 00:00:00.000Z.
 */
export function toUtcDateOnly(dateString) {
  if (dateString instanceof Date) {
    return new Date(Date.UTC(
      dateString.getUTCFullYear(),
      dateString.getUTCMonth(),
      dateString.getUTCDate()
    ));
  }
  if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
    throw new TypeError(`Expected YYYY-MM-DD date string, received: ${dateString}`);
  }
  const parsed = new Date(`${dateString}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateString) {
    throw new TypeError(`Invalid calendar date: ${dateString}`);
  }
  return parsed;
}

/**
 * Adds a whole number of days to a YYYY-MM-DD date string and returns YYYY-MM-DD.
 */
export function addDaysToDateString(dateString, days) {
  const base = toUtcDateOnly(dateString);
  base.setUTCDate(base.getUTCDate() + Number(days));
  return base.toISOString().slice(0, 10);
}

/**
 * Normalizes student gender strings from Core into HostelGender enum values.
 */
export function normalizeStudentGender(rawGender) {
  if (typeof rawGender !== 'string') return null;
  const normalized = rawGender.trim().toUpperCase();
  if (normalized === 'MALE' || normalized === 'M' || normalized === 'BOY' || normalized === 'BOYS') {
    return HOSTEL_GENDER.MALE;
  }
  if (
    normalized === 'FEMALE' ||
    normalized === 'F' ||
    normalized === 'GIRL' ||
    normalized === 'GIRLS'
  ) {
    return HOSTEL_GENDER.FEMALE;
  }
  return null;
}

/**
 * Sorts bed IDs in strictly ascending deduplicated order to enforce deterministic lock acquisition.
 */
export function sortBedIdsForLocking(bedIds) {
  return [...new Set(bedIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
    .sort((a, b) => a - b);
}

/**
 * Detects retryable PostgreSQL / Prisma serialization or deadlock errors.
 */
export function isRetryableTransactionError(err) {
  if (!err) return false;
  const code = err.code || err.meta?.code;
  if (code === '40001' || code === '40P01' || code === 'P2034') {
    return true;
  }
  const message = String(err.message || '').toLowerCase();
  return (
    message.includes('deadlock detected') ||
    message.includes('could not serialize access') ||
    message.includes('write conflict')
  );
}

/**
 * Detects PostgreSQL / Prisma unique constraint violations (e.g. partial unique indexes).
 */
export function isUniqueConstraintError(err) {
  if (!err) return false;
  const code = err.code || err.meta?.code;
  return code === '23505' || code === 'P2002';
}

/**
 * Bounded retry wrapper for serialization / deadlock failures.
 */
export async function withTransactionRetry(operation, { maxAttempts = 3, baseDelayMs = 20 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      if (!isRetryableTransactionError(err) || attempt >= maxAttempts) {
        throw err;
      }
      const delay = baseDelayMs * attempt;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

/**
 * Parses CSV room import content with columns: blockCode,roomNo,floor,roomTypeCode[,status]
 */
export function parseRoomsCsv(csvText) {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    return { rows: [], errors: [{ line: 1, message: 'CSV content is empty' }] };
  }

  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { rows: [], errors: [{ line: 1, message: 'CSV content is empty' }] };
  }

  const firstLower = lines[0].toLowerCase().replace(/\s+/g, '');
  const hasHeader =
    firstLower.startsWith('blockcode,roomno') || firstLower.startsWith('block_code,room_no');
  const startIndex = hasHeader ? 1 : 0;

  const rows = [];
  const errors = [];

  for (let idx = startIndex; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const cols = lines[idx].split(',').map((c) => c.trim());
    if (cols.length < 4 || cols.length > 5) {
      errors.push({
        line: lineNumber,
        message: 'Expected 4 or 5 columns: blockCode,roomNo,floor,roomTypeCode[,status]',
      });
      continue;
    }

    const [blockCode, roomNo, floorRaw, roomTypeCode, statusRaw] = cols;
    const floor = Number.parseInt(floorRaw, 10);

    if (!blockCode || !roomNo || !roomTypeCode) {
      errors.push({ line: lineNumber, message: 'blockCode, roomNo, and roomTypeCode are required' });
      continue;
    }
    if (!Number.isInteger(floor) || floor < 0 || floor > 50) {
      errors.push({ line: lineNumber, message: `Invalid floor value: "${floorRaw}"` });
      continue;
    }

    const status = statusRaw ? statusRaw.toUpperCase() : 'ACTIVE';
    if (!['ACTIVE', 'MAINTENANCE', 'CLOSED'].includes(status)) {
      errors.push({ line: lineNumber, message: `Invalid room status: "${statusRaw}"` });
      continue;
    }

    rows.push({
      line: lineNumber,
      blockCode: blockCode.toUpperCase(),
      roomNo,
      floor,
      roomTypeCode: roomTypeCode.toUpperCase(),
      status,
    });
  }

  return { rows, errors };
}

export function buildPaginatedResult(items, total, { page = 1, limit = 20 } = {}) {
  return {
    items,
    page,
    limit,
    total,
  };
}

export function createHostelError(statusCode, code, message, details = null) {
  const err = new AppError(message, statusCode, code);
  if (details !== null) {
    err.details = details;
  }
  return err;
}

export function isTruthySetting(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  const normalized = String(value).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function parsePositiveIntSetting(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
