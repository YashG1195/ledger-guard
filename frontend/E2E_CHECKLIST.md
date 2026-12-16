# LedgerGuard browser journey checklist

## Prerequisites

- Install frontend dependencies with `npm install`.
- Set `VITE_API_URL` and `VITE_SOCKET_URL` in the frontend environment for a live backend run.
- Start the backend with its database and signing configuration available, then run `npm run dev` from `frontend`.
- For a simulated charge, use a development build so the ledger form exposes “Simulate backend timeout”.
- Automated Playwright tests mock HTTP API responses and do not require backend credentials or a database. Install browser binaries once with `npx playwright install chromium`.

## Manual end-to-end run

- [ ] Open the frontend and sign in as a tenant user. Confirm the tenant name and user email appear in the top bar.
- [ ] Open Ledger. Confirm the initial transaction list belongs to the signed-in organization and loading/empty/error states render appropriately.
- [ ] Register a browser signing key in Settings if the tenant/user has not registered one. Return to Ledger and confirm the key is registered.
- [ ] Open New charge, enter an amount and description, enable “Simulate backend timeout”, and submit.
- [ ] Confirm the request shows a rollback toast (“No charge was applied.”), and the ledger shows a failed row with “Transaction aborted - no charge was applied” and its failure code.
- [ ] Uncheck the simulated timeout and submit a charge with a description that identifies the retry. Confirm the new charge succeeds and the row appears once.
- [ ] Open Analytics. Confirm charts and usage limits load, then select 7 days, 30 days, and 90 days. Confirm the range updates without stale charts.
- [ ] Log out and confirm the app returns to Login.

## Tenant isolation run

- [ ] Sign in as Company A, open Ledger and Analytics, and note a unique transaction description and analytics total. Trigger a toast (for example, submit a successful charge).
- [ ] Log out, then sign in as Company B in the same browser tab.
- [ ] Open Ledger and confirm Company A’s transaction and charge description are absent.
- [ ] Open Analytics and confirm Company A’s resource labels and totals are absent and Company B’s values are shown.
- [ ] Confirm no Company A toast remains visible after switching tenants.
- [ ] Sign out and confirm navigation returns to Login.

## Automated run

From `frontend`, run `npm run test:e2e`. The suite covers the mocked charge rollback/retry, analytics range selection, logout, and the Company A to Company B store-reset scenario.
