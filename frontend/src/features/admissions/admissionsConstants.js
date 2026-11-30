export const ADMISSION_CATEGORIES = Object.freeze(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']);
export const ADMISSION_STATUSES = Object.freeze([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'ENROLLED',
  'WITHDRAWN',
]);
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const SUPPORTED_DOCUMENT_TYPES = Object.freeze(['application/pdf', 'image/jpeg', 'image/png']);
export const DOCUMENT_SLOTS = Object.freeze([
  { docType: 'PHOTO', label: 'Passport Photo', accept: '.jpg,.jpeg,.png,image/jpeg,image/png' },
  { docType: 'ID_PROOF', label: 'Government ID Proof', accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' },
  { docType: 'LAST_MARKSHEET', label: 'Last Qualifying Marksheet', accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' },
  { docType: 'CATEGORY_CERT', label: 'Category Certificate', accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' },
  { docType: 'TRANSFER_CERT', label: 'Transfer Certificate (Optional)', accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png' },
]);

export const EDITABLE_FIELDS = Object.freeze([
  'fullName',
  'dob',
  'gender',
  'phone',
  'email',
  'address',
  'category',
  'guardianName',
  'guardianPhone',
  'lastQualification',
  'lastBoard',
  'lastYear',
  'lastPercentage',
]);

export function getRequiredDocumentTypes(category) {
  if (!ADMISSION_CATEGORIES.includes(category)) return [];
  const base = ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET'];
  return category === 'GENERAL' ? base : [...base, 'CATEGORY_CERT'];
}

export function isEditableStatus(status) {
  return status === 'DRAFT' || status === 'CHANGES_REQUESTED';
}

export function statusTone(status) {
  switch (status) {
    case 'APPROVED':
    case 'ENROLLED':
    case 'VERIFIED':
      return 'tone-success';
    case 'REJECTED':
    case 'WITHDRAWN':
      return 'tone-danger';
    case 'CHANGES_REQUESTED':
    case 'PENDING':
      return 'tone-warning';
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
      return 'tone-info';
    default:
      return 'tone-neutral';
  }
}

export function validateDocumentSelection(file) {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return 'Select a non-empty PDF, JPEG, or PNG file.';
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return 'File exceeds the 2 MiB maximum size limit.';
  }
  if (!SUPPORTED_DOCUMENT_TYPES.includes(file.type)) {
    return 'Only PDF, JPEG, and PNG files are supported.';
  }
  return null;
}

export function toDraftPatchPayload(form) {
  const payload = {};
  for (const field of EDITABLE_FIELDS) {
    const raw = form[field];
    if (raw === '' || raw === undefined || raw === null) {
      payload[field] = null;
    } else if (field === 'lastYear') {
      const year = Number(raw);
      payload[field] = Number.isInteger(year) ? year : raw;
    } else if (field === 'lastPercentage') {
      const score = Number(raw);
      payload[field] = Number.isFinite(score) ? score : raw;
    } else {
      payload[field] = typeof raw === 'string' ? raw.trim() : raw;
    }
  }
  return payload;
}

export function validateSubmissionForm(form) {
  const errors = {};
  for (const field of EDITABLE_FIELDS) {
    const val = form[field];
    if (val === '' || val === null || val === undefined) {
      errors[field] = 'This field is required for submission.';
    }
  }
  if (!errors.category && !ADMISSION_CATEGORIES.includes(form.category)) {
    errors.category = 'Select a supported category (GENERAL, OBC, SC, ST, EWS).';
  }
  if (!errors.lastYear) {
    const year = Number(form.lastYear);
    if (!Number.isInteger(year) || year < 1950 || year > new Date().getUTCFullYear()) {
      errors.lastYear = 'Enter a valid passing year.';
    }
  }
  if (!errors.lastPercentage) {
    const score = Number(form.lastPercentage);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      errors.lastPercentage = 'Enter a percentage between 0 and 100.';
    }
  }
  return errors;
}

export function buildOfficerActions(status) {
  switch (status) {
    case 'SUBMITTED':
      return ['startReview'];
    case 'UNDER_REVIEW':
      return ['requestChanges', 'approve', 'reject'];
    case 'APPROVED':
      return ['enrol'];
    default:
      return [];
  }
}
