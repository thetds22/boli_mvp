# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Session 1 Complete
- **Last Completed:** Set up `@boli/shared` (Zod schemas, enums, Redis/BullMQ constants, env validators) and `@boli/db` (Drizzle ORM client, 6-table PostgreSQL schema, `drizzle.config.ts`), generated `packages/db/drizzle/0000_groovy_fixer.sql`, and migrated to Supabase.
- **Next Session:** Session 2 — Fastify server bootstrap (`apps/api`), Meta webhook verification (`GET /webhooks/meta`), HMAC signature check (`X-Hub-Signature-256`), idempotency guard, fuzzy comment parser, and IG Private Reply service.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [ ] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [ ] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [ ] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [ ] **Session 5:** Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`