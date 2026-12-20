# Boli project status

Boli helps Indian sellers turn Instagram Live comments into paid orders and ship sales from any channel. Planned revenue comes from automation subscriptions and a share of negotiated shipping savings.

**Sprint** 00 — Local stabilisation and continuity complete. Remote publication pending approval.
**Verification** 2026-12-20 at c258edc, Node 26.14.0, pnpm 10.0.0. Typecheck 4/4, Vitest 74/74, Next.js build passed. Simulated 60 buyers, 1 hold, 59 waiting, zero overselling, p95 36.47 ms.
**Blockers** Remote deployment triggers unverified. Real infrastructure and providers untested. Release risks P0-1 through P0-6 remain open.
**Next** Await approval for Sprint 01 isolated PostgreSQL, Redis and BullMQ verification. Check deployment settings before any push.

## Baseline and milestones

Active branch `hardening/pre-deploy`. The verified application revision above stays fixed until reverified. Run `node scripts/handover.mjs` for live local Git state.

- Sessions 1–6 established shared TypeScript contracts, Drizzle schema, Instagram ingestion, reservations, WhatsApp checkout, Razorpay capture, seller dashboard and Shiprocket dispatch.
- Sprint 00 preserved local hardening. At the 20 December comparison GitHub main matched local main at e613287. No remote checkpoint branch was advertised.
- Stack includes pnpm/Turbo, Next.js/React, Fastify, PostgreSQL, Redis and BullMQ. See [architecture](ARCHITECTURE_CONTEXT.md) and [testing](TESTING.md).

## Latest session handover

Continuity instructions, provisional [roadmap](ROADMAP.md) and read-only handover are in place. No further implementation is authorised. Prioritise reproducibility, then reservation fairness, event recovery and seller isolation. Review [risks](KNOWN_ISSUES.md) and [order timing](ORDER_LIFECYCLE.md) before transaction changes.

Use [requirements](PRODUCT_REQUIREMENTS.md) for scope, [shipping commercials](SHIPPING_COMMERCIALS.md) for open pricing decisions and [progress](PROGRESS_LOG.md) for history.
