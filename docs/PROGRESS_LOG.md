# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Session 4 Complete
- **Last Completed:** Built the WhatsApp Cloud API checkout pipeline and Razorpay Route payment reconciliation in `@boli/shared` & `@boli/api`: extended `POST /webhooks/meta` with `whatsapp_business_account` ingestion (`PAY_BOLI_...` triggers + Flow `nfm_reply` address submissions + `WHATSAPP` idempotency), added `WhatsAppCloudService` + BullMQ `whatsapp-outbound` queue/worker (Address Flow, native India `order_details` UPI Intent card in integer paise, and `order_status` updates), added `POST /webhooks/razorpay` with raw-body `x-razorpay-signature` HMAC verification + `RAZORPAY` idempotency + Drizzle transactional `LOCKED` -> `PAID` stock decrement and Redis lock release, and verified 68 passing Vitest tests.
- **Next Session:** Session 5 — Authenticated `/api/v1/sessions/*` seller endpoints in `@boli/api` and Next.js Seller PWA (`apps/web`) with Auth, Live Session dashboard, Quick-Add items, Active Item toggle, and real-time order status.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [x] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [x] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [x] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [ ] **Session 5:** Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,meta,queues,whatsapp,razorpay,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`
- `@boli/api`: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/src/{app,server}.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/routes/{health,webhooks-meta,webhooks-razorpay}.ts`, `apps/api/src/queues/index.ts`, `apps/api/src/workers/{ig-comments.worker,order-expiry.worker,whatsapp-outbound.worker}.ts`, `apps/api/src/services/{meta-signature,webhook-signature,idempotency,comment-parser,ig-private-reply,redis,inventory-lock,order-coordinator,whatsapp-cloud,whatsapp-checkout,razorpay-reconciliation}.ts`, `apps/api/src/__tests__/{comment-parser,meta-webhook,ig-private-reply,inventory-lock,order-coordinator,whatsapp-checkout,razorpay-webhook}.test.ts`