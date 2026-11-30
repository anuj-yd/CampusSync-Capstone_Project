import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DOCUMENT_BYTES,
  buildOfficerActions,
  getRequiredDocumentTypes,
  isEditableStatus,
  toDraftPatchPayload,
  validateDocumentSelection,
  validateSubmissionForm,
} from '../src/features/admissions/admissionsConstants.js';
import { createAdmissionsApi } from '../src/features/admissions/admissionsApi.js';

test('required-document checklist and file validation match backend MVP rules', () => {
  assert.deepEqual(getRequiredDocumentTypes('GENERAL'), ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']);
  assert.deepEqual(getRequiredDocumentTypes('OBC'), ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET', 'CATEGORY_CERT']);
  assert.deepEqual(getRequiredDocumentTypes('INVALID'), []);

  assert.equal(validateDocumentSelection(null), 'Select a non-empty PDF, JPEG, or PNG file.');
  assert.equal(validateDocumentSelection({ size: MAX_DOCUMENT_BYTES + 1, type: 'application/pdf' }), 'File exceeds the 2 MiB maximum size limit.');
  assert.equal(validateDocumentSelection({ size: 1024, type: 'text/plain' }), 'Only PDF, JPEG, and PNG files are supported.');
  assert.equal(validateDocumentSelection({ size: 1024, type: 'application/pdf' }), null);
  assert.equal(validateDocumentSelection({ size: 1024, type: 'image/jpeg' }), null);
  assert.equal(validateDocumentSelection({ size: 1024, type: 'image/png' }), null);
});

test('draft payload, submission validation, and officer action state helpers work consistently', () => {
  assert.equal(isEditableStatus('DRAFT'), true);
  assert.equal(isEditableStatus('CHANGES_REQUESTED'), true);
  assert.equal(isEditableStatus('SUBMITTED'), false);

  const patch = toDraftPatchPayload({ fullName: '  Alice  ', lastYear: '2024', lastPercentage: '88.5', dob: '' });
  assert.equal(patch.fullName, 'Alice');
  assert.equal(patch.lastYear, 2024);
  assert.equal(patch.lastPercentage, 88.5);
  assert.equal(patch.dob, null);

  const errors = validateSubmissionForm({ fullName: 'Alice' });
  assert.equal(Boolean(errors.dob), true);
  assert.equal(Boolean(errors.category), true);

  assert.deepEqual(buildOfficerActions('SUBMITTED'), ['startReview']);
  assert.deepEqual(buildOfficerActions('UNDER_REVIEW'), ['requestChanges', 'approve', 'reject']);
  assert.deepEqual(buildOfficerActions('APPROVED'), ['enrol']);
  assert.deepEqual(buildOfficerActions('ENROLLED'), []);
});

test('Admissions API client enforces relative paths, sends If-Match, and surfaces 412 errors', async () => {
  const requests = [];
  const api = createAdmissionsApi({
    getToken: async () => 'jwt-fixture',
    client: {
      request: async (config) => {
        requests.push(config);
        if (config.url === '/admissions/9/approve') {
          throw { response: { status: 412, data: { message: 'Review version is stale', error: { code: 'PRECONDITION_FAILED' } } } };
        }
        if (config.url === '/admissions/9/enrol') {
          throw { response: { status: 503, data: { message: 'Fees service is unavailable for enrolment', error: { code: 'FEES_SERVICE_UNAVAILABLE' } } } };
        }
        return {
          data: { success: true, data: { id: 9, status: 'UNDER_REVIEW' }, message: 'ok' },
          headers: { etag: '"v1"' },
        };
      },
    },
  });

  assert.throws(() => api.getApplication('https://evil.test/admissions/1'), TypeError);

  const res = await api.getApplication(9);
  assert.equal(res.etag, '"v1"');
  assert.equal(requests[0].headers.Authorization, 'Bearer jwt-fixture');

  await api.startReview(9, '"v1"');
  assert.equal(requests[1].headers['If-Match'], '"v1"');

  await assert.rejects(api.approveApplication(9, '"v0"'), {
    status: 412,
    code: 'PRECONDITION_FAILED',
  });

  await assert.rejects(api.enrolApplication(9, '"v1"'), {
    status: 503,
    code: 'FEES_SERVICE_UNAVAILABLE',
  });
});
