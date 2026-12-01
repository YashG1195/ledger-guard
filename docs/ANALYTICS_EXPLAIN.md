# Analytics Aggregation Explain Proof

This report verifies that all MongoDB aggregation pipelines used by the LedgerGuard `/analytics` endpoints execute index scans (`IXSCAN`) rather than collection scans (`COLLSCAN`).

## Indexes Utilized

- **`usage_events`**:
  - `{ orgId: 1, timestamp: -1 }` (`orgId_1_timestamp_-1`)
  - `{ orgId: 1, resource: 1, timestamp: -1 }` (`orgId_1_resource_1_timestamp_-1`)
- **`transactions`**:
  - `{ orgId: 1, status: 1, createdAt: -1 }` (`orgId_1_status_1_createdAt_-1`)

Each pipeline places `$match` on `orgId` and the time/status predicate as the first stage so the MongoDB query planner selects the compound index immediately.

## How to Reproduce

Run from either the repository root or the `backend` directory:

```bash
node scripts/explainProof.js
```

## Sample `.explain('executionStats')` Output

```text
Analytics Aggregation Explain Proof
====================================
Seeded 600 UsageEvent docs and 100 Transaction docs

Pipeline: GET /analytics/usage (30d, day)
  Scan Type:       IXSCAN (COLLSCAN: false)
  Planner Stages:  GROUP -> FETCH -> IXSCAN
  Index Used:      orgId_1_timestamp_-1
  Docs Examined:   240
  Keys Examined:   240
  Docs Returned:   24
  Exec Time (ms):  9

Pipeline: GET /analytics/by-resource (30d)
  Scan Type:       IXSCAN (COLLSCAN: false)
  Planner Stages:  GROUP -> FETCH -> IXSCAN
  Index Used:      orgId_1_timestamp_-1
  Docs Examined:   240
  Keys Examined:   240
  Docs Returned:   4
  Exec Time (ms):  9

Pipeline: GET /analytics/limits (current month)
  Scan Type:       IXSCAN (COLLSCAN: false)
  Planner Stages:  GROUP -> FETCH -> IXSCAN
  Index Used:      orgId_1_timestamp_-1
  Docs Examined:   240
  Keys Examined:   240
  Docs Returned:   1
  Exec Time (ms):  6

Pipeline: GET /analytics/summary
  Scan Type:       IXSCAN (COLLSCAN: false)
  Planner Stages:  GROUP -> FETCH -> IXSCAN
  Index Used:      orgId_1_status_1_createdAt_-1
  Docs Examined:   60
  Keys Examined:   60
  Docs Returned:   1
  Exec Time (ms):  3

Pipeline: GET /analytics/trends
  Scan Type:       IXSCAN (COLLSCAN: false)
  Planner Stages:  GROUP -> FETCH -> IXSCAN
  Index Used:      orgId_1_status_1_createdAt_-1
  Docs Examined:   60
  Keys Examined:   60
  Docs Returned:   5
  Exec Time (ms):  5

Result: All analytics pipelines verified to use IXSCAN (zero COLLSCAN).
```
