import { DocType } from '@prisma/client';
import { badRequest, serviceUnavailable } from '../../../common/errors/AppError.js';

export const MVP_DOCUMENT_CATEGORIES = Object.freeze(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']);
const allowedMvpCategories = new Set(MVP_DOCUMENT_CATEGORIES);
const common = [DocType.PHOTO, DocType.ID_PROOF, DocType.LAST_MARKSHEET];

export function createRequiredDocumentPolicy({ approvedCategories, courseOverrides = {} } = {}) {
  const categories = approvedCategories && new Set(approvedCategories);
  return function getRequiredDocuments(courseId, category) {
    if (!categories) throw serviceUnavailable('Required-document policy is unavailable');
    if (!categories.has(category)) throw badRequest('Unsupported application category', 'VALIDATION_ERROR');

    const required = category === 'GENERAL' ? [...common] : [...common, DocType.CATEGORY_CERT];
    return [...new Set([...required, ...(courseOverrides[courseId] ?? [])])];
  };
}

export function createConfiguredDocumentPolicy({ approved = false, categories = '' } = {}) {
  if (approved !== true) {
    return createRequiredDocumentPolicy();
  }
  const parsed = typeof categories === 'string' && categories.trim()
    ? categories.split(',').map((item) => item.trim()).filter(Boolean)
    : [...MVP_DOCUMENT_CATEGORIES];
  if (!parsed.length || parsed.some((category) => !allowedMvpCategories.has(category))) {
    return createRequiredDocumentPolicy();
  }
  return createRequiredDocumentPolicy({ approvedCategories: parsed });
}
