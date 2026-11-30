import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { createAdmissionsRouter } from '../src/modules/admissions/routes/admissions.routes.js';
import { createAdmissionDocumentsService } from '../src/modules/admissions/services/admissionDocuments.service.js';
import { createLocalPrivateStorage } from '../src/infrastructure/storage/privateStorage.js';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { MAX_DOCUMENT_BYTES, validateDocumentFile } from '../src/modules/admissions/validations/document.validation.js';

const pdf = Buffer.from('%PDF-1.7\nexample');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'campussync-documents-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const privateFiles = createLocalPrivateStorage(await realpath(root));
  const warnings = [];
  const controls = { auditFailure: false, saveFailure: false, deleteFailure: false, changeStatusAtLock: false };
  let state = { documents: [], logs: [], next: 1 };
  const applications = new Map([[1, { id: 1, applicantUserId: 1, status: 'DRAFT' }],
    [2, { id: 2, applicantUserId: 2, status: 'DRAFT' }]]);
  let tail = Promise.resolve();
  const repository = {
    transaction(work) {
      const operation = tail.then(async () => {
        const tx = structuredClone(state);
        const result = await work(tx);
        state = tx;
        return result;
      });
      tail = operation.catch(() => {});
      return operation;
    },
    lockOwned(id, user) {
      const app = applications.get(id);
      if (controls.changeStatusAtLock) app.status = 'SUBMITTED';
      return app?.applicantUserId === user ? app : null;
    },
    listDocuments(id) { return state.documents.filter((doc) => doc.admissionId === id); },
    findDocument(id, docId, tx = state) {
      return tx.documents.find((doc) => doc.admissionId === id && doc.id === docId);
    },
    findDocumentSlot(id, type, tx) {
      return tx.documents.find((doc) => doc.admissionId === id && doc.docType === type);
    },
    saveDocument(data, previous, tx) {
      const value = { ...data, id: previous?.id ?? tx.next++, updatedAt: new Date() };
      tx.documents = [...tx.documents.filter((doc) => doc.id !== value.id), value];
      return value;
    },
    deleteDocument(id, tx) { tx.documents = tx.documents.filter((doc) => doc.id !== id); },
  };
  const storage = {
    ...privateFiles,
    saveFile(...args) {
      if (controls.saveFailure) throw new Error('synthetic private storage failure');
      return privateFiles.saveFile(...args);
    },
    deleteFile(key) {
      if (controls.deleteFailure) throw new Error('synthetic private cleanup failure');
      return privateFiles.deleteFile(key);
    },
  };
  const documents = createAdmissionDocumentsService({
    repository, storage, reportCleanup: (stage) => warnings.push(stage),
    audit(tx, entry) {
      if (controls.auditFailure) throw new Error('synthetic private database failure');
      tx.logs.push(entry);
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/api/admissions', createAdmissionsRouter({
    service: { find: async (id) => applications.get(id) }, documents,
    review: {
      read: async (id) => ({ application: applications.get(id), submissionId: null,
        documents: repository.listDocuments(id) }),
      assertCleared: async () => {},
    },
    auth(req, _res, next) {
      const identities = {
        owner: { id: 1, role: 'STUDENT' }, other: { id: 2, role: 'STUDENT' },
        officer: { id: 3, role: 'ADMISSION_OFFICER' }, admin: { id: 4, role: 'ADMIN' },
      };
      req.user = identities[req.headers.authorization];
      next();
    },
  }));
  app.use(errorHandler);
  const http = request(app);
  const call = (method, suffix = '', identity = 'owner', appId = 1) =>
    http[method](`/api/admissions/${appId}/documents${suffix}`).set('Authorization', identity);
  const upload = ({ file = pdf, type = 'application/pdf', name = 'document.pdf',
    docType = 'PHOTO', identity = 'owner', appId = 1 } = {}) =>
    call('post', '', identity, appId).field('docType', docType).attach('file', file, { filename: name, contentType: type });
  return { root, privateFiles, controls, applications, warnings, call, upload, get state() { return state; } };
}

test('actual multipart validates PDF, JPEG, PNG and enforces field, part and byte boundaries', async (t) => {
  const f = await fixture(t);
  await f.upload().expect(201);
  await f.upload({ file: jpeg, type: 'image/jpeg', docType: 'ID_PROOF' }).expect(201);
  await f.upload({ file: png, type: 'image/png', docType: 'LAST_MARKSHEET' }).expect(201);
  await f.upload({ file: Buffer.concat([pdf, Buffer.alloc(MAX_DOCUMENT_BYTES - pdf.length)]),
    docType: 'TRANSFER_CERT' }).expect(201);
  const oversized = await f.upload({ file: Buffer.alloc(MAX_DOCUMENT_BYTES + 1) }).expect(413);
  assert.equal(oversized.body.error.code, 'PAYLOAD_TOO_LARGE');
  await f.upload({ file: pdf, type: 'image/png' }).expect(415);
  await f.upload({ file: Buffer.from('<svg/>'), type: 'image/svg+xml' }).expect(415);
  await f.upload({ file: Buffer.alloc(0) }).expect(400);
  await f.upload({ docType: 'UNKNOWN' }).expect(400);
  await f.call('post').field('docType', 'PHOTO').attach('file', pdf, 'first.pdf')
    .attach('file', pdf, 'second.pdf').expect(400);
  await f.call('post').field('docType', 'PHOTO').field('verifiedBy', '1')
    .attach('file', pdf, 'one.pdf').expect(400);
  await f.call('post').set('Content-Type', 'multipart/form-data; boundary=X')
    .send('--X\r\nContent-Disposition: form-data; name="docType"\r\n\r\nPHOTO').expect(400);
  assert.equal((await readdir(f.root)).length, 4);
  assert.match(validateDocumentFile({
    buffer: pdf, mimetype: 'application/pdf', originalname: 'C:\\private\\bad\r\n"name.exe',
  }).originalName, /^bad___name\.pdf$/);
});

test('authorization runs before parsing and downloads are scoped, streamed and private', async (t) => {
  const f = await fixture(t);
  await f.call('post', '', 'unauthenticated').send({ invalid: true }).expect(401);
  await f.call('post', '', 'officer').send({ invalid: true }).expect(403);
  await f.call('post', '', 'other').send({ invalid: true }).expect(403);
  f.applications.get(1).status = 'SUBMITTED';
  await f.call('post').send({ invalid: true }).expect(409);
  f.applications.get(1).status = 'CHANGES_REQUESTED';
  const created = await f.upload({ file: png, type: 'image/png', name: 'safe.png' }).expect(201);
  const id = created.body.data.document.id;
  const key = f.state.documents[0].filePath;
  assert.equal(await f.privateFiles.hasFile(key, png.length), true);
  assert.equal(await f.privateFiles.hasFile(key, png.length + 1), false);
  assert.doesNotMatch(JSON.stringify(created.body), /filePath|verifiedBy/);
  for (const role of ['owner', 'officer', 'admin']) {
    const download = await f.call('get', `/${id}/download`, role).expect(200);
    assert.deepEqual(download.body, png);
    assert.equal(download.headers['content-type'], 'image/png');
    assert.equal(download.headers['content-disposition'], 'attachment; filename="safe.png"');
    assert.match(download.headers['cache-control'], /no-store/);
    assert.equal(download.headers['x-content-type-options'], 'nosniff');
  }
  await f.call('get', `/${id}/download`, 'other').expect(403);
  await f.call('get', `/${id}/download`, 'officer', 2).expect(404);
  await f.call('delete', `/${id}`, 'other').expect(403);
  await f.call('delete', `/${id}`, 'admin').expect(403);
  const listed = await f.call('get', '', 'admin').expect(200);
  assert.equal(listed.body.data[0].verificationStatus, 'PENDING');
  assert.doesNotMatch(JSON.stringify(listed.body), /filePath|verifiedBy/);
  await f.privateFiles.deleteFile(f.state.documents[0].filePath);
  assert.equal(await f.privateFiles.hasFile(key, png.length), false);
  await f.call('get', `/${id}/download`).expect(404);
});

test('replacement resets verification and preserves data during rollback and cleanup failures', async (t) => {
  const f = await fixture(t);
  await f.upload().expect(201);
  let [previous] = f.state.documents;
  Object.assign(previous, { verificationStatus: 'VERIFIED', verifiedBy: 3, verifiedAt: new Date(), remark: 'reviewed' });
  f.controls.auditFailure = true;
  await f.upload().expect(500);
  assert.deepEqual(await readdir(f.root), [previous.filePath]);
  assert.equal(f.state.documents[0].verificationStatus, 'VERIFIED');
  f.controls.auditFailure = false;
  f.controls.saveFailure = true;
  await f.upload().expect(500);
  assert.deepEqual(await readdir(f.root), [previous.filePath]);
  f.controls.saveFailure = false;
  f.controls.deleteFailure = true;
  const replacement = await f.upload().expect(200);
  assert.equal(replacement.body.data.cleanupPending, true);
  const [current] = f.state.documents;
  assert.equal(current.id, previous.id);
  assert.notEqual(current.filePath, previous.filePath);
  assert.equal(current.verificationStatus, 'PENDING');
  for (const field of ['verifiedBy', 'verifiedAt', 'remark']) assert.equal(current[field], null);
  assert.equal(f.state.logs.at(-1).action, 'REPLACE');
  assert.doesNotMatch(JSON.stringify(f.state.logs), /filePath|document\.pdf/);
  const deleted = await f.call('delete', `/${current.id}`).expect(200);
  assert.equal(deleted.body.data.cleanupPending, true);
  assert.equal(f.state.documents.length, 0);
  assert.deepEqual(f.warnings, ['replacement_cleanup', 'deletion_cleanup']);
});

test('serialized replacement and submission conflict never delete a referenced object', async (t) => {
  const f = await fixture(t);
  await f.upload().expect(201);
  const concurrent = await Promise.all([f.upload(), f.upload()]);
  assert.deepEqual(concurrent.map(({ status }) => status), [200, 200]);
  assert.equal(f.state.documents.length, 1);
  assert.deepEqual(await readdir(f.root), [f.state.documents[0].filePath]);
  f.controls.changeStatusAtLock = true;
  await f.upload().expect(409);
  assert.deepEqual(await readdir(f.root), [f.state.documents[0].filePath]);
  await f.call('delete', '/1').expect(409);
  f.controls.changeStatusAtLock = false;
  f.applications.get(1).status = 'DRAFT';
  await f.call('delete', '/1').expect(200);
  assert.equal(f.state.documents.length, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test('private filesystem adapter rejects traversal and refuses a linked storage root', async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.privateFiles.getFileStream('../escape.pdf'), { statusCode: 503 });
  const rootLink = path.join(f.root, 'linked');
  await symlink(f.root, rootLink, 'junction');
  await assert.rejects(createLocalPrivateStorage(path.join(rootLink, 'descendant')).saveFile(pdf, 'pdf'), { statusCode: 503 });
  assert.deepEqual(await readdir(f.root), ['linked']);
});
