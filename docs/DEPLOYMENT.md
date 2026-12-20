# Deployment and rollback

This is a preparation guide. Production deployment requires explicit instructions. No live environment state is asserted here.

## Build and configuration

- Root [manifest](../package.json) requires Node >=24 and pins pnpm 10.0.0. Use Node 26 to match [Docker](../apps/api/Dockerfile). Install with `pnpm install --frozen-lockfile` in a clean isolated checkout and run [verification](TESTING.md).
- [Railway](../railway.json) uses the root build context and apps/api/Dockerfile. Build locally with `docker build -f apps/api/Dockerfile -t boli-api:local .`. Verify .dockerignore excludes secrets and dependencies. The container starts Fastify and BullMQ workers together using tsx as the node user.
- [Vercel](../apps/web/vercel.json) uses Next.js and the filtered web build. Verify workspace resolution, public API URL, allowed browser connections and API CORS origin together.
- [Drizzle configuration](../packages/db/drizzle.config.ts) loads the root environment. Confirm the database target independently before any migration. The API start command does not migrate the database.

## Environment checklist

Use [shared validation](../packages/shared/src/env.ts) and [server startup](../apps/api/src/server.ts) as the source of truth. Supply secrets through environment-specific secret storage. Never place private values in browser variables.

| Area | Configuration names and checks |
|---|---|
| API | DATABASE_URL, REDIS_URL, NODE_ENV, PORT and WEB_URL. Use the actual web origin. Disable development fallback. |
| Identity and Meta | SUPABASE_JWT_SECRET, META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN and ENCRYPTION_KEY. Confirm existing encrypted tokens remain readable during rotation. |
| WhatsApp | WHATSAPP_CHECKOUT_NUMBER is required in production. WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN enable the outbound worker. Verify WHATSAPP_ADDRESS_FLOW_ID and WHATSAPP_PAYMENT_CONFIG_NAME. |
| Payments | RAZORPAY_WEBHOOK_SECRET must match the environment delivering captures. Confirm seller account mapping separately. |
| Shipping | SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD enable dispatch. Verify SHIPROCKET_PICKUP_LOCATION and SHIPROCKET_BASE_URL. SHIPROCKET_WEBHOOK_TOKEN enables the tracking route. |
| Browser | NEXT_PUBLIC_API_URL, NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are public build inputs. Disable NEXT_PUBLIC_ENABLE_DEV_AUTH outside development. |

## Staging rehearsal

1. Record the revision, image, frontend build, schema version and previous known-good versions. Check that required source files are tracked. Rehearse [migration and rollback](DATABASE_SCHEMA.md) on disposable data.
2. Provision isolated PostgreSQL, Redis and test provider assets. For an authorised staging migration only, run `pnpm db:migrate` once against the confirmed staging target.
3. Start API and web. Verify /health, database access, Redis and worker registration independently. Railway checks /health for up to 30 seconds. This does not prove checkout readiness.
4. Exercise two sellers, a signed comment, expiry, payment replay, dispatch and tracking using the [test plan](TESTING.md). Verify no real charges or pickups. Inspect redacted logs, queue backlog and failed jobs.
5. Stop promotion on tenant leakage, unexplained captures, duplicate AWBs, missing workers or incompatible migrations. Review [release risks](KNOWN_ISSUES.md) before requesting production approval.

## Rollback

Pause affected intake and dispatch safely. Preserve pending jobs and webhook evidence. Restore compatible API, worker and web versions together. Use the reviewed database recovery plan if old code cannot read the new schema. Reconcile captures, lock ownership, overdue holds and provider bookings before resuming. Never purge queues or blindly repeat external operations to recover a deployment.
