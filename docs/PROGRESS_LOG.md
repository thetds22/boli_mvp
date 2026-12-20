# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Session 3 Complete
- **Last Completed:** Built the Redis & BullMQ concurrency engine in `@boli/api` with Upstash TLS-ready `ioredis` + `InMemoryRedisLockClient`, atomic `SETNX` inventory locking (`lock:item:{itemId}`, 300s TTL) + Lua owner-checked release + FIFO waitlist (`waitlist:item:{itemId}`), BullMQ `ig-comments` (rate-limited) and `order-expiry` (delayed `300_000ms`) queues & workers, `OrderCoordinator` with waitlist auto-cascade, `POST /webhooks/meta` -> `ig-comments` wiring in `server.ts`, and 61 passing Vitest tests.
- **Next Session:** Session 4 — WhatsApp Cloud API webhook (`POST /webhooks/meta` WhatsApp branch), WhatsApp Flow address handler, native UPI `order_details` card builder, and Razorpay Route payment webhook (`POST /webhooks/razorpay`) with Drizzle transaction state updates.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [x] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [x] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [ ] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [ ] **Session 5:** Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,meta,queues,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`
- `@boli/api`: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/src/{app,server}.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/routes/{health,webhooks-meta}.ts`, `apps/api/src/queues/index.ts`, `apps/api/src/workers/{ig-comments.worker,order-expiry.worker}.ts`, `apps/api/src/services/{meta-signature,idempotency,comment-parser,ig-private-reply,redis,inventory-lock,order-coordinator}.ts`, `apps/api/src/__tests__/{comment-parser,meta-webhook,ig-private-reply,inventory-lock,order-coordinator}.test.ts`