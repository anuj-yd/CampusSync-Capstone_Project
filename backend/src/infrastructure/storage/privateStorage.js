import path from 'node:path';
import { env } from '../../config/env.js';

/**
 * Private file storage adapter placeholder.
 * Files must never be served from public static directories; access requires
 * ownership/role verification and randomized object keys.
 */
export const privateStorage = {
  getBasePath() {
    return path.resolve(env.privateStoragePath);
  },
  async saveFile() {
    throw new Error('Private storage adapter not implemented in Phase 1 skeleton');
  },
  async getFileStream() {
    throw new Error('Private storage adapter not implemented in Phase 1 skeleton');
  },
};
