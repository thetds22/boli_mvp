# Working on Boli

Boli is an India-first seller automation and shipping SaaS. Read [product requirements](docs/PRODUCT_REQUIREMENTS.md) for scope and [architecture](docs/ARCHITECTURE_CONTEXT.md) for current behaviour. Planned capabilities are not permission to implement them.

## Session start

Read this file and [project status](docs/PROJECT_STATUS.md). Check `git status --short --branch -uall` and confirm the approved sprint task. Read only relevant task context. Avoid repeating repository audits.

1. Inspect Git status, the relevant existing code, callers, shared contracts, migrations and tests. Preserve unrelated work, including untracked dependencies. Inspect the working tree even when two branches point to the same commit.
2. Consult applicable [coding rules](docs/CODING_RULES.md), [issues](docs/KNOWN_ISSUES.md) and [progress](docs/PROGRESS_LOG.md). Check the relevant domain document before changing a contract. Flag conflicts between requirements and behaviour.
3. Define an observable acceptance condition. Keep each implementation small and independently testable. Preserve the TypeScript monorepo, pnpm, Turbo and existing stack. Avoid unrelated refactors and dependency churn.

Resolve routine implementation and test failures independently within scope. Reuse existing dependencies and patterns. Avoid speculative abstractions. Use `pnpm.cmd` on Windows if PowerShell blocks `pnpm.ps1`.

## Required safeguards

- Never expose credentials or commit environment files. Require explicit authorisation before discarding work, force-pushing, pushing, deploying, accessing production, running destructive database operations or making material architecture changes. Never weaken authentication or transaction safeguards to pass tests.

- Enforce strict seller isolation on reads, writes, exports, cache lookups and background jobs. Resolve the seller from authenticated identity or verified provider mapping. Check resource ownership through the full relationship chain. Never trust a client-supplied seller ID. Test another seller's identifiers.
- Use strict TypeScript, shared Zod validation and Drizzle transactions. Calculate, store and exchange monetary amounts in integer paise. Define rounding and test boundaries. Format rupees only for display.
- Make payment and shipping operations idempotent across retries, timeouts and crashes. Verify signatures or provider tokens before processing. Bind durable operation keys to the correct seller and business action. Reconcile uncertain provider results before repeating a charge, transfer or shipment.
- Make reservations recoverable. Persist ownership and deadlines, schedule delayed expiry, release only matching locks and provide recovery for lost jobs. Preserve waitlist order. Test concurrent payment and expiry. See [order lifecycle](docs/ORDER_LIFECYCLE.md).
- Plan database migrations and rollback before schema changes. Review generated SQL, compatibility with old workers, backfill, verification and recovery. Never rewrite an applied migration. See [schema](docs/DATABASE_SCHEMA.md).
- Never put production credentials in source, fixtures, docs or logs. Keep private keys server-side. Redact buyer data and provider payloads. Never deploy to production without explicit instructions. Local development does not authorise production migrations or provider calls.

## Close substantive sessions

- Add or update automated tests for every material change. Run relevant checks from [testing](docs/TESTING.md). Separate mocked tests from real infrastructure and provider integration tests. For documentation-only changes, automate link and scope checks. Report failures and skipped checks accurately.
- Run targeted checks during development and broader verification at sprint completion. Update [project status](docs/PROJECT_STATUS.md) with a short handover. Keep its four bold fields on single lines without sensitive data. Record unresolved risks by stable issue ID. Update technical docs only when their subject changes. Track milestones in the [roadmap](docs/ROADMAP.md) and append a dated progress entry for each sprint.
- Run `node scripts/handover.mjs` at session end after any authorised commit. Review the output before sharing it in the next ChatGPT Project or Codex session. Skip documentation and handover for trivial read-only queries.
- Review the final diff and untracked files. Summarise changes, risks and verification. Do not claim an integration works solely because a mock passed.

Keep routine replies near 100 words, implementation reports within 200 and sprint summaries within 400. Expand for requested detail or material blockers. Avoid repetitive compliance reports.
