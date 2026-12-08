import { z } from 'zod';
import { DocType } from '@prisma/client';
import { AppError, badRequest } from '../../../common/errors/AppError.js';

export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const types = new Map([
  ['application/pdf', ['pdf', Buffer.from('%PDF-')]],
  ['image/jpeg', ['jpg', Buffer.from([0xff, 0xd8, 0xff])]],
  ['image/png', ['png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]],
]);

export const isDocumentMimeType = (type) => types.has(type);
export const unsupportedDocument = () => new AppError('Unsupported document media type', 415, 'UNSUPPORTED_MEDIA_TYPE');
export const oversizedDocument = () => new AppError('Document exceeds the 2 MiB limit', 413, 'PAYLOAD_TOO_LARGE');
export const documentFields = z.object({ docType: z.nativeEnum(DocType) }).strict();

export function safeDocumentName(input, mimeType) {
  const extension = types.get(mimeType)?.[0];
  if (!extension) throw unsupportedDocument();
  const leaf = String(input ?? '').split(/[/\\]/).at(-1);
  const stem = leaf.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `${stem || 'document'}.${extension}`;
}

export function validateDocumentFile(file) {
  if (!Buffer.isBuffer(file?.buffer) || !file.buffer.length) throw badRequest('A nonempty file is required');
  if (file.buffer.length > MAX_DOCUMENT_BYTES) throw oversizedDocument();
  const type = types.get(file.mimetype);
  if (!type || file.buffer.length <= type[1].length || !file.buffer.subarray(0, type[1].length).equals(type[1])) {
    throw unsupportedDocument();
  }
  return {
    extension: type[0], mimeType: file.mimetype,
    sizeBytes: file.buffer.length, originalName: safeDocumentName(file.originalname, file.mimetype),
  };
}
