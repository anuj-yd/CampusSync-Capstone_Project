import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import '../src/config/env.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/common/constants/roles.js';
import { disconnectPrismaClient, getPrismaClient } from '../src/infrastructure/database/prisma.js';

const STAFF_ROLES = new Set([ROLES.ADMISSION_OFFICER]);

function readArg(flag) {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

if (env.nodeEnv === 'production') {
  console.error('Refusing to run local staff assignment script in production.');
  process.exit(1);
}

const email = readArg('--email')?.trim().toLowerCase();
const role = readArg('--role')?.trim();

if (!email || !STAFF_ROLES.has(role)) {
  console.error('Usage: npm --prefix backend run assign:staff-role -- --email <user-email> --role ADMISSION_OFFICER');
  process.exit(1);
}

const prisma = getPrismaClient();
try {
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, email: true, name: true, role: true, clerkUserId: true },
  });
  if (!user) {
    console.error(`No provisioned user found for email: ${email}. Sign in once first so Clerk provisions the user.`);
    process.exit(1);
  }
  if (user.role === role) {
    console.log(`User ${user.email} (id=${user.id}) already has role ${role}.`);
    process.exit(0);
  }

  const rl = createInterface({ input: stdin, output: stdout });
  try {
    console.log(`Target user: id=${user.id}, email=${user.email}, currentRole=${user.role} -> newRole=${role}`);
    const answer = await rl.question('Type CONFIRM to apply this role change: ');
    if (answer.trim() !== 'CONFIRM') {
      console.log('Aborted. No database changes were made.');
      process.exit(0);
    }
  } finally {
    rl.close();
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { role },
    select: { id: true, email: true, role: true },
  });
  console.log(`Updated user id=${updated.id} (${updated.email}) to role=${updated.role}.`);
} finally {
  await disconnectPrismaClient();
}
