import '../src/config/env.js';
import { disconnectPrismaClient } from '../src/infrastructure/database/prisma.js';
import { seedCoreCatalog } from '../src/modules/core/index.js';

try {
  const result = await seedCoreCatalog();
  console.log(JSON.stringify({
    seeded: true,
    department: { id: result.department.id, code: result.department.code },
    course: { id: result.course.id, code: result.course.code },
    academicYear: { id: result.academicYear.id, label: result.academicYear.label },
    academicTerm: { id: result.academicTerm.id, ordinal: result.academicTerm.ordinal },
  }));
} finally {
  await disconnectPrismaClient();
}
