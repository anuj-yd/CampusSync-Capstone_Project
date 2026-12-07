export class HostelApiError extends Error {
  constructor(message, { status = 503, code = 'UNAVAILABLE', details = null } = {}) {
    super(message);
    this.name = 'HostelApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function assertPositiveId(id, label = 'ID') {
  const numeric = Number(id);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    throw new TypeError(`Expected a positive integer ${label}`);
  }
  return numeric;
}

function assertRelativePath(path) {
  if (typeof path !== 'string' || !/^\/(?!\/)[^\\\s]*$/.test(path)) {
    throw new TypeError('Expected a relative Hostel API path');
  }
}

export function createHostelApi({ client, getToken }) {
  async function request(path, { method = 'GET', data, params, signal } = {}) {
    assertRelativePath(path);

    const headers = {};
    if (typeof getToken === 'function') {
      const token = await getToken();
      if (!token) {
        throw new HostelApiError('Your session expired. Please sign in again.', {
          status: 401,
          code: 'UNAUTHENTICATED',
        });
      }
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await client.request({
        url: `/hostel${path}`,
        method,
        data,
        params,
        headers,
        signal,
      });

      const body = response?.data;
      if (!body || body.success !== true) {
        throw new HostelApiError(body?.message || 'Hostel request failed', {
          status: response?.status || 500,
          code: body?.error?.code || 'HOSTEL_ERROR',
          details: body?.error?.details || null,
        });
      }
      return body.data;
    } catch (err) {
      if (err instanceof HostelApiError) throw err;
      const resp = err?.response;
      if (resp?.data) {
        throw new HostelApiError(resp.data.message || 'Hostel service returned an error', {
          status: resp.status || 500,
          code: resp.data.error?.code || 'HOSTEL_ERROR',
          details: resp.data.error?.details || null,
        });
      }
      throw new HostelApiError(err?.message || 'Hostel service is currently unavailable', {
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      });
    }
  }

  return {
    // --- Blocks ---
    listBlocks: (params, signal) => request('/blocks', { params, signal }),
    createBlock: (data) => request('/blocks', { method: 'POST', data }),
    updateBlock: (id, data) => request(`/blocks/${assertPositiveId(id, 'blockId')}`, { method: 'PATCH', data }),

    // --- Room Types ---
    listRoomTypes: (params, signal) => request('/room-types', { params, signal }),
    createRoomType: (data) => request('/room-types', { method: 'POST', data }),
    updateRoomType: (id, data) =>
      request(`/room-types/${assertPositiveId(id, 'roomTypeId')}`, { method: 'PATCH', data }),

    // --- Rooms ---
    listRooms: (params, signal) => request('/rooms', { params, signal }),
    createRoom: (data) => request('/rooms', { method: 'POST', data }),
    updateRoom: (id, data) => request(`/rooms/${assertPositiveId(id, 'roomId')}`, { method: 'PATCH', data }),
    importRoomsCsv: (csv) => request('/rooms/import-csv', { method: 'POST', data: { csv } }),

    // --- Beds & Vacancy ---
    listBeds: (params, signal) => request('/beds', { params, signal }),
    createBed: (data) => request('/beds', { method: 'POST', data }),
    updateBed: (id, data) => request(`/beds/${assertPositiveId(id, 'bedId')}`, { method: 'PATCH', data }),
    suggestBeds: (params, signal) => request('/beds/suggestions', { params, signal }),
    getVacancySummary: (signal) => request('/vacancy/summary', { signal }),

    // --- Requests ---
    submitRequest: (data) => request('/requests', { method: 'POST', data }),
    listOwnRequests: (params, signal) => request('/me/requests', { params, signal }),
    cancelOwnRequest: (id) =>
      request(`/me/requests/${assertPositiveId(id, 'requestId')}/cancel`, { method: 'PATCH' }),
    listRequests: (params, signal) => request('/requests', { params, signal }),
    rejectRequest: (id, reason) =>
      request(`/requests/${assertPositiveId(id, 'requestId')}/reject`, {
        method: 'POST',
        data: { reason },
      }),

    // --- Allocations, Transfer, Vacate, Renewal ---
    listAllocations: (params, signal) => request('/allocations', { params, signal }),
    getAllocationById: (id, signal) =>
      request(`/allocations/${assertPositiveId(id, 'allocationId')}`, { signal }),
    getAllocationDues: (id, signal) =>
      request(`/allocations/${assertPositiveId(id, 'allocationId')}/dues`, { signal }),
    getOwnAllocation: (signal) => request('/me/allocation', { signal }),
    allocateBed: (data) => request('/allocations', { method: 'POST', data }),
    transferAllocation: (id, data) =>
      request(`/allocations/${assertPositiveId(id, 'allocationId')}/transfer`, { method: 'POST', data }),
    vacateAllocation: (id, data) =>
      request(`/allocations/${assertPositiveId(id, 'allocationId')}/vacate`, { method: 'POST', data }),
    renewAllocation: (id, academicYearId) =>
      request(`/allocations/${assertPositiveId(id, 'allocationId')}/renew`, {
        method: 'POST',
        data: { academicYearId },
      }),

    // --- Fines & Dues ---
    listFines: (params, signal) => request('/fines', { params, signal }),
    listOwnFines: (params, signal) => request('/me/fines', { params, signal }),
    getOwnDues: (signal) => request('/me/dues', { signal }),
    imposeFine: (allocationId, data) =>
      request(`/allocations/${assertPositiveId(allocationId, 'allocationId')}/fines`, {
        method: 'POST',
        data,
      }),
    cancelFine: (fineId, reason) =>
      request(`/fines/${assertPositiveId(fineId, 'fineId')}/cancel`, {
        method: 'PATCH',
        data: { reason },
      }),

    // --- Settings ---
    listSettings: (signal) => request('/settings', { signal }),
    updateSetting: (key, data) => request(`/settings/${encodeURIComponent(key)}`, { method: 'PATCH', data }),
  };
}
