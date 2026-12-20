# Boli — Phase 1 MVP Architecture Context

## 1. Product Summary
Boli is an India-first subscription automation and shipping SaaS. The current application centres on Instagram Live comment-to-checkout. See [requirements](PRODUCT_REQUIREMENTS.md) for the expanded business model.

The Meta webhook hands Live comments to BullMQ. A successful five-minute Redis reservation leads to an Instagram private reply with a wa.me checkout link, WhatsApp Flow address collection and a UPI order_details card. A verified Razorpay capture can trigger Shiprocket dispatch. Contending buyers enter a waitlist. Unpaid expiry can promote the next buyer. See [order lifecycle](ORDER_LIFECYCLE.md).

## 2. Tech Stack (Locked for Phase 1)
- Monorepo: Turborepo + pnpm workspaces + TypeScript (strict)
- Runtime: Node.js 26 in Docker, root engine minimum 24
- Web App (`apps/web`): Next.js App Router + Tailwind CSS, configured for Vercel. The original design referenced shadcn/ui. Inspect local components before assuming a UI dependency.
- Core Engine (`apps/api`): Fastify + BullMQ workers in one process, configured for Railway
- Database (`packages/db`): PostgreSQL (Supabase) + Drizzle ORM
- Cache & Queues: Upstash Redis (`ioredis` for BullMQ + atomic `SETNX` locks)
- Validation (`packages/shared`): Zod
- External APIs:
  - Instagram API with Instagram Login (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`)
  - WhatsApp Cloud API (`order_details`, `order_status`, WhatsApp Flows)
  - Razorpay capture reconciliation for UPI checkout. Automated Route split settlement remains unverified.
  - Shiprocket API (pincode serviceability + AWB generation)

## 3. Core PostgreSQL Tables (`packages/db/src/schema.ts`)
See [database schema](DATABASE_SCHEMA.md) for ownership, constraints and migration procedure.

1. `sellers`: `id`, `auth_user_id`, `business_name`, `ig_user_id`, `ig_access_token_enc`, `razorpay_account_id`, `pickup_pincode`, `created_at`
2. `live_sessions`: `id`, `seller_id`, `title`, `status` (`LIVE` | `ENDED`), `active_item_id`, `started_at`, `ended_at`
3. `items`: `id`, `session_id`, `code` (e.g., "101"), `title`, `price_paise` (int), `stock_total` (int), `stock_available` (int), `image_url`
4. `buyers`: `id`, `ig_scoped_id`, `whatsapp_phone`, `name`, `default_address_json`, `created_at`
5. `orders`: `id`, `reference_id` (unique string, e.g., `BOLI_9X82K`), `seller_id`, `item_id`, `buyer_id`, `amount_paise` (int), `platform_fee_paise` (int), `status` (`LOCKED` | `PAID` | `EXPIRED` | `SHIPPED` | `CANCELLED`), `razorpay_payment_id`, `awb_code`, `expires_at`, `created_at`
6. `webhook_events`: `event_id` (PK), `source` (`META` | `WHATSAPP` | `RAZORPAY` | `SHIPROCKET`), `processed_at`

## 4. Redis Key & Queue Conventions
- Inventory Lock: `lock:item:{itemId}` -> value: `{orderId}` (TTL: 300 seconds via `SET ... NX EX 300`)
- Item Waitlist: `waitlist:item:{itemId}` -> Redis List (LPUSH / RPOP) of JSON `{ igScopedId, commentId, username }`
- The shared Redis convention `idem:{source}:{eventId}` (86400 seconds) remains defined. The current PostgresIdempotencyStore claims source-prefixed IDs in webhook_events.
- BullMQ Queues:
  - `ig-comments` (ingests Meta live_comments webhooks, rate-limited for Private Replies)
  - `order-expiry` (300,000 ms base delay plus 30,000 ms server grace before processing unpaid holds)
  - `whatsapp-outbound` (sends WhatsApp checkout cards & status updates)
  - `logistics-dispatch` (calls Shiprocket AWB API on payment confirmation)

## 5. API Route Contracts (`apps/api`)
- `GET /health` -> `{ status: "ok" }`
- `GET /webhooks/meta` -> Meta webhook verification challenge
- `POST /webhooks/meta` -> Ingests IG `live_comments` and WhatsApp messages. HTTP 200 in under 50 ms is a target. The handler awaits claims and callbacks.
- `POST /webhooks/razorpay` -> Verifies `x-razorpay-signature` and processes `payment.captured`
- `POST /webhooks/shiprocket` -> Processes delivery/tracking scan updates
- `/api/v1/sessions` and child routes -> Authenticated session creation, listing, detail, item addition, active item selection and session end. Dashboard detail polling uses a four-second delay.

## 6. Extension boundaries

Keep shared contracts in packages/shared, persistence in packages/db, trusted business decisions in apps/api and presentation in apps/web. Resolve seller ownership before accessing a resource, including from background jobs.

Planned subscription entitlements should govern seller automation separately from buyer payment status. Planned shipping aggregation should accept a verified Live order or a seller-owned external reference. Keep provider quotes, booking attempts and final invoice adjustments separate from order platform fees. See [shipping commercials](SHIPPING_COMMERCIALS.md) and [roadmap](ROADMAP.md). No new service or table is implied by these plans.
