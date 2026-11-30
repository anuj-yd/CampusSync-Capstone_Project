import { requireOwnership } from '../../../common/auth/clerkAuth.js';
import { ROLES } from '../../../common/constants/roles.js';

function internalId(value) {
  if (!/^[1-9]\d*$/.test(value ?? '')) return null;
  const id = Number(value);
  return id <= 2_147_483_647 ? id : null;
}

export function requireAdmissionAccess({ load, resource = 'application', action = 'read' }) {
  if (!['application', 'document'].includes(resource) ||
      !['read', 'owner', 'review'].includes(action) || typeof load !== 'function') {
    throw new TypeError('Invalid Admissions authorization policy');
  }
  return requireOwnership(async ({ user, params }) => {
    const admissionId = internalId(params.id);
    const documentId = resource === 'document' ? internalId(params.docId) : null;
    if (!admissionId || (resource === 'document' && !documentId)) return false;

    const isStudentOwnerAction = user.role === ROLES.STUDENT && action !== 'review';
    const isAllowedStaff =
      (user.role === ROLES.ADMISSION_OFFICER && action !== 'owner') ||
      (user.role === ROLES.ADMIN && action === 'read');
    if (!isStudentOwnerAction && !isAllowedStaff) return false;

    // The document resolver must return its actual parent and that parent's owner.
    const record = await load({ admissionId, documentId });
    if (!record || record.admissionId !== admissionId ||
        (resource === 'document' && record.documentId !== documentId)) return false;
    return isAllowedStaff || record.applicantUserId === user.id;
  });
}
