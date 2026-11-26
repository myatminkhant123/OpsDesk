import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
import { seed } from '../server/seed.mjs';
import { runEscalation } from '../server/incidents.mjs';

const webhookKey = 'integration-webhook';
const memberKey = 'integration-account-access-key';
let db, server, base, lead, engineer, outsider;
before(async () => {
  db = await openDatabase({ url: process.env.TEST_DATABASE_URL });
  await seed(db, { demo: false });
  ({ server, base } = await listen(createApp(db, { webhookKey })));
  lead = await login('maya');
  engineer = await login('daniel');
  outsider = await login('alex');
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) await db.close();
});

async function listen(app) {
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function call(path, { body, headers, cookie, target = base } = {}) {
  const response = await fetch(target + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

async function login(memberId) {
  const response = await call('/session', { body: { memberId } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  return response.headers.get('set-cookie').split(';')[0];
}

function webhook(fields = {}, headers = { Authorization: 'Bearer ' + webhookKey }) {
  return call('/webhooks/backup-monitor', {
    headers,
    body: { eventId: randomUUID(), title: 'Backup failed', detail: 'Snapshot upload timed out.', service: 'Database', severity: 'P1', ...fields },
  });
}

test('webhook validates credentials and input and deduplicates concurrent deliveries', async () => {
  assert.equal((await webhook({}, {})).status, 401);
  assert.equal((await webhook({ severity: 'P0' })).status, 400);
  const eventId = randomUUID();
  const deliveries = await Promise.all(Array.from({ length: 5 }, () => webhook({ eventId })));
  assert.equal(deliveries.filter((item) => item.status === 201).length, 1);
  assert.equal(deliveries.filter((item) => item.status === 200 && item.data.duplicate).length, 4);
  assert.equal(new Set(deliveries.map((item) => item.data.id)).size, 1);
  assert.equal((await webhook({ eventId, severity: 'P2' })).status, 409);
  const incident = await call(`/incidents/${deliveries[0].data.id}`, { cookie: lead });
  assert.equal(incident.data.timeline.length, 1);
});

test('role checks and state transitions are enforced by the API', async () => {
  const { data: { id } } = await webhook();
  const path = `/incidents/${id}`;
  const assign = { action: 'assign', assigneeId: 'daniel' };
  assert.equal((await call('/workspace')).status, 401);
  assert.equal((await call(path, { cookie: outsider })).status, 404);
  assert.equal((await call('/workspace', { cookie: outsider })).data.incidents.some((incident) => incident.id === id), false);
  assert.equal((await call(path, { cookie: outsider, body: { action: 'acknowledge' } })).status, 404);
  assert.equal((await call(path, { cookie: engineer, body: assign })).status, 403);
  assert.equal((await call(path, { cookie: lead, body: { ...assign, assigneeId: 'alex' } })).status, 400);
  assert.equal((await call(path, { cookie: lead, body: assign })).status, 200);
  const resolve = { action: 'resolve', text: 'Verified the replacement backup.' };
  assert.equal((await call(path, { cookie: engineer, body: resolve })).status, 409);
  const attempts = await Promise.all([lead, engineer].map((cookie) => call(path, { cookie, body: { action: 'acknowledge' } })));
  assert.deepEqual(attempts.map((result) => result.status).sort(), [200, 409]);
  assert.equal((await call(path, { cookie: engineer, body: { action: 'note', text: 'Backup restarted.' } })).status, 200);
  assert.equal((await call(path, { cookie: engineer, body: resolve })).status, 200);
  const { data } = await call(path, { cookie: lead });
  assert.equal(data.incident.status, 'resolved');
  assert.equal(data.incident.assignee_id, 'daniel');
  assert.equal(data.timeline.length, 5);
  assert.equal((await call(path, { cookie: lead, body: assign })).status, 409);
});

test('a late acknowledgement queues one escalation with a durable retry', async () => {
  const { data: { id } } = await call('/demo/alert', { cookie: lead, body: { eventId: randomUUID() } });
  await db.query("UPDATE incidents SET due_at = now() - interval '1 minute' WHERE id = $1", [id]);
  await call(`/incidents/${id}`, { cookie: engineer, body: { action: 'acknowledge' } });
  await Promise.all([runEscalation(db, { simulateFailure: true }), runEscalation(db, { simulateFailure: true })]);
  const { rows: [job] } = await db.query('SELECT * FROM notifications WHERE incident_id = $1', [id]);
  assert.equal(job.attempts, 1);
  assert.equal(job.delivered_at, null);
  await runEscalation(db, { simulateFailure: true });
  assert.equal((await call('/workspace', { cookie: lead })).data.notifications.some((notice) => notice.id === id), false);
  await db.query("UPDATE notifications SET next_attempt_at = now() WHERE incident_id = $1", [id]);
  await runEscalation(db, { simulateFailure: true });
  await runEscalation(db, { simulateFailure: true });
  const found = (await call('/workspace', { cookie: lead })).data.notifications.filter((notice) => notice.id === id);
  assert.equal(found.length, 1);
  assert.equal(found[0].attempts, 2);
  assert.equal((await call('/workspace', { cookie: outsider })).data.notifications.some((notice) => notice.id === id), false);
  const { data } = await call(`/incidents/${id}`, { cookie: lead });
  assert.deepEqual(data.timeline.slice(-3).map((event) => event.message), [
    'Response SLA breached. Escalation queued.',
    'Simulated notification failure. Retry scheduled.',
    'Escalation delivered to the team inbox.',
  ]);
});

test('an on-time acknowledgement never creates an escalation', async () => {
  const { data: { id } } = await webhook();
  assert.equal((await call(`/incidents/${id}`, { cookie: engineer, body: { action: 'acknowledge' } })).status, 200);
  await db.query("UPDATE incidents SET due_at = now() - interval '1 minute', acknowledged_at = now() - interval '2 minutes' WHERE id = $1", [id]);
  await runEscalation(db);
  const { rows } = await db.query('SELECT * FROM notifications WHERE incident_id = $1', [id]);
  assert.equal(rows.length, 0);
});

test('key-protected mode disables sample alerts and logout revokes the session', async () => {
  const secure = await listen(createApp(db, { demo: false, webhookKey, memberKeys: { maya: memberKey }, secureCookie: true }));
  const post = (path, body, cookie) => call(path, { body, cookie, target: secure.base });
  try {
    assert.equal((await post('/session', { memberId: 'maya' })).status, 401);
    const response = await post('/session', { memberId: 'maya', key: memberKey });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /; Secure/);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('/demo/alert', { eventId: randomUUID() }, cookie)).status, 404);
    assert.equal((await post('/logout', {}, cookie)).status, 200);
    assert.equal((await call('/workspace', { cookie, target: secure.base })).status, 401);
  } finally {
    await new Promise((resolve) => secure.server.close(resolve));
  }
});
