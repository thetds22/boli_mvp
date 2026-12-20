# Testing Boli

Run from the repository root with Node 26 and the pinned pnpm version. Use isolated test configuration. Check the target before loading any local environment file. Never use production credentials or real buyer data in tests.

## Verified local baseline

On 2026-12-20 at c258edc with Node 26.14.0 and pnpm 10.0.0, existing dependencies passed `pnpm typecheck` (4 packages), `pnpm --filter @boli/api test` (74 tests across 9 suites), `pnpm load:test` and `pnpm build` (Next.js only). Use `pnpm.cmd` if PowerShell blocks the script shim. Duplicate lint was skipped.

Simulation returned 60/60 HTTP 200, one reservation, 59 waitlisted, zero overselling and p95 36.47 ms. Clean installation, real PostgreSQL, Redis, BullMQ workers and provider integration remain unverified.

## Existing commands

| Command | Evidence |
|---|---|
| `pnpm --filter @boli/api test` | Vitest API suites. Use `pnpm --filter @boli/api test:watch` during development. |
| `pnpm load:test` | Simulated concurrent comment handling and a single-unit booking assertion. |
| `pnpm typecheck` | Workspace TypeScript checks. |
| `pnpm lint` | Currently also TypeScript checks. No independent lint coverage implied. |
| `pnpm --filter @boli/web build` | Next.js production build. |
| `pnpm build` | Configured Turbo builds. API runs through tsx and has no build script. |

There is no root test script or dedicated web test script. The nine [API suites](../apps/api/src/__tests__) cover parser, private replies, inventory, Meta, order coordination, Razorpay, sessions, Shiprocket and WhatsApp. Review fixtures before interpreting results.

## Separate evidence levels

1. **Local and mocked.** Run deterministic tests with fake providers and clocks. The [load script](../scripts/load-test-comments.ts) uses an in-memory repository and lock client, simulated queue processing and a no-op expiry scheduler. For 60 competing buyers expect one order and 59 waitlisted. Historical p95 and pass counts are in [progress](PROGRESS_LOG.md).
2. **Real infrastructure, proposed suite.** Use disposable PostgreSQL and Redis with BullMQ workers, unique test identifiers and stubbed external providers. Apply migrations to the test database, run concurrent requests, restart workers and verify persisted rows and queues. Clean up only test-owned resources.
3. **Provider integration, separate opt-in suite.** Use approved sandbox accounts or isolated test assets. Verify signed callbacks and provider-side records for Meta, WhatsApp, Razorpay and Shiprocket. Disable real charges and pickups. If a provider lacks a safe test path, record the gap.

Keep real integrations outside default mock runs. No dedicated infrastructure or provider runner is currently defined.

## Minimum regression scenarios

- Seller A cannot read or mutate seller B's sessions, items, buyer details or shipments, even with valid foreign IDs.
- Race capture against expiry at 299, 300 and 330 seconds. Verify stock, lock ownership, FIFO promotion and late-payment exceptions. Repeat with a worker restart and more than one unit.
- Replay a webhook before and after a failed enqueue. Retry a paid order after a notification failure and a shipment after an ambiguous provider response. Assert one durable effect per action.
- Verify invalid signatures, wrong payment amounts and duplicate references. Measure webhook acknowledgement separately from worker completion.
- For planned shipping pricing, test zero savings, negative savings, rounding, invoice corrections and repeated external references across sellers. For subscriptions, replay renewals and test lapse during fulfilment.
- For web changes, exercise sign-in, session start, item selection, polling, expired auth and failure recovery. Add browser automation with the change.

Record command, environment type, revision and local changes, result and skipped coverage. For docs-only tasks check local links, changed paths and whitespace. Never report unrun checks as passing.
