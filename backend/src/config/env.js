import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const requiredInProduction = [
  'DATABASE_URL',
  'CLERK_SECRET_KEY',
  'CLERK_PUBLISHABLE_KEY',
];

export function validateEnv() {
  if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  let frontendOrigin;
  try {
    frontendOrigin = new URL(env.frontendUrl);
  } catch {
    throw new Error('FRONTEND_URL must be an HTTP(S) origin');
  }
  if (!['http:', 'https:'].includes(frontendOrigin.protocol) ||
      frontendOrigin.origin !== env.frontendUrl) {
    throw new Error('FRONTEND_URL must be an HTTP(S) origin');
  }
  if (process.env.NODE_ENV === 'production') {
    const missing = requiredInProduction.filter((key) => !process.env[key]);
    if (missing.length > 0) {
      throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
  }
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  appTimezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  databaseUrl: process.env.DATABASE_URL || '',
  clerkPublishableKey: process.env.CLERK_PUBLISHABLE_KEY || '',
  clerkSecretKey: process.env.CLERK_SECRET_KEY || '',
  clerkWebhookSecret: process.env.CLERK_WEBHOOK_SECRET || '',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  privateStoragePath: process.env.PRIVATE_STORAGE_PATH || './storage/private',
  admissionsOpenAcademicYears: process.env.ADMISSIONS_OPEN_ACADEMIC_YEARS || '',
  admissionsDocumentPolicyApproved: process.env.ADMISSIONS_DOCUMENT_POLICY_APPROVED === 'true',
  admissionsApprovedCategories: process.env.ADMISSIONS_APPROVED_CATEGORIES || '',
  malwareScannerEnabled: process.env.MALWARE_SCANNER_ENABLED === 'true',
  malwareScannerDriver: process.env.MALWARE_SCANNER_DRIVER || '',
  malwareScannerProductionApproved: process.env.MALWARE_SCANNER_PRODUCTION_APPROVED === 'true',
  malwareScannerTimeoutMs: Number(process.env.MALWARE_SCANNER_TIMEOUT_MS || 15000),
  malwareScannerMaxConcurrency: Number(process.env.MALWARE_SCANNER_MAX_CONCURRENCY || 2),
  malwareScannerMaxSignatureAgeDays: Number(process.env.MALWARE_SCANNER_MAX_SIGNATURE_AGE_DAYS || 7),
};
