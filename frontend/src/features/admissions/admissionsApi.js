export class AdmissionsApiError extends Error {
  constructor(message, { status = 503, code = 'UNAVAILABLE' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function assertRelativePath(path) {
  if (typeof path !== 'string' || !/^\/(?!\/)[^\\\s]*$/.test(path)) {
    throw new TypeError('Expected a relative API path');
  }
}

function assertPositiveId(id) {
  const numeric = Number(id);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    throw new TypeError('Expected a positive integer ID');
  }
  return numeric;
}

export function createAdmissionsApi({ client, getToken }) {
  async function request(path, {
    method = 'GET',
    data,
    params,
    headers = {},
    responseType,
    onUploadProgress,
    signal,
  } = {}) {
    assertRelativePath(path);
    try {
      const token = await getToken();
      if (!token) {
        throw new AdmissionsApiError('Your session expired. Please sign in again.', {
          status: 401,
          code: 'UNAUTHORIZED',
        });
      }
      const response = await client.request({
        url: path,
        method,
        data,
        params,
        signal,
        responseType,
        onUploadProgress,
        headers: {
          ...headers,
          Authorization: `Bearer ${token}`,
        },
      });
      return {
        data: response.data?.data ?? response.data,
        message: response.data?.message ?? '',
        etag: response.headers?.etag ?? response.headers?.ETag ?? null,
        headers: response.headers ?? {},
      };
    } catch (error) {
      if (error instanceof AdmissionsApiError) throw error;
      if (error?.code === 'ERR_CANCELED' || signal?.aborted) {
        throw new AdmissionsApiError('Request cancelled', { status: 0, code: 'CANCELLED' });
      }
      const status = error?.response?.status ?? 503;
      const body = error?.response?.data;
      const code = body?.error?.code ?? (status === 412 ? 'PRECONDITION_FAILED' : 'REQUEST_FAILED');
      const message = body?.message || (
        status === 412
          ? 'This record was updated elsewhere. Refreshing latest state.'
          : status === 401
            ? 'Your session expired. Please sign in again.'
            : status === 403
              ? 'You do not have permission for this action.'
              : 'Request could not be completed.'
      );
      throw new AdmissionsApiError(message, { status, code });
    }
  }

  return {
    async getCatalog(signal) {
      const [coursesRes, yearsRes] = await Promise.all([
        request('/core/courses', { signal }),
        request('/core/academic-years', { signal }),
      ]);
      return {
        courses: coursesRes.data?.courses ?? [],
        academicYears: yearsRes.data?.academicYears ?? [],
      };
    },
    listMyApplications(params, signal) {
      return request('/admissions/me', { params, signal }).then((res) => res.data);
    },
    createApplication(payload) {
      return request('/admissions', { method: 'POST', data: payload }).then((res) => res.data);
    },
    getApplication(id, signal) {
      const appId = assertPositiveId(id);
      return request(`/admissions/${appId}`, { signal }).then((res) => ({
        application: res.data,
        etag: res.etag,
      }));
    },
    updateApplication(id, payload) {
      return request(`/admissions/${id}`, { method: 'PATCH', data: payload }).then((res) => res.data);
    },
    submitApplication(id) {
      return request(`/admissions/${id}/submit`, { method: 'POST', data: {} }).then((res) => res.data);
    },
    withdrawApplication(id, reason) {
      return request(`/admissions/${id}/withdraw`, {
        method: 'POST',
        data: reason ? { reason } : {},
      }).then((res) => res.data);
    },
    getHistory(id, signal) {
      return request(`/admissions/${id}/history`, { signal }).then((res) => res.data ?? []);
    },
    listDocuments(id, signal) {
      return request(`/admissions/${id}/documents`, { signal }).then((res) => res.data ?? []);
    },
    uploadDocument(id, docType, file, onUploadProgress) {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('file', file);
      return request(`/admissions/${id}/documents`, {
        method: 'POST',
        data: formData,
        onUploadProgress,
      }).then((res) => res.data);
    },
    deleteDocument(id, docId) {
      return request(`/admissions/${id}/documents/${docId}`, { method: 'DELETE' }).then((res) => res.data);
    },
    downloadDocument(id, docId) {
      return request(`/admissions/${id}/documents/${docId}/download`, { responseType: 'blob' });
    },
    listReviewQueue(params, signal) {
      return request('/admissions', { params, signal }).then((res) => res.data);
    },
    startReview(id, etag) {
      return request(`/admissions/${id}/start-review`, {
        method: 'POST',
        data: {},
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
    requestChanges(id, reason, etag) {
      return request(`/admissions/${id}/request-changes`, {
        method: 'POST',
        data: { reason },
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
    approveApplication(id, etag) {
      return request(`/admissions/${id}/approve`, {
        method: 'POST',
        data: {},
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
    rejectApplication(id, reason, etag) {
      return request(`/admissions/${id}/reject`, {
        method: 'POST',
        data: { reason },
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
    enrolApplication(id, etag) {
      const appId = assertPositiveId(id);
      return request(`/admissions/${appId}/enrol`, {
        method: 'POST',
        data: {},
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
    verifyDocument(id, docId, { status, reason }, etag) {
      return request(`/admissions/${id}/documents/${docId}/verify`, {
        method: 'PATCH',
        data: reason ? { status, reason } : { status },
        headers: { 'If-Match': etag },
      }).then((res) => res.data);
    },
  };
}
