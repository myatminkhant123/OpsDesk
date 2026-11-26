# Presenting OpsDesk

## 90-second walkthrough

| Time | Show | Say |
| --- | --- | --- |
| 0–12 sec | Incident dashboard | “OpsDesk turns operational alerts into incidents so a support team can see who owns each issue and whether it met its response target.” |
| 12–27 sec | Send the sample P1 alert and replay it | “The monitor can retry a webhook. This replay returns the same incident ID because PostgreSQL enforces one incident per source and event ID.” |
| 27–55 sec | Open the incident and watch the timer expire | “The response SLA measures time to first acknowledgement. When it expires, the worker saves an escalation job in the same transaction as the breach. The demo forces one delivery failure so you can see the retry and delivery in the timeline.” |
| 55–77 sec | Assign to Daniel and switch accounts | “A lead can assign work to a teammate. An engineer can acknowledge and resolve it. The API enforces these permissions even if a caller bypasses the UI.” |
| 77–90 sec | Resolve with a note and show the timeline | “The timeline records the alert, SLA outcome, notification attempts, and who resolved it. I can also show the tests for replay, permissions, and retries.” |

For the resolution note, use “Retried the backup and verified the replacement snapshot.”

## Technical questions to prepare for

**What if the same alert reaches two instances at once?**  
The unique constraint arbitrates the insert. The request that loses the insert race loads the existing record and compares the payload before returning the existing ID. Try the concurrent webhook test and inspect the response codes.

**What if the worker is down when the deadline passes?**  
The deadline and acknowledgement times live in PostgreSQL. On a later run, the worker finds incidents whose acknowledgement was missing or late. The job row preserves its next attempt time across restarts.

**What if the team switches to Slack or email?**  
An external request cannot commit atomically with a local database write. I would use provider idempotency if available, lease jobs before delivery, and track terminal failures. The current inbox can commit its delivery state and audit event in one database transaction.

**Why does a different team get a 404?**  
The query searches for the incident inside the signed-in member’s team. A cross-team request gets the same response as a missing record. The integration tests exercise both the list and direct incident endpoint.

**How do you know the workflow works?**  
The API tests cover simultaneous webhook delivery, state transitions, team access, and retry scheduling. The browser test goes through replay, escalation, reassignment, and resolution with the running app.

## Portfolio description

OpsDesk is a full-stack incident and SLA tracker for IT support teams. It turns retryable alerts into incidents, enforces team roles, and routes missed response targets to an escalation inbox with an audit history.

## CV wording

**OpsDesk · Incident and SLA Tracker** | React, TypeScript, Node.js, PostgreSQL

- Implemented webhook intake with duplicate-event handling, team-scoped permissions, and an auditable incident lifecycle.
- Implemented a PostgreSQL-backed SLA worker with persisted notification retries. Verified cross-team access, concurrent webhook delivery, and escalation with automated tests.

Adapt the CV wording to reflect what you personally reviewed, implemented, or extended. If asked about AI assistance, describe how you used it and which decisions and tests you can explain. Before presenting, trace one alert through the webhook handler, SQL insert, worker, and inbox yourself.
