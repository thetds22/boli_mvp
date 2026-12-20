# Boli — Non-Negotiable Coding Rules

1. **Money & Currency:** Always store, calculate, and pass currency as integer **paise** (`₹999` = `99900`). Never use floating-point rupees in backend logic or DB columns.
2. **TypeScript Strictness:** `strict: true` everywhere. Never use `any`—use `unknown` and narrow with Zod schemas.
3. **Validation:** Validate all incoming HTTP bodies, query params, webhook payloads, and environment variables using Zod schemas defined in `packages/shared`.
4. **Database Access:** Use Drizzle ORM exclusively. Never write raw interpolated SQL strings. Wrap multi-table state changes (e.g., marking order `PAID` and decrementing `stock_available`) in a Drizzle DB transaction.
5. **Webhook Safety:**
   - Verify HMAC signatures (`X-Hub-Signature-256` for Meta, `x-razorpay-signature` for Razorpay) using raw request bodies before parsing.
   - Return `200 OK` immediately (<50ms) and offload processing to BullMQ.
   - Enforce idempotency using `webhook_events` / Redis `SETNX` before mutating state.
6. **Expiry & Concurrency:** Never use Redis Keyspace Notifications for lock expiry. Always schedule a BullMQ delayed job (`delay: 300_000`) when acquiring an inventory lock.
7. **Secrets & Logging:** Never log access tokens, API secrets, or full buyer phone numbers/addresses in production logs. Use Fastify's structured Pino logger.
8. **Windows Compatibility:** Use `path.join` / POSIX-safe scripts in `package.json` so all commands run cleanly on Windows PowerShell as well as Linux (Railway/Vercel).