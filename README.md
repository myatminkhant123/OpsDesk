# OpsDesk

OpsDesk is an incident and response SLA tracker for IT support teams. It turns monitoring alerts into assignable incidents, records an audit trail, and routes missed response targets to a team inbox.

**Stack:** React, TypeScript, Node.js, Express, PostgreSQL (PGlite for the local demo).

## Run locally

Requirements: Node.js 24 and npm.

```sh
git clone https://github.com/myatminkhant123/OpsDesk.git
cd OpsDesk
npm ci
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). The demo starts with fictional accounts and uses embedded PostgreSQL. It stores its data in `.opsdesk-data/`, which is ignored by Git. Delete that folder to reset the local demo.

The demo is intentionally open: anyone who can reach it can use the sample accounts. Keep it on your own machine or a trusted network. Do not put real incident or company data in the demo.

## Try the incident workflow

1. Choose **Run demo**, **Send sample alert**, then **Replay same event**. Both requests point to one incident.
2. Leave the incident unacknowledged. After 20 seconds, the demo records an SLA breach, simulates a failed delivery, retries after five seconds, and delivers the escalation to the inbox.
3. Assign the incident to **Daniel Lee**. Close it, switch to Daniel from the account menu, then search for the incident by ID to acknowledge and resolve it.
4. Switch to **Alex Wong** to see Identity Ops' separate queue and inbox.

The incident queue supports text search across titles, descriptions, services, assignees, and incident IDs, plus filters for status, priority, assignee, and SLA outcome.

See [the interview guide](INTERVIEW.md) for a timed walkthrough and architecture discussion.

## Run with Docker Compose

Docker Compose starts the app with a standalone PostgreSQL database. The published app port is bound to loopback at [http://localhost:3000](http://localhost:3000), and database files are kept in a named volume.

```sh
docker compose up --build
```

Stop with `Ctrl+C`. Use `docker compose down` to stop and remove the containers. The database volume remains; `docker compose down -v` removes it and its data.

## Send a webhook

The demo buttons use the same intake transaction with a synthetic source. To test the authenticated webhook, use a new event ID:

```sh
curl http://localhost:3000/api/webhooks/backup-monitor \
  -H 'Authorization: Bearer local-demo-webhook' \
  -H 'Content-Type: application/json' \
  -d '{"eventId":"snapshot-nightly-001","title":"Nightly backup failed","detail":"Snapshot upload timed out","service":"Database","severity":"P1"}'
```

The first request returns HTTP 201 with an incident ID. Replaying the same payload returns HTTP 200 with the same ID. Reusing an event ID with a changed payload returns HTTP 409. Webhook response targets are 15, 30, 90, and 240 minutes for P1–P4. The demo lab's sample alert uses a shortened timer.

## Architecture

```mermaid
flowchart TD
  Monitor["Backup monitor"] -->|Authenticated webhook| API["Express API"]
  Browser["React dashboard"] -->|Session cookie| API
  API --> Data[("PostgreSQL")]
  Worker["SLA worker"] --> Data
```

- **Intake:** a unique constraint on source and event ID handles concurrent webhook retries. The incident and first audit event are written together.
- **Access:** sessions are stored as token hashes. Incident data is scoped to the member's team. Only team leads can assign incidents.
- **Lifecycle:** row locks serialize incident changes. Acknowledgements and resolutions are recorded in the audit timeline.
- **Escalation:** the worker claims overdue incidents using `FOR UPDATE SKIP LOCKED`, then records the breach and notification job in one transaction.
- **Delivery:** the demo simulates a failed attempt before delivering to the database-backed inbox. Email, chat, and paging integrations are not included.

## Tests

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

API tests use embedded PostgreSQL by default. To run them against a PostgreSQL server, set `TEST_DATABASE_URL` to a dedicated, empty test database. The tests write data. The browser suite launches a separate app with an in-memory database. GitHub Actions runs the build, API tests, and browser tests on pushes and pull requests.

## Private deployment notes

The Docker image serves the compiled UI and API from one origin. A private deployment needs PostgreSQL, HTTPS, and these environment variables configured through the host's secret manager:

| Variable | Purpose |
| --- | --- |
| `DEMO_MODE` | Set to `false` to disable sample accounts and demo endpoints. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `WEBHOOK_KEY` | Random secret with at least 24 characters. |
| `MEMBER_KEYS` | JSON object mapping provisioned account IDs to separate keys of at least 24 characters. |
| `HOST` | Set to `0.0.0.0` in a container. |
| `PORT` | Port expected by the host; defaults to `3000`. |

Private mode requires HTTPS for its secure session cookie. Account IDs are listed in `server/seed.mjs`. The current deployment setup is for a portfolio demonstration. A workplace rollout would also need company identity integration, versioned migrations and recovery procedures, rate limits, service monitoring, and any external notification providers the team needs.

## License

No license has been selected yet. Until one is added, normal copyright applies; public visibility alone does not grant permission to reuse or redistribute the code.
