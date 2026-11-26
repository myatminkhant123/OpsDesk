# OpsDesk

OpsDesk is a full-stack incident and response SLA tracker for IT support teams. It turns monitoring alerts into assignable incidents, keeps an audit trail, and delivers missed response targets to a team inbox.

**Stack** · React, TypeScript, Node.js, Express, and PostgreSQL

## Run the interview demo

Install Node.js 24, extract the archive, and open a terminal in the `opsdesk` folder.

```sh
npm ci
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). The first visit signs in as Maya Chen, the Platform Ops team lead. The local app uses embedded PostgreSQL via PGlite and persists data in `.opsdesk-data`. Restarting the app keeps previous incidents. Formatted dates use the browser’s local time.

1. Choose **Run demo**, **Send sample alert**, and **Replay same event**. Both requests point to the same incident.
2. Open the incident and keep it unacknowledged. At 20 seconds the response SLA expires. The worker records a simulated delivery failure, schedules a retry for five seconds later, and delivers the escalation to the inbox.
3. Assign the incident to **Daniel Lee**. Close the incident and switch to Daniel from the account menu. Search for the incident by ID to acknowledge and resolve it.
4. Switch to **Alex Wong** to demonstrate that Identity Ops has its own queue and inbox.

See [the interview guide](INTERVIEW.md) for the timed walkthrough, trade-offs, and CV wording.

## Use a standalone PostgreSQL server

Set `DATABASE_URL` before starting the app or run the local Docker Compose setup:

```sh
docker compose up --build
```

The Compose setup provides a local demo at [http://localhost:3000](http://localhost:3000). It binds the published app port to loopback and keeps database data in a named volume. The app initializes the schema and example accounts at startup.

## Send a webhook directly

The demo buttons exercise the same intake transaction using a synthetic source. To exercise the authenticated webhook itself against the local demo, use a separate event ID:

```sh
curl http://localhost:3000/api/webhooks/backup-monitor \
  -H 'Authorization: Bearer local-demo-webhook' \
  -H 'Content-Type: application/json' \
  -d '{"eventId":"snapshot-nightly-001","title":"Nightly backup failed","detail":"Snapshot upload timed out","service":"Database","severity":"P1"}'
```

The first request returns HTTP 201 with an incident ID. A replay of the same payload returns HTTP 200 and the same ID. Reusing an ID for a changed payload returns HTTP 409. Webhook response targets are 15, 30, 90, and 240 minutes for P1–P4. The shortened timer applies to sample alerts from the demo lab.

## Architecture

```mermaid
flowchart TD
  Monitor["Backup monitor"] -->|Authenticated webhook| API["Express API"]
  Browser["React dashboard"] -->|Session cookie| API
  API --> Data[("PostgreSQL")]
  Worker["SLA worker"] --> Data
```

- **Intake.** A unique database constraint on source and event ID arbitrates concurrent deliveries. The incident and its initial audit event commit together.
- **Authorization.** The server resolves an opaque session token to a team and role. Incident reads and writes are team-scoped. Only leads can assign incidents, and a database foreign key constrains assignees to the same team.
- **Transitions.** An incident row lock serializes state changes. Open incidents can be acknowledged, and acknowledged incidents can be resolved with a note. Every transition records its actor.
- **Escalation.** The worker claims overdue incidents with `FOR UPDATE SKIP LOCKED`. It records the breach and inserts the notification job in a single transaction. A late acknowledgement still counts as a breach. The notification row persists attempt count, next attempt time, and delivery time. The destination is the app’s database-backed team inbox.
- **Delivery.** The demo simulates a single failed attempt for lab alerts. Inbox delivery and its audit event commit together. Email, chat, and paging providers are outside this implementation.

## Test

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

`npm test` runs the HTTP integration tests using in-memory PostgreSQL. Set `TEST_DATABASE_URL` to a dedicated, empty test database to run the same tests against a PostgreSQL server. The tests insert data and expect a fresh database. The browser suite launches a separate local app with an in-memory database. A GitHub Actions workflow runs these checks on push and pull request.

## Hosting configuration

The Docker image serves the compiled UI and API from the same origin. A private deployment needs a PostgreSQL database, an HTTPS endpoint, and the following environment variables. Set these through your host’s secret configuration.

| Variable | Value |
| --- | --- |
| `DEMO_MODE` | `false` |
| `DATABASE_URL` | PostgreSQL connection string |
| `WEBHOOK_KEY` | Random secret of at least 24 characters |
| `MEMBER_KEYS` | JSON object mapping a provisioned account ID to a separate randomly generated key of at least 24 characters |
| `HOST` | `0.0.0.0` in a container |
| `PORT` | HTTP port expected by the host, default `3000` |

Private mode requires HTTPS for its secure session cookie. The provisioned account IDs are listed in `server/seed.mjs`. The demo uses fictional teams and a separate database should be used for any shared showcase. Every visitor to a shared demo can act as a demo account.

The deployment files support a portfolio demonstration. A workplace rollout would require company identity integration, versioned migrations and recovery procedures, rate limits, service monitoring, and any external notification providers required by the team.
