# Boli — Non-Negotiable Coding Rules

1. **Money & Currency:** Always store, calculate, and pass currency as integer **paise** (`₹999` = `99900`). Never use floating-point rupees in backend logic or DB columns.
2. **TypeScript Strictness:** `strict: true` everywhere. Never use `any`—use `unknown` and narrow with Zod schemas.
3. **Validation:** Validate all incoming HTTP bodies, query params, webhook payloads, and environment variables using Zod schemas defined in `packages/shared`.
4. **Database Access:** Use Drizzle ORM exclusively. Never write raw interpolated SQL strings. Wrap multi-table state changes (e.g., marking order `PAID` and decrementing `stock_available`) in a Drizzle DB transaction.
5. **Webhook Safety:**
   - Verify HMAC signatures (`X-Hub-Signature-256` for Meta, `x-razorpay-signature` for Razorpay) using raw request bodies before parsing.
   - Target acknowledgement under 50 ms after durable acceptance. Offload work to BullMQ. Measure acknowledgement separately from completion.
   - Deduplicate before mutation and recover interrupted work. The current PostgreSQL event claim alone cannot establish completion. See [P0-1](KNOWN_ISSUES.md).
6. **Expiry and concurrency.** Persist deadlines and schedule delayed BullMQ expiry on acquisition. Never rely on Redis keyspace notifications. The current 300-second lock and 330-second scheduled expiry differ. Grace periods, late capture handling and multi-unit allocation remain open decisions. Preserve existing behaviour until explicitly resolved. See [lifecycle](ORDER_LIFECYCLE.md).
7. **Secrets & Logging:** Never log access tokens, API secrets, or full buyer phone numbers/addresses in production logs. Use Fastify's structured Pino logger.
8. **Windows Compatibility:** Use `path.join` / POSIX-safe scripts in `package.json` so all commands run cleanly on Windows PowerShell as well as Linux (Railway/Vercel).
