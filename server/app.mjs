import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import { alertSchema, actionSchema, changeIncident, HttpError, intake } from './incidents.mjs';

const sessionCookie = 'opsdesk_session';
const digest = (value) => createHash('sha256').update(value).digest();
const matches = (supplied, expected) => typeof supplied === 'string' && Boolean(expected)
  && timingSafeEqual(digest(supplied), digest(expected));
const sessionSchema = z.object({ memberId: z.string().min(1).max(60), key: z.string().max(256).optional() }).strict();

const slaTargets = { P1: 900, P2: 1800, P3: 5400, P4: 14400 };

export function createApp(db, { demo = true, webhookKey, memberKeys = {}, secureCookie = false, staticDirectory } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
    next();
  });
  app.use('/api', express.json({ limit: '16kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && !req.is('application/json')) return next(new HttpError(415, 'Send JSON.'));
    next();
  });

  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookie, path: '/' };
  const tokenHash = (req) => {
    const cookie = req.headers.cookie?.split(/;\s*/).find((value) => value.startsWith(sessionCookie + '='));
    const token = cookie?.slice(sessionCookie.length + 1);
    return /^[0-9a-f]{64}$/.test(token ?? '') ? digest(token).toString('hex') : null;
  };

  async function authenticate(req, _res, next) {
    const { rows: [member] } = await db.query(
      `SELECT m.id, m.name, m.team_id, m.role, t.name AS team_name
       FROM sessions s JOIN members m ON m.id = s.member_id JOIN teams t ON t.id = m.team_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [tokenHash(req)],
    );
    if (!member) throw new HttpError(401, 'Choose an account to continue.');
    req.member = member;
    next();
  }

  app.get('/api/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.get('/api/config', (_req, res) => res.json({ demo }));
  app.post('/api/webhooks/backup-monitor', async (req, res) => {
    if (!matches(req.get('Authorization'), webhookKey && `Bearer ${webhookKey}`)) {
      throw new HttpError(401, 'Invalid webhook credentials.');
    }
    const alert = alertSchema.parse(req.body);
    const result = await intake(db, alert, { teamId: 'platform', slaSeconds: slaTargets[alert.severity] });
    res.status(result.duplicate ? 200 : 201).json(result);
  });
  app.post('/api/session', async (req, res) => {
    const { memberId, key } = sessionSchema.parse(req.body);
    if (!demo && !(Object.hasOwn(memberKeys, memberId) && matches(key, memberKeys[memberId]))) {
      throw new HttpError(401, 'Invalid account credentials.');
    }
    const token = randomBytes(32).toString('hex');
    await db.transaction(async (tx) => {
      const result = await tx.query(
        `INSERT INTO sessions (token_hash, member_id, expires_at)
         SELECT $1, id, now() + interval '8 hours' FROM members WHERE id = $2 RETURNING member_id`,
        [digest(token).toString('hex'), memberId],
      );
      if (!result.rows.length) throw new HttpError(401, 'Invalid account credentials.');
      await tx.query('DELETE FROM sessions WHERE token_hash = $1 OR expires_at <= now()', [tokenHash(req)]);
    });
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 }).json({ ok: true });
  });
  app.post('/api/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(req)]);
    res.clearCookie(sessionCookie, cookieOptions).json({ ok: true });
  });

  app.get('/api/workspace', authenticate, async (req, res) => {
    const member = req.member;
    const { rows: members } = await db.query('SELECT id, name, role FROM members WHERE team_id = $1 ORDER BY name', [member.team_id]);
    const { rows: incidents } = await db.query(
      `SELECT i.*, m.name AS assignee FROM incidents i LEFT JOIN members m ON m.id = i.assignee_id
       WHERE i.team_id = $1 ORDER BY i.created_at DESC, i.id DESC LIMIT 100`, [member.team_id],
    );
    const { rows: notifications } = await db.query(
      `SELECT n.incident_id AS id, n.attempts, n.delivered_at, i.title FROM notifications n
       JOIN incidents i ON i.id = n.incident_id WHERE i.team_id = $1 AND n.delivered_at IS NOT NULL
       ORDER BY n.delivered_at DESC LIMIT 50`, [member.team_id],
    );
    const { rows: [counts] } = await db.query(
      `SELECT count(*) FILTER (WHERE status <> 'resolved')::int AS active,
       count(*) FILTER (WHERE status <> 'resolved' AND severity = 'P1')::int AS critical,
       count(*) FILTER (WHERE (acknowledged_at > due_at) OR (acknowledged_at IS NULL AND due_at <= now()))::int AS breached,
       count(*) FILTER (WHERE status = 'resolved')::int AS resolved
       FROM incidents WHERE team_id = $1`, [member.team_id],
    );
    res.json({ member, members, incidents, notifications, counts, serverTime: new Date().toISOString() });
  });
  app.param('id', (req, _res, next, value) => {
    const id = Number(value);
    if (!/^\d+$/.test(value) || id < 1 || id > 2147483647) return next(new HttpError(404, 'Incident not found.'));
    req.incidentId = id;
    next();
  });
  app.get('/api/incidents/:id', authenticate, async (req, res) => {
    const { rows: [incident] } = await db.query(
      `SELECT i.*, m.name AS assignee FROM incidents i LEFT JOIN members m ON m.id = i.assignee_id
       WHERE i.id = $1 AND i.team_id = $2`, [req.incidentId, req.member.team_id],
    );
    if (!incident) throw new HttpError(404, 'Incident not found.');
    const { rows: timeline } = await db.query('SELECT * FROM audit_events WHERE incident_id = $1 ORDER BY id', [incident.id]);
    res.json({ incident, timeline });
  });
  app.post('/api/incidents/:id', authenticate, async (req, res) => {
    await changeIncident(db, req.member, req.incidentId, actionSchema.parse(req.body));
    res.json({ ok: true });
  });
  app.post('/api/demo/alert', authenticate, async (req, res) => {
    if (!demo || req.member.team_id !== 'platform') throw new HttpError(404, 'Demo is unavailable.');
    const { eventId } = z.object({ eventId: z.uuid() }).strict().parse(req.body);
    const alert = {
      eventId,
      title: 'Demo · PostgreSQL backup failed',
      detail: 'A synthetic PostgreSQL backup failed during snapshot upload. The previous restore point is still available.',
      service: 'Database',
      severity: 'P1',
    };
    const result = await intake(db, alert, { teamId: 'platform', slaSeconds: 20, source: 'demo-monitor' });
    res.status(result.duplicate ? 200 : 201).json(result);
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')));
  if (staticDirectory) app.use(express.static(resolve(staticDirectory)));

  app.use((error, _req, res, _next) => {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0]?.message ?? 'Invalid input.' });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request exceeds the size limit.' });
    console.error(error);
    res.status(500).json({ error: 'An unexpected error occurred.' });
  });
  return app;
}
