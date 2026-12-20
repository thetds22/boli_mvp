# Working on Boli

Boli is an India-first seller automation and shipping SaaS. Read [product requirements](docs/PRODUCT_REQUIREMENTS.md) for scope and [architecture](docs/ARCHITECTURE_CONTEXT.md) for current behaviour. Planned capabilities are not permission to implement them.

## Before editing

1. Inspect Git status, the relevant existing code, callers, shared contracts, migrations and tests. Preserve unrelated work, including untracked dependencies. Inspect the working tree even when two branches point to the same commit.
2. Read [coding rules](docs/CODING_RULES.md), [known issues](docs/KNOWN_ISSUES.md) and recent [progress](docs/PROGRESS_LOG.md). Check the relevant domain document before changing a contract. Flag conflicts between requirements and behaviour.
3. Define an observable acceptance condition. Keep each implementation small and independently testable. Preserve the TypeScript monorepo, pnpm, Turbo and existing stack. Avoid unrelated refactors and dependency churn.

## Required safeguards

- Enforce strict seller isolation on reads, writes, exports, cache lookups and background jobs. Resolve the seller from authenticated identity or verified provider mapping. Check resource ownership through the full relationship chain. Never trust a client-supplied seller ID. Test another seller's identifiers.
- Use strict TypeScript, shared Zod validation and Drizzle transactions. Calculate, store and exchange monetary amounts in integer paise. Define rounding and test boundaries. Format rupees only for display.
- Make payment and shipping operations idempotent across retries, timeouts and crashes. Verify signatures or provider tokens before processing. Bind durable operation keys to the correct seller and business action. Reconcile uncertain provider results before repeating a charge, transfer or shipment.
- Make reservations recoverable. Persist ownership and deadlines, schedule delayed expiry, release only matching locks and provide recovery for lost jobs. Preserve waitlist order. Test concurrent payment and expiry. See [order lifecycle](docs/ORDER_LIFECYCLE.md).
- Plan database migrations and rollback before schema changes. Review generated SQL, compatibility with old workers, backfill, verification and recovery. Never rewrite an applied migration. See [schema](docs/DATABASE_SCHEMA.md).
- Never put production credentials in source, fixtures, docs or logs. Keep private keys server-side. Redact buyer data and provider payloads. Never deploy to production without explicit instructions. Local development does not authorise production migrations or provider calls.

## Before finishing every task

- Add or update automated tests for every material change. Run relevant checks from [testing](docs/TESTING.md). Separate mocked tests from real infrastructure and provider integration tests. For documentation-only changes, automate link and scope checks. Report failures and skipped checks accurately.
- Update relevant documentation and append a dated [progress entry](docs/PROGRESS_LOG.md) after each task. Record scope, verification and remaining work. Update [roadmap](docs/ROADMAP.md) and known issues when status changes.
- Review the final diff and untracked files. Summarise changes, risks and verification. Do not claim an integration works solely because a mock passed.
