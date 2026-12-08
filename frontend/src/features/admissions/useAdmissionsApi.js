import { useMemo } from 'react';
import { apiClient } from '../../services/apiClient.js';
import { useSessionProfile } from '../auth/SessionProfile.jsx';
import { createAdmissionsApi } from './admissionsApi.js';

export function useAdmissionsApi() {
  const { getToken } = useSessionProfile();
  return useMemo(() => createAdmissionsApi({ client: apiClient, getToken }), [getToken]);
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'document';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
