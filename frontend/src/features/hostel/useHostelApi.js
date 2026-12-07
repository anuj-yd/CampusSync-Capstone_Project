import { useMemo } from 'react';
import { apiClient } from '../../services/apiClient.js';
import { createHostelApi } from './hostelApi.js';

export function useHostelApi({ getToken, client = apiClient } = {}) {
  return useMemo(() => createHostelApi({ client, getToken }), [client, getToken]);
}
