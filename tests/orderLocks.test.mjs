import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/orderLockService.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
});
const { acquireOrderLock, renewOrderLock, releaseOrderLock } =
  await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

// In-memory model of Postgres's unique order_id and conditional updates/deletes.
function database() {
  const db = { rows: [], beforeDelete: null, fail: false };
  db.from = () => {
    let action = 'read', payload;
    const filters = [];
    const matches = row => filters.every(fn => fn(row));
    const run = async single => {
      await Promise.resolve();
      if (db.fail) return { data: null, error: { code: '42501', message: 'denied' } };
      if (action === 'insert') {
        if (db.rows.some(row => row.order_id === payload.order_id)) {
          return { data: null, error: { code: '23505' } };
        }
        db.rows.push({ ...payload, id: crypto.randomUUID() });
      }
      if (action === 'delete') {
        db.beforeDelete?.();
        db.rows = db.rows.filter(row => !matches(row));
      }
      if (action === 'update') db.rows.forEach(row => { if (matches(row)) Object.assign(row, payload); });
      const rows = db.rows.filter(matches).map(row => ({ ...row }));
      return { data: single ? rows[0] || null : rows, error: null };
    };
    const q = {
      select: () => q,
      eq: (key, value) => { filters.push(row => row[key] === value); return q; },
      lte: (key, value) => { filters.push(row => row[key] <= value); return q; },
      insert: value => { action = 'insert'; payload = value; return q; },
      update: value => { action = 'update'; payload = value; return q; },
      delete: () => { action = 'delete'; return q; },
      maybeSingle: () => run(true),
      then: (resolve, reject) => run(false).then(resolve, reject)
    };
    return q;
  };
  return db;
}

const cajaA = { userId: 'user-a', userName: 'Caja A', sessionId: 'browser-a' };
const cajaB = { userId: 'user-b', userName: 'Caja B', sessionId: 'browser-b' };

test('a saved order can move to another caja after the first one closes it', async () => {
  const db = database();
  assert.equal((await acquireOrderLock(db, 'order', cajaA)).acquired, true);
  assert.equal((await acquireOrderLock(db, 'order', cajaB)).acquired, false);
  await releaseOrderLock(db, 'order', cajaA);
  assert.equal((await acquireOrderLock(db, 'order', cajaB)).acquired, true);
});

test('only one of two concurrent cajas can acquire the same order', async () => {
  const db = database();
  const result = await Promise.all([
    acquireOrderLock(db, 'order', cajaA), acquireOrderLock(db, 'order', cajaB)
  ]);
  assert.equal(result.filter(r => r.acquired).length, 1);
  assert.equal(db.rows.length, 1);
});

test('the same session can reopen its own lock, but another browser with the same login cannot', async () => {
  const db = database();
  assert.equal((await acquireOrderLock(db, 'order', cajaA)).acquired, true);
  assert.equal((await acquireOrderLock(db, 'order', cajaA)).acquired, true);
  assert.equal((await acquireOrderLock(db, 'order', { ...cajaA, sessionId: 'other' })).acquired, false);
});

test('another caja cannot release or renew the owner session, even under the same login', async () => {
  const db = database();
  await acquireOrderLock(db, 'order', cajaA);
  const other = { ...cajaA, sessionId: 'other' };
  assert.equal(await renewOrderLock(db, 'order', other), false);
  await releaseOrderLock(db, 'order', other);
  assert.equal(db.rows.length, 1);
});

test('an expired lock can be claimed, but a renewed lease is never deleted', async () => {
  const db = database();
  await acquireOrderLock(db, 'order', cajaA);
  db.rows[0].expires_at = '2000-01-01T00:00:00.000Z';
  assert.equal((await acquireOrderLock(db, 'order', cajaB)).acquired, true);
  db.rows[0].expires_at = '2000-01-01T00:00:00.000Z';
  db.beforeDelete = () => { db.rows[0].expires_at = '2099-01-01T00:00:00.000Z'; };
  assert.equal((await acquireOrderLock(db, 'order', cajaA)).acquired, false);
  assert.equal(db.rows[0].session_id, cajaB.sessionId);
});

test('database/permission failures do not bypass the lock or pretend the order is busy', async () => {
  const db = database();
  db.fail = true;
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await acquireOrderLock(db, 'order', cajaA);
    assert.equal(result.acquired, false);
    assert.equal(result.reason, 'error');
  } finally { console.error = originalError; }
});
