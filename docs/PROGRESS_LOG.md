# Boli — Session Progress Log

## Current Status
- **Active Phase:** Phase 1 MVP — Pre-Session 1 (Local Windows Scaffolding Complete)
- **Last Completed:** Created local folder structure, root Turborepo config, `.gitignore`, `.env.example`, and `/docs` context files.
- **Next Session:** Session 1 — Install dependencies, configure `packages/shared` and `packages/db`, and write `packages/db/src/schema.ts` + initial Drizzle migration.

## Session Tracker
- [ ] **Session 1:** Monorepo package setup, `packages/shared` Zod types, `packages/db` Drizzle schema & Supabase migration.
- [ ] **Session 2:** Fastify server bootstrap, Meta webhook verification, HMAC signature check, idempotency guard, fuzzy comment parser, IG Private Reply service.
- [ ] **Session 3:** Redis `SETNX` locking service, BullMQ `order-expiry` delayed job, waitlist auto-cascade worker + unit tests.
- [ ] **Session 4:** WhatsApp Cloud API webhook, WhatsApp Flow address handler, `order_details` UPI card builder, Razorpay Route payment webhook.
- [ ] **Session 5:** Next.js Seller PWA (Auth, Live Session dashboard, Quick-Add items, Active Item toggle, real-time order status).
- [ ] **Session 6:** Shiprocket serviceability/AWB service, concurrency load-test script, Railway + Vercel deployment configs.

## Key Files Created So Far
- `package.json`, `pnpm-workspace.yaml`, `turbo.json`
- `.gitignore`, `.env.example`
- `docs/ARCHITECTURE_CONTEXT.md`, `docs/CODING_RULES.md`, `docs/PROGRESS_LOG.md`