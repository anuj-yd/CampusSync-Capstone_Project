export const REQUEST_WINDOW_MS = 60_000;
export const REQUESTS_PER_IP = 120;
export const MAX_TRACKED_IPS = 10_000;

export const ADMISSIONS_ERROR_CODES = Object.freeze({
  duplicate: 'DUPLICATE_RECORD',
  invalidTransition: 'INVALID_STATE_TRANSITION',
});
