import { z } from 'zod';

const FEE_TYPES = [
  'TUITION',
  'EXAM',
  'PLACEMENT',
  'HOSTEL_ROOM',
  'HOSTEL_MESS',
  'HOSTEL_FINE',
  'LIBRARY_FINE',
  'EXAM_FINE',
];

const DEMAND_STATUSES = ['PENDING', 'PARTIAL', 'PAID', 'CANCELLED'];
const COUNTER_PAYMENT_MODES = ['CASH', 'CHEQUE', 'DD'];

const positiveInt = z.coerce.number().int().positive();
const strictPositiveInt = z.number().int().positive();
const positiveMoney = z.coerce.number().finite().positive();
const isoDateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }, 'Invalid calendar date');

const paginationQuery = {
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
};

const allocationItemSchema = z.object({
  demandId: strictPositiveInt,
  amount: positiveMoney,
});

const allocationsArraySchema = z
  .array(allocationItemSchema)
  .min(1)
  .refine(
    (items) => new Set(items.map((item) => item.demandId)).size === items.length,
    'Duplicate demandId values are not allowed in allocations'
  );

export const feesValidations = {
  idParam: z.object({
    id: positiveInt,
  }),

  studentIdParam: z.object({
    studentId: positiveInt,
  }),

  createStructureBody: z.object({
    courseId: strictPositiveInt,
    academicYearId: strictPositiveInt,
    termId: strictPositiveInt.nullable().optional(),
    category: z.string().trim().min(1).max(50),
    type: z.enum(FEE_TYPES),
    amount: positiveMoney,
    mandatory: z.boolean().optional().default(true),
    dueDate: isoDateString,
  }),

  listStructuresQuery: z.object({
    courseId: positiveInt.optional(),
    academicYearId: positiveInt.optional(),
    termId: positiveInt.optional(),
    category: z.string().trim().min(1).max(50).optional(),
    type: z.enum(FEE_TYPES).optional(),
    active: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    ...paginationQuery,
  }),

  updateStructureBody: z
    .object({
      termId: strictPositiveInt.nullable().optional(),
      category: z.string().trim().min(1).max(50).optional(),
      type: z.enum(FEE_TYPES).optional(),
      amount: positiveMoney.optional(),
      mandatory: z.boolean().optional(),
      dueDate: isoDateString.optional(),
      active: z.boolean().optional(),
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),

  listMyDemandsQuery: z.object({
    status: z.enum(DEMAND_STATUSES).optional(),
    type: z.enum(FEE_TYPES).optional(),
    ...paginationQuery,
  }),

  createOnlinePaymentBody: z.object({
    allocations: allocationsArraySchema,
    idempotencyKey: z.string().trim().min(1).max(128),
  }),

  createCounterPaymentBody: z.object({
    studentId: strictPositiveInt,
    allocations: allocationsArraySchema,
    method: z.enum(COUNTER_PAYMENT_MODES),
    reference: z.string().trim().min(1).max(100).optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
  }),

  createManualDemandBody: z.object({
    studentId: strictPositiveInt,
    type: z.enum(FEE_TYPES),
    amount: positiveMoney,
    dueDate: isoDateString,
    mandatory: z.boolean().optional().default(true),
    reason: z.string().trim().min(1).max(255),
  }),

  cancelDemandBody: z.object({
    reason: z.string().trim().min(1).max(255),
  }),

  listDefaultersQuery: z.object({
    courseId: positiveInt.optional(),
    academicYearId: positiveInt.optional(),
    termId: positiveInt.optional(),
    ...paginationQuery,
  }),
};
