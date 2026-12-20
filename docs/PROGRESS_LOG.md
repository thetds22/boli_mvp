# Boli — Session Progress Log

## Current status

See [project status](PROJECT_STATUS.md) for the latest handover and verified baseline.

## Historical Session 6 handoff

The original handoff marked all six sessions complete. The following results describe that earlier run. The load test used in-memory substitutes. See [testing](TESTING.md) for its limits. Current dispatch enqueueing is in server.ts after reconciliation.
- **Last Completed:** Session 6 — Built Shiprocket API client (`ShiprocketClient` with 9-day JWT auth caching, pincode serviceability in integer paise, adhoc order + AWB assignment), `logistics-dispatch` BullMQ queue & worker wired from `RazorpayReconciliationService`, `POST /webhooks/shiprocket` tracking webhook with timing-safe token guard & `SHIPROCKET` idempotency, Vitest logistics suite (74 total tests passing), 60-buyer concurrency load test (`pnpm load:test` — 60/60 HTTP 200, `p95=20.27ms`, zero overselling), and production Railway + Vercel deployment configs.
- **Next Milestone:** Production deployment (Railway for `@boli/api`, Vercel for `@boli/web`), Meta App Review screencast submission, and pilot onboarding of first 3 Instagram Live sellers.

## Session Tracker
- [x] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [x] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [x] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [x] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [x] **Session 5:** Authenticated `/api/v1/sessions/*` seller CRUD API + Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [x] **Session 6:** Shiprocket serviceability/AWB service, `logistics-dispatch` worker, `POST /webhooks/shiprocket`, 60-buyer concurrency load test, and Railway + Vercel deployment configs.

## Key Files Created So Far
- Root: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.gitignore`, `.env.example`, `railway.json`
- Scripts: `scripts/load-test-comments.ts`
- Docs: `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`
- `@boli/shared`: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/{enums,schemas,env,meta,queues,whatsapp,razorpay,sessions,shiprocket,index}.ts`
- `@boli/db`: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/drizzle.config.ts`, `packages/db/src/{schema,client,index}.ts`, `packages/db/drizzle/0000_groovy_fixer.sql`
- `@boli/api`: `apps/api/{package.json,tsconfig.json,vitest.config.ts,Dockerfile}`, `apps/api/src/{app,server}.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/plugins/cors.ts`, `apps/api/src/routes/{health,webhooks-meta,webhooks-razorpay,webhooks-shiprocket,sessions}.ts`, `apps/api/src/queues/index.ts`, `apps/api/src/workers/{ig-comments.worker,order-expiry.worker,whatsapp-outbound.worker,logistics-dispatch.worker}.ts`, `apps/api/src/services/{meta-signature,webhook-signature,idempotency,comment-parser,ig-private-reply,redis,inventory-lock,order-coordinator,whatsapp-cloud,whatsapp-checkout,razorpay-reconciliation,seller-auth,seller-sessions,shiprocket,logistics-dispatch}.ts`, `apps/api/src/__tests__/{comment-parser,meta-webhook,ig-private-reply,inventory-lock,order-coordinator,whatsapp-checkout,razorpay-webhook,sessions,shiprocket}.test.ts`
- `@boli/web`: `apps/web/{package.json,tsconfig.json,next.config.ts,tailwind.config.ts,postcss.config.mjs,vercel.json}`, `apps/web/src/app/{manifest,layout,page}.ts(x)`, `apps/web/src/app/globals.css`, `apps/web/src/lib/{currency,api,supabase-auth}.ts`, `apps/web/src/components/{auth-gate,live-control-bar,quick-add-item-form,item-card,order-feed,seller-dashboard}.tsx`

## 2026-12-20 — Development handoff and revised product scope

- At inspection, local hardening/pre-deploy and main shared e613287. The working tree included uncommitted hardening and untracked .dockerignore and apps/api/src/services/crypto.ts. Preserve this work during follow-up tasks.
- Added [agent instructions](../AGENTS.md), product requirements, roadmap, schema, lifecycle, shipping economics, testing, known issues and deployment guidance. Updated [architecture](ARCHITECTURE_CONTEXT.md) and retained the session history and [coding rules](CODING_RULES.md).
- Documentation only. Verification covers Markdown links, file scope and whitespace. No application tests, provider calls, schema changes or deployments in this task.
- Next, validate the hardening baseline and exercise webhook recovery, payment/expiry races and shipment retries. Subscription billing, external shipping and negotiated pricing remain planned.

## 2026-12-20 — Sprint 00

Preserved hardening at c258edc, compared GitHub main, recorded passing [local checks](TESTING.md) and added continuity instructions, sprint tracking and a read-only handover. Remote publication, deployment settings review and real infrastructure tests remain pending.
