import { z } from 'zod';

export const alertSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(140),
  detail: z.string().trim().min(1).max(1500),
  service: z.string().trim().min(1).max(60),
  severity: z.enum(['P1', 'P2', 'P3', 'P4']),
}).strict();

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('acknowledge') }).strict(),
  z.object({ action: z.literal('assign'), assigneeId: z.string().min(1).max(60) }).strict(),
  z.object({ action: z.literal('note'), text: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ action: z.literal('resolve'), text: z.string().trim().min(1).max(1000) }).strict(),
]);

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function audit(tx, id, actor, message) {
  await tx.query('INSERT INTO audit_events (incident_id, actor, message) VALUES ($1, $2, $3)', [id, actor, message]);
}

export async function intake(db, alert, { teamId, slaSeconds, source = 'backup-monitor' }) {
  return db.transaction(async (tx) => {
    const { rows: [created] } = await tx.query(
      `INSERT INTO incidents (source, event_id, title, detail, service, severity, team_id, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + $8::int * interval '1 second')
       ON CONFLICT (source, event_id) DO NOTHING RETURNING id`,
      [source, alert.eventId, alert.title, alert.detail, alert.service, alert.severity, teamId, slaSeconds],
    );
    if (created) {
      await audit(tx, created.id, source, 'Alert received. Response SLA started.');
      return { id: created.id, duplicate: false };
    }
    const { rows: [existing] } = await tx.query(
      'SELECT id, title, detail, service, severity, team_id FROM incidents WHERE source = $1 AND event_id = $2',
      [source, alert.eventId],
    );
    if (existing.team_id !== teamId || ['title', 'detail', 'service', 'severity'].some((field) => existing[field] !== alert[field])) {
      throw new HttpError(409, 'This event ID already belongs to a different alert.');
    }
    return { id: existing.id, duplicate: true };
  });
}

export async function changeIncident(db, member, id, input) {
  await db.transaction(async (tx) => {
    const { rows: [incident] } = await tx.query(
      'SELECT * FROM incidents WHERE id = $1 AND team_id = $2 FOR UPDATE',
      [id, member.team_id],
    );
    if (!incident) throw new HttpError(404, 'Incident not found.');
    if (input.action === 'assign' && member.role !== 'lead') {
      throw new HttpError(403, 'A team lead must assign the incident.');
    }
    if (incident.status === 'resolved') throw new HttpError(409, 'This incident is resolved.');

    let message;
    switch (input.action) {
      case 'assign': {
        const { rows: [assignee] } = await tx.query(
          'SELECT id, name FROM members WHERE id = $1 AND team_id = $2',
          [input.assigneeId, member.team_id],
        );
        if (!assignee) throw new HttpError(400, 'Select a member of your team.');
        if (incident.assignee_id === assignee.id) return;
        await tx.query('UPDATE incidents SET assignee_id = $2 WHERE id = $1', [id, assignee.id]);
        message = `Assigned to ${assignee.name}.`;
        break;
      }
      case 'acknowledge':
        if (incident.status !== 'open') throw new HttpError(409, 'This incident has already been acknowledged.');
        await tx.query(
          `UPDATE incidents SET status = 'acknowledged', acknowledged_at = clock_timestamp(),
           assignee_id = COALESCE(assignee_id, $2) WHERE id = $1`,
          [id, member.id],
        );
        message = 'Incident acknowledged.';
        break;
      case 'resolve':
        if (incident.status !== 'acknowledged') throw new HttpError(409, 'Acknowledge the incident before resolving it.');
        await tx.query("UPDATE incidents SET status = 'resolved', resolved_at = clock_timestamp() WHERE id = $1", [id]);
        message = `Resolved · ${input.text}`;
        break;
      case 'note':
        message = input.text;
        break;
    }
    await audit(tx, id, member.name, message);
  });
}

export async function runEscalation(db, { simulateFailure = false, retrySeconds = 5 } = {}) {
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `SELECT id FROM incidents WHERE due_at <= now() AND escalated_at IS NULL AND (acknowledged_at IS NULL OR acknowledged_at > due_at)
       ORDER BY due_at LIMIT 50 FOR UPDATE SKIP LOCKED`,
    );
    for (const { id } of rows) {
      await tx.query('UPDATE incidents SET escalated_at = clock_timestamp() WHERE id = $1', [id]);
      await tx.query('INSERT INTO notifications (incident_id) VALUES ($1)', [id]);
      await audit(tx, id, 'SLA worker', 'Response SLA breached. Escalation queued.');
    }
  });
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `SELECT n.incident_id, n.attempts, i.source FROM notifications n
       JOIN incidents i ON i.id = n.incident_id
       WHERE n.delivered_at IS NULL AND n.next_attempt_at <= now()
       ORDER BY n.next_attempt_at LIMIT 50 FOR UPDATE OF n SKIP LOCKED`,
    );
    for (const job of rows) {
      if (simulateFailure && job.source === 'demo-monitor' && job.attempts === 0) {
        await tx.query(
          `UPDATE notifications SET attempts = attempts + 1,
           next_attempt_at = now() + $2::int * interval '1 second' WHERE incident_id = $1`,
          [job.incident_id, retrySeconds],
        );
        await audit(tx, job.incident_id, 'SLA worker', 'Simulated notification failure. Retry scheduled.');
      } else {
        await tx.query(
          'UPDATE notifications SET attempts = attempts + 1, delivered_at = now() WHERE incident_id = $1',
          [job.incident_id],
        );
        await audit(tx, job.incident_id, 'SLA worker', 'Escalation delivered to the team inbox.');
      }
    }
  });
}
