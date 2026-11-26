export async function seed(db, { demo = true } = {}) {
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO teams VALUES ('platform', 'Platform Ops'), ('identity', 'Identity Ops') ON CONFLICT DO NOTHING");
    await tx.query(`INSERT INTO members VALUES
      ('maya', 'platform', 'Maya Chen', 'lead'),
      ('daniel', 'platform', 'Daniel Lee', 'engineer'),
      ('sofia', 'platform', 'Sofia Tan', 'engineer'),
      ('alex', 'identity', 'Alex Wong', 'lead')
      ON CONFLICT DO NOTHING`);
    if (!demo) return;
    await tx.query(`WITH seeded AS (
      INSERT INTO incidents (source, event_id, title, detail, service, severity, team_id,
        assignee_id, status, created_at, due_at, acknowledged_at, resolved_at, escalated_at)
      SELECT 'sample-monitor', sample.event, sample.title, sample.detail, sample.service, sample.severity,
        sample.team, sample.assignee, sample.status, now() - sample.age * interval '1 minute',
        now() + sample.due * interval '1 minute',
        now() - sample.ack * interval '1 minute',
        now() - sample.resolved * interval '1 minute',
        now() - sample.escalated * interval '1 minute'
      FROM (VALUES
        ('s1', 'Scheduled database backup failed', 'The 02:00 UTC PostgreSQL backup stopped before writing the snapshot to storage. The previous successful snapshot is still available.', 'Database', 'P1', 'platform', 'daniel', 'open', 18, -3, NULL::int, NULL::int, 3),
        ('s2', 'Elevated latency on payment API', 'The payment API is returning above its normal p95 latency threshold.', 'Payments API', 'P2', 'platform', 'maya', 'acknowledged', 34, -4, 24, NULL, NULL),
        ('s3', 'Disk usage above 85% on worker-03', 'The worker is approaching capacity. Review rotated logs to reclaim space.', 'Compute', 'P3', 'platform', 'sofia', 'open', 52, 38, NULL, NULL, NULL),
        ('s4', 'Nightly report job timed out', 'The analytics job exceeded its expected runtime during export.', 'Analytics', 'P3', 'platform', NULL, 'open', 77, 13, NULL, NULL, NULL),
        ('s5', 'Cache miss rate increased', 'The cache warmed successfully after a rolling restart.', 'Redis', 'P2', 'platform', 'daniel', 'resolved', 120, -90, 110, 86, NULL),
        ('s6', 'TLS certificate rotation reminder', 'The internal service certificate was rotated and verified.', 'Gateway', 'P4', 'platform', 'sofia', 'resolved', 155, -95, 125, 104, NULL),
        ('s7', 'Sign-in service alert', 'Synthetic alert for the separate Identity Ops team.', 'Identity', 'P2', 'identity', 'alex', 'open', 3, 120, NULL, NULL, NULL)
      ) AS sample(event,title,detail,service,severity,team,assignee,status,age,due,ack,resolved,escalated)
      ON CONFLICT (source, event_id) DO NOTHING RETURNING *
    ), deliveries AS (
      INSERT INTO notifications (incident_id, attempts, delivered_at)
      SELECT id, 1, escalated_at FROM seeded WHERE escalated_at IS NOT NULL
    )
    INSERT INTO audit_events (incident_id, actor, message, created_at)
    SELECT i.id, event.actor, event.message, event.event_time FROM seeded i
    CROSS JOIN LATERAL (VALUES
      ('sample-monitor', 'Alert received. Response SLA started.', i.created_at),
      (COALESCE((SELECT name FROM members WHERE id = i.assignee_id), 'Sample engineer'), 'Incident acknowledged.', i.acknowledged_at),
      ('SLA worker', 'Escalation delivered to the team inbox.', i.escalated_at),
      (COALESCE((SELECT name FROM members WHERE id = i.assignee_id), 'Sample engineer'), 'Incident resolved.', i.resolved_at)
    ) AS event(actor, message, event_time)
    WHERE event.event_time IS NOT NULL ORDER BY i.id, event.event_time`);
  });
}
