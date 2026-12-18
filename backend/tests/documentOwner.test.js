import test from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../src/database/db.js';
import { listDocuments, requireOwner } from '../src/controllers/document.controller.js';
import { documentService } from '../src/services/document.service.js';

const req = { user: { userId: 'new' }, organization: { id: 'org' }, params: { id: 'scan' }, query: { uploadedBy: 'old' } };
test('another uploader in the same organization cannot populate history or its count', async t => {
  const seeded = [{ id: 'scan', uploaded_by: 'old' }];
  const visible = (sql, args) => {
    assert.match(sql, /d\.organization_id = \?.*d\.uploaded_by = \?/);
    assert.deepEqual(args.slice(0, 2), ['org', 'new']);
    return seeded.filter(row => row.uploaded_by === args[1]);
  };
  t.mock.method(db, 'queryOne', async (sql, args) => ({ total: visible(sql, args).length }));
  t.mock.method(db, 'query', async (sql, args) => visible(sql, args));
  const res = { status() { return this; }, json(body) { return body; } };
  const body = await listDocuments(req, res, assert.fail);
  assert.deepEqual(body.data, []);
  assert.equal(body.pagination.total, 0);
});
test('only the uploader can open the scan', async t => {
  t.mock.method(documentService, 'getDocumentById', async () => ({ uploaded_by: 'old' }));
  for (const userId of ['new','old']) {
    let called = false;
    await requireOwner({ ...req, user: { userId } }, {}, err => {
      called = true;
      assert.equal(err?.code, userId === 'new' ? 'DOCUMENT_NOT_FOUND' : undefined);
    });
    assert.ok(called);
  }
});

test.after(() => db.close());
