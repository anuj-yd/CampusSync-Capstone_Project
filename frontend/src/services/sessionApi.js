export class SessionApiError extends Error {
  constructor(kind) {
    super('Authenticated request could not be completed');
    this.kind = kind;
  }
}

export function createSessionApi(apiClient, getToken) {
  return async function sessionRequest(path, { method = 'GET', data, params, signal } = {}) {
    if (typeof path !== 'string' || !/^\/(?!\/)[^\\\s]*$/.test(path)) {
      throw new TypeError('Expected a relative API path');
    }

    try {
      const token = await getToken();
      if (signal?.aborted) throw new SessionApiError('cancelled');
      if (!token) throw new SessionApiError('expired');
      return await apiClient.request({
        url: path, method, data, params, signal,
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      if (error instanceof SessionApiError) throw error;
      if (signal?.aborted || error?.code === 'ERR_CANCELED') throw new SessionApiError('cancelled');
      const status = error?.response?.status ?? error?.status;
      if (status === 401) throw new SessionApiError('expired');
      if (status === 403) throw new SessionApiError('forbidden');
      if (status === 409) throw new SessionApiError('conflict');
      throw new SessionApiError('unavailable');
    }
  };
}

export function readApplicationProfile(response) {
  const user = response?.data?.data?.user;
  if (response?.data?.success !== true || !Number.isInteger(user?.id) ||
      typeof user.name !== 'string' || typeof user.role !== 'string' ||
      typeof user.enrolled !== 'boolean') {
    throw new SessionApiError('unavailable');
  }
  return {
    id: user.id, name: user.name, role: user.role, enrolled: user.enrolled,
    studentNo: typeof user.studentNo === 'string' ? user.studentNo : null,
  };
}
