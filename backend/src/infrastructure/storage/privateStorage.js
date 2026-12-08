import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { env } from '../../config/env.js';
import { serviceUnavailable } from '../../common/errors/AppError.js';

const backendRoot = fileURLToPath(new URL('../../../', import.meta.url));
const repositoryRoot = path.dirname(path.resolve(backendRoot));
const validKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(pdf|jpg|png)$/;
const unavailable = () => serviceUnavailable('Private document storage is unavailable');
const inside = (parent, candidate) => {
  const relative = path.relative(parent, candidate);
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
};

export function createLocalPrivateStorage(rootPath) {
  const root = path.resolve(rootPath);

  async function verifyExistingPrefix(directory) {
    try {
      if (path.relative(directory, await realpath(directory)) !== '') throw unavailable();
    } catch (error) {
      const parent = path.dirname(directory);
      if (error.code !== 'ENOENT' || parent === directory) throw error;
      await verifyExistingPrefix(parent);
    }
  }

  async function location(key) {
    if (typeof key !== 'string' || !validKey.test(key)) throw unavailable();
    if (inside(repositoryRoot, root) && ![repositoryRoot, backendRoot]
      .some((base) => inside(path.join(base, 'storage', 'private'), root))) throw unavailable();
    await verifyExistingPrefix(root);
    await mkdir(root, { recursive: true, mode: 0o700 });
    if (path.relative(root, await realpath(root)) !== '') throw unavailable();
    const info = await lstat(root);
    if (!info.isDirectory() || (process.platform !== 'win32' && (info.mode & 0o077) !== 0)) throw unavailable();
    return path.join(root, key);
  }

  async function readHandle(key) {
    let handle;
    try {
      const target = await location(key);
      if (!(await lstat(target)).isFile()) throw unavailable();
      handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      if (!(await handle.stat()).isFile()) throw unavailable();
      return handle;
    } catch (error) {
      await handle?.close().catch(() => {});
      if (error.code === 'ENOENT') return null;
      throw unavailable();
    }
  }

  return {
    getBasePath: () => root,
    async saveFile(buffer, extension) {
      const key = `${randomUUID()}.${extension}`;
      let target;
      let handle;
      try {
        target = await location(key);
        handle = await open(target, 'wx', 0o600);
        await handle.writeFile(buffer);
        await handle.close();
        return key;
      } catch {
        if (handle) {
          await handle.close().catch(() => {});
          await unlink(target).catch(() => {});
        }
        throw unavailable();
      }
    },
    async getFileStream(key) {
      const handle = await readHandle(key);
      return handle?.createReadStream() ?? null;
    },
    async hasFile(key, sizeBytes) {
      if (typeof key !== 'string' || !validKey.test(key)) return false;
      const handle = await readHandle(key);
      if (!handle) return false;
      try {
        return (await handle.stat()).size === sizeBytes;
      } catch {
        throw unavailable();
      } finally {
        await handle.close().catch(() => {});
      }
    },
    async deleteFile(key) {
      try {
        await unlink(await location(key));
      } catch (error) {
        if (error.code !== 'ENOENT') throw unavailable();
      }
    },
    async resolveFilePath(key, expectedSizeBytes) {
      const handle = await readHandle(key);
      if (!handle) return null;
      try {
        const stats = await handle.stat();
        if (Number.isInteger(expectedSizeBytes) && stats.size !== expectedSizeBytes) {
          return null;
        }
        const target = await location(key);
        const resolved = await realpath(target);
        if (!inside(root, resolved) || path.relative(target, resolved) !== '') {
          throw unavailable();
        }
        return resolved;
      } finally {
        await handle.close().catch(() => {});
      }
    },
  };
}

export const privateStorage = env.storageDriver === 'local'
  ? createLocalPrivateStorage(path.resolve(backendRoot, env.privateStoragePath))
  : { saveFile: async () => { throw unavailable(); }, getFileStream: async () => { throw unavailable(); },
    deleteFile: async () => { throw unavailable(); }, hasFile: async () => { throw unavailable(); },
    resolveFilePath: async () => null };
