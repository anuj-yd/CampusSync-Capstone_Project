import multer from 'multer';
import { AppError, badRequest } from '../../../common/errors/AppError.js';
import { isDocumentMimeType, MAX_DOCUMENT_BYTES, oversizedDocument, unsupportedDocument }
  from '../validations/document.validation.js';

const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES + 1, files: 1, fields: 1, parts: 3,
    fieldNameSize: 32, fieldSize: 64, headerPairs: 32 },
  fileFilter(_req, file, callback) {
    if (!isDocumentMimeType(file.mimetype)) return callback(unsupportedDocument());
    return callback(null, true);
  },
}).single('file');

export function parseDocumentUpload(req, res, next) {
  if (!req.is('multipart/form-data')) return next(badRequest('Expected multipart form data'));
  return parse(req, res, (error) => {
    if (!error) return next();
    if (error instanceof AppError) return next(error);
    if (error.code === 'LIMIT_FILE_SIZE') return next(oversizedDocument());
    return next(badRequest('Invalid multipart document upload'));
  });
}
