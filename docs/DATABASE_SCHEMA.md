# Database schema

Use [Drizzle definitions](../packages/db/src/schema.ts), [shared enums](../packages/shared/src/enums.ts) and the [initial migration](../packages/db/drizzle/0000_groovy_fixer.sql) together. This describes repository definitions. Applied database state must be verified separately.

## Current relationships

| Table | Keys and constraints | Meaning |
|---|---|---|
| sellers | UUID primary key, unique auth_user_id and optional unique ig_user_id | Business name, encrypted Instagram token field, optional Razorpay account and pickup pincode |
| live_sessions | seller_id → sellers, active_item_id → items (nullable) | LIVE by default, ENDED with end time. Indexed by seller and status. |
| items | session_id → live_sessions, unique (session_id, code) | Nonnegative price_paise and stock_total. stock_available must be between zero and total. |
| buyers | Unique ig_scoped_id and optional unique whatsapp_phone | Shared identity, name and mutable default_address_json. No seller_id. |
| orders | Required seller_id, item_id and buyer_id. Unique reference_id and optional unique razorpay_payment_id. | One item per order. Nonnegative amount_paise and platform_fee_paise, status, expires_at, created_at and optional awb_code. AWB is not unique. |
| webhook_events | Text event_id primary key, source and processed_at | The store prefixes the event ID with META, WHATSAPP, RAZORPAY or SHIPROCKET. Timestamp records a claim. It cannot prove downstream completion. |

The first five tables use generated UUID primary keys. Seller deletion cascades to sessions and session deletion to items. Deleting an active item clears its pointer. Orders restrict deletion of referenced sellers, buyers and items. Orders have indexes on seller/creation time, item/status and status/expiry.

## Ownership and integrity

Resolve seller identity from auth_user_id. For items follow session_id to the owning seller. Check that an active item belongs to that very session and an order's seller matches the item's session owner. Individual foreign keys alone cannot enforce those cross-table rules.

Access buyers through authorised orders. A global phone lookup is insufficient evidence of permission. Review address changes between checkout and dispatch. Consider an immutable per-order delivery snapshot before expanding fulfilment.

## Planned extensions

Subscriptions and entitlements, recoverable event processing, independent shipments, external order references, rate snapshots and invoice adjustments require design work. The current mandatory item relationship cannot represent standalone shipping directly. Keep commercial records seller-scoped. See [shipping](SHIPPING_COMMERCIALS.md).

## Change procedure

1. Describe affected tenants, old and new readers, locks, data volume, rollback point and backup restoration plan.
2. Change the Drizzle schema and shared contracts together. Run `pnpm db:generate` only for an authorised schema task. Review SQL, snapshot and journal. Prefer additive changes.
3. On disposable PostgreSQL, test both empty installation and upgrade from representative prior data. Backfill idempotently. Check ownership, row counts, amounts, constraints and query plans.
4. Rehearse old application and worker versions against the expanded schema. Retain old columns through the rollback window. For destructive changes prepare a reviewed compensating migration or tested restoration plan. Database restoration cannot reverse provider actions.
5. Apply migrations only to the intended authorised target. Record results and reconcile queued work before removing compatibility code.
