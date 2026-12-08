import { apiClient } from '../../services/apiClient.js';

async function getAuthenticatedData(path, getToken) {
  const token = await getToken();
  if (!token) {
    throw new Error('Your sign-in session has expired. Please sign in again.');
  }
  const response = await apiClient.get(path, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data.data;
}

export function getStudentResults(getToken) {
  return getAuthenticatedData('/exams/results', getToken);
}

export function getStudentReportCard(getToken, resultId) {
  return getAuthenticatedData(`/exams/results/${encodeURIComponent(resultId)}`, getToken);
}

export function getRequestErrorMessage(error) {
  return error.response?.data?.message || error.message || 'Unable to load examination results.';
}

export function formatMark(value) {
  if (value === null || value === undefined || value === '') return '—';
  return Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
}
