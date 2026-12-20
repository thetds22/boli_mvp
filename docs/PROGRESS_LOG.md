# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Session 2 Complete
- **Last Completed:** Bootstrapped `@boli/api` (Fastify + TypeScript strict) with `GET /health`, `GET /webhooks/meta` verification challenge, `POST /webhooks/meta` raw-body HMAC `X-Hub-Signature-256` verification + `<50ms` `200 OK` + idempotency guard (`PostgresIdempotencyStore` / `InMemoryIdempotencyStore`), fuzzy Indian live-comment parser (explicit code + active item fallback + price-inquiry guardrails), Instagram Private Reply service (`POST /{ig-user-id}/messages`), and 54 passing Vitest unit/route tests.
- **Next Session:** Session 3 — Redis `SETNX` locking service (`ioredis`), BullMQ `ig-comments` & `order-expiry` (300_000ms delayed) queues/workers, waitlist auto-cascade logic, and concurrency/expiry unit tests.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [x] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [ ] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [ ] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [ ] **Session 5:** Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,meta,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`
- `@boli/api`: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/src/{app,server}.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/routes/{health,webhooks-meta}.ts`, `apps/api/src/services/{meta-signature,idempotency,comment-parser,ig-private-reply}.ts`, `apps/api/src/__tests__/{comment-parser,meta-webhook,ig-private-reply}.test.ts`