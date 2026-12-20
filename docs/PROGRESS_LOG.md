# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Session 5 Complete
- **Last Completed:** Built authenticated `/api/v1/sessions/*` seller CRUD routes in `@boli/api` (Supabase HS256 JWT + non-production dev-token auth guard, `WEB_URL` CORS plugin, Drizzle session/item/order repository, active-item toggle, and Vitest route tests — 71 total tests passing) and bootstrapped the mobile-first Next.js Seller PWA (`@boli/web`) with App Router, Tailwind CSS, `/manifest.webmanifest`, Auth Gate, Live Session control bar, Quick-Add Item form (integer paise conversion), one-tap "Set Active" item cards, and a 4s-polling Order Feed with 5-minute `LOCKED` countdown timers.
- **Next Session:** Session 6 — Shiprocket serviceability & AWB dispatch service (`logistics-dispatch` BullMQ queue/worker + `POST /webhooks/shiprocket` tracking webhook), concurrency load-test script (50+ simultaneous buyers), and Railway + Vercel deployment configs.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [x] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [x] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [x] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [x] **Session 5:** Authenticated `/api/v1/sessions/*` seller CRUD API + Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,meta,queues,whatsapp,razorpay,sessions,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`
- `@boli/api`: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/src/{app,server}.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/plugins/cors.ts`, `apps/api/src/routes/{health,webhooks-meta,webhooks-razorpay,sessions}.ts`, `apps/api/src/queues/index.ts`, `apps/api/src/workers/{ig-comments.worker,order-expiry.worker,whatsapp-outbound.worker}.ts`, `apps/api/src/services/{meta-signature,webhook-signature,idempotency,comment-parser,ig-private-reply,redis,inventory-lock,order-coordinator,whatsapp-cloud,whatsapp-checkout,razorpay-reconciliation,seller-auth,seller-sessions}.ts`, `apps/api/src/__tests__/{comment-parser,meta-webhook,ig-private-reply,inventory-lock,order-coordinator,whatsapp-checkout,razorpay-webhook,sessions}.test.ts`
- `@boli/web`: `apps/web/{package.json,tsconfig.json,next.config.ts,tailwind.config.ts,postcss.config.mjs}`, `apps/web/src/app/{manifest,layout,page}.ts(x)`, `apps/web/src/app/globals.css`, `apps/web/src/lib/{currency,api,supabase-auth}.ts`, `apps/web/src/components/{auth-gate,live-control-bar,quick-add-item-form,item-card,order-feed,seller-dashboard}.tsx`