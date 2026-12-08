import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostelApi, HostelApiError } from '../src/features/hostel/hostelApi.js';
import {
  formatInr,
  formatShortDate,
  getStatusBadgeClass,
  HOSTEL_REQUEST_KIND_LABELS,
} from '../src/features/hostel/hostelConstants.js';

function createMockAxiosClient(handler) {
  const calls = [];
  return {
    calls,
    async request(config) {
      calls.push(config);
      return handler(config);
    },
  };
}

test('hostelConstants formats INR money, dates, and status badge classes cleanly', () => {
  assert.match(formatInr('36000.00'), /36,000\.00/);
  assert.equal(formatShortDate('2026-08-01T00:00:00.000Z'), '2026-08-01');
  assert.equal(formatShortDate(null), '—');
  assert.ok(getStatusBadgeClass('AVAILABLE').includes('emerald'));
  assert.equal(HOSTEL_REQUEST_KIND_LABELS.CHANGE_ROOM, 'Room Change');
});

test('createHostelApi attaches Bearer token and hits expected Revision 0.3 endpoints', async () => {
  const client = createMockAxiosClient(async (cfg) => ({
    status: 200,
    data: { success: true, data: { ok: true, url: cfg.url, method: cfg.method }, message: 'OK' },
  }));
  const api = createHostelApi({ client, getToken: async () => 'jwt_warden_token' });

  const alloc = await api.allocateBed({ studentId: 12, bedId: 4, academicYearId: 2026 });
  assert.equal(alloc.url, '/hostel/allocations');
  assert.equal(alloc.method, 'POST');
  assert.equal(client.calls[0].headers.Authorization, 'Bearer jwt_warden_token');

  const transfer = await api.transferAllocation(9, { bedId: 15, reason: 'Floor shift' });
  assert.equal(transfer.url, '/hostel/allocations/9/transfer');
  assert.equal(transfer.method, 'POST');

  const vacate = await api.vacateAllocation(9, { reason: 'Graduated' });
  assert.equal(vacate.url, '/hostel/allocations/9/vacate');

  const fine = await api.imposeFine(9, { amount: '500.00', reason: 'Curfew violation', dueDate: '2026-09-01' });
  assert.equal(fine.url, '/hostel/allocations/9/fines');

  const cancelFine = await api.cancelFine(3, 'Waived by warden');
  assert.equal(cancelFine.url, '/hostel/fines/3/cancel');
  assert.equal(cancelFine.method, 'PATCH');
});

test('createHostelApi rejects missing token, invalid positive IDs, and normalizes API errors', async () => {
  const client = createMockAxiosClient(async () => ({
    status: 200,
    data: { success: true, data: {} },
  }));

  const unauthApi = createHostelApi({ client, getToken: async () => null });
  await assert.rejects(
    () => unauthApi.getVacancySummary(),
    (err) => err instanceof HostelApiError && err.status === 401 && err.code === 'UNAUTHENTICATED'
  );

  const api = createHostelApi({ client, getToken: async () => 'token' });
  assert.throws(() => api.updateBed(0, { status: 'AVAILABLE' }), TypeError);
  assert.throws(() => api.cancelFine(-2, 'bad'), TypeError);

  const errorClient = createMockAxiosClient(async () => {
    const err = new Error('Request failed');
    err.response = {
      status: 422,
      data: {
        success: false,
        data: null,
        message: 'Student tuition fee is unpaid',
        error: { code: 'HOSTEL_TUITION_ELIGIBILITY_FAILED' },
      },
    };
    throw err;
  });

  const failingApi = createHostelApi({ client: errorClient, getToken: async () => 'token' });
  await assert.rejects(
    () => failingApi.allocateBed({ studentId: 1, bedId: 2, academicYearId: 2026 }),
    (err) =>
      err instanceof HostelApiError &&
      err.status === 422 &&
      err.code === 'HOSTEL_TUITION_ELIGIBILITY_FAILED'
  );
});
