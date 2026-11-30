import { z } from 'zod';
import { AdmissionStatus } from '@prisma/client';

const maxInt = 2_147_483_647;
const id = z.number().int().positive().max(maxInt);
const queryInteger = (max) => z.string().regex(/^[1-9]\d{0,9}$/)
  .transform(Number).pipe(z.number().int().positive().max(max));
const text = (limit) => z.string().trim().min(1).max(limit);
const phone = text(32).regex(/^[+\d][\d ().-]*$/).refine((input) => /\d/.test(input));
const date = z.string().date().refine((input) => {
  const timestamp = Date.parse(input);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === input &&
    input <= new Date().toISOString().slice(0, 10) && !input.startsWith('0000');
});

const snapshot = z.object({
  fullName: text(200),
  dob: date,
  gender: text(80),
  phone,
  email: text(254).email(),
  address: text(1000),
  category: text(80),
  guardianName: text(200),
  guardianPhone: phone,
  lastQualification: text(200),
  lastBoard: text(200),
  lastYear: z.number().int().positive().refine((year) => year <= new Date().getUTCFullYear()),
  lastPercentage: z.number().min(0).max(100).multipleOf(0.01),
}).strict();

export const editableFields = Object.freeze(Object.keys(snapshot.shape));
const draftFields = z.object(Object.fromEntries(Object.entries(snapshot.shape)
  .map(([field, validator]) => [field, validator.nullable().optional()]))).strict();

export const admissionsValidations = {
  create: draftFields.extend({ courseId: id, academicYearId: id }),
  update: draftFields.refine((body) => Object.keys(body).length > 0, 'Provide an editable field'),
  submission: snapshot,
  params: z.object({ id: queryInteger(maxInt) }).strict(),
  documentParams: z.object({ id: queryInteger(maxInt), docId: queryInteger(maxInt) }).strict(),
  pagination: z.object({
    page: queryInteger(Math.floor(maxInt / 100)).optional(),
    limit: queryInteger(100).optional(),
  }),
  actionBody: z.object({}).strict().default({}),
  withdraw: z.object({ reason: text(1000).optional() }).strict().default({}),
  reviewReason: z.object({ reason: text(1000) }).strict(),
  verification: z.object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    reason: text(1000).optional(),
  }).strict().refine((body) => body.status !== 'REJECTED' || body.reason, {
    message: 'A rejection reason is required', path: ['reason'],
  }),
};

admissionsValidations.list = admissionsValidations.pagination.extend({
  status: z.nativeEnum(AdmissionStatus).optional(),
  academicYearId: queryInteger(maxInt).optional(),
}).strict();

const timestamp = z.string().datetime().transform((value) => new Date(value));
admissionsValidations.queue = admissionsValidations.pagination.extend({
  status: z.nativeEnum(AdmissionStatus).optional(),
  courseId: queryInteger(maxInt).optional(),
  academicYearId: queryInteger(maxInt).optional(),
  submittedFrom: timestamp.optional(),
  submittedTo: timestamp.optional(),
}).strict().refine(({ submittedFrom, submittedTo }) =>
  !submittedFrom || !submittedTo || submittedFrom <= submittedTo, 'Invalid submission date range');
