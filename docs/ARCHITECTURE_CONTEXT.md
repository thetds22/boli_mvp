# Boli — Phase 1 MVP Architecture Context

## 1. Product Summary
Boli is an India-first "Comment-to-Checkout" operating system for Instagram Live sellers.
Flow: IG Live Comment -> Meta Webhook -> BullMQ Queue -> Redis Atomic Lock (5 min) -> IG Private Reply (wa.me checkout link) -> WhatsApp Flow (Address) + Native UPI order_details (Razorpay Route) -> Shiprocket AWB -> Auto-cascade to Waitlist on expiry.

## 2. Tech Stack (Locked for Phase 1)
- Monorepo: Turborepo + pnpm workspaces + TypeScript (strict)
- Runtime: Node.js 26 LTS
- Web App (`apps/web`): Next.js (App Router) + Tailwind CSS + shadcn/ui (Hosted on Vercel)
- Core Engine (`apps/api`): Fastify + BullMQ Workers (Hosted on Railway)
- Database (`packages/db`): PostgreSQL (Supabase) + Drizzle ORM
- Cache & Queues: Upstash Redis (`ioredis` for BullMQ + atomic `SETNX` locks)
- Validation (`packages/shared`): Zod
- External APIs:
  - Instagram API with Instagram Login (`instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`)
  - WhatsApp Cloud API (`order_details`, `order_status`, WhatsApp Flows)
  - Razorpay Route (UPI Intent + automated split settlements)
  - Shiprocket API (pincode serviceability + AWB generation)

## 3. Core PostgreSQL Tables (`packages/db/src/schema.ts`)
1. `sellers`: `id`, `auth_user_id`, `business_name`, `ig_user_id`, `ig_access_token_enc`, `razorpay_account_id`, `pickup_pincode`, `created_at`
2. `live_sessions`: `id`, `seller_id`, `title`, `status` (`LIVE` | `ENDED`), `active_item_id`, `started_at`, `ended_at`
3. `items`: `id`, `session_id`, `code` (e.g., "101"), `title`, `price_paise` (int), `stock_total` (int), `stock_available` (int), `image_url`
4. `buyers`: `id`, `ig_scoped_id`, `whatsapp_phone`, `name`, `default_address_json`, `created_at`
5. `orders`: `id`, `reference_id` (unique string, e.g., `BOLI_9X82K`), `seller_id`, `item_id`, `buyer_id`, `amount_paise` (int), `platform_fee_paise` (int), `status` (`LOCKED` | `PAID` | `EXPIRED` | `SHIPPED` | `CANCELLED`), `razorpay_payment_id`, `awb_code`, `expires_at`, `created_at`
6. `webhook_events`: `event_id` (PK), `source` (`META` | `WHATSAPP` | `RAZORPAY` | `SHIPROCKET`), `processed_at`

## 4. Redis Key & Queue Conventions
- Inventory Lock: `lock:item:{itemId}` -> value: `{orderId}` (TTL: 300 seconds via `SET ... NX EX 300`)
- Item Waitlist: `waitlist:item:{itemId}` -> Redis List (LPUSH / RPOP) of JSON `{ igScopedId, commentId, username }`
- Webhook Idempotency Cache: `idem:{source}:{eventId}` -> `"1"` (TTL: 86400 seconds)
- BullMQ Queues:
  - `ig-comments` (ingests Meta live_comments webhooks, rate-limited for Private Replies)
  - `order-expiry` (delayed 300_000ms job to expire unpaid locks and trigger waitlist cascade)
  - `whatsapp-outbound` (sends WhatsApp checkout cards & status updates)
  - `logistics-dispatch` (calls Shiprocket AWB API on payment confirmation)

## 5. API Route Contracts (`apps/api`)
- `GET /health` -> `{ status: "ok" }`
- `GET /webhooks/meta` -> Meta webhook verification challenge
- `POST /webhooks/meta` -> Ingests IG `live_comments` & WhatsApp messages (must return 200 in <50ms)
- `POST /webhooks/razorpay` -> Verifies `x-razorpay-signature` and processes `payment.captured`
- `POST /webhooks/shiprocket` -> Processes delivery/tracking scan updates
- `/api/v1/sessions/*` -> Authenticated seller CRUD for live sessions, items, and active item toggle