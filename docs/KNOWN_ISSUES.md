# Known issues

These are source-review findings and verification gaps. Priorities are recommended release gates. Close an item with a regression test or recorded operational evidence.

| ID | Risk and evidence | Closure condition |
|---|---|---|
| P0-1 | [Event claims](../apps/api/src/services/idempotency.ts) precede processing. A failure after insert can make a retry look complete. | Crash after claim and recover the event once. Acknowledge only after durable acceptance. |
| P0-2 | [Payment commit](../apps/api/src/services/razorpay-reconciliation.ts) precedes lock release, notifications and dispatch. ALREADY_PAID bypasses the new-payment dispatch branch. | Inject failure after each step. Recover missing work with one stock decrement and one shipment. |
| P0-3 | [Expiry](ORDER_LIFECYCLE.md) runs at least 30 seconds after nominal lock TTL. A new buyer can compete with a late capture. | Agree on one deadline policy. Race two buyers against capture and expiry. Account for every captured payment. |
| P0-4 | A provider may assign an AWB before local persistence fails. Checking a stored AWB alone cannot resolve that timeout. | Reconcile by durable provider reference before rebooking. Simulate timeout after remote success. |
| P0-5 | Fee calculation does not demonstrate seller settlement. Invalid payment states may require manual refunds. | Verify the chosen settlement model, exception ownership and refund reconciliation before real funds. |
| P1-1 | [Health](../apps/api/src/routes/health.ts) reports liveness while optional workers can be absent. | Detect missing workers, failed dependencies, stalled queues and overdue orders in staging. |
| P1-2 | Seller creation does not complete Instagram linking. Buyer identity and address are shared in the [schema](DATABASE_SCHEMA.md). | Verify token renewal and account mapping. Prove two-seller isolation and correct delivery address after buyer updates. |
| P1-3 | One lock per item serialises multi-unit sales. Promotion on payment with stock remaining needs verification. | Define capacity and fairness rules and test concurrent reservations with stock above one. |
| P1-4 | Webhooks await database and callback work. The simulated benchmark cannot establish the 50 ms target on deployed infrastructure. | Measure acknowledgement and completion separately under load with real PostgreSQL, Redis and workers. |
| P1-5 | Hardening including crypto.ts and .dockerignore was preserved and locally verified at c258edc. Clean installation and container startup remain unverified. | Repeat [checks](TESTING.md) in a fresh checkout and verify isolated container startup. |
| P0-6 | Checkout updates a shared buyer address and dispatch reads the latest value. An intervening update could redirect an existing order. | Verify buyer binding and order-specific delivery details across two sellers and an address change. |

Subscriptions, provider comparison, shipping margins, external bookings, bags and storefronts are planned scope tracked in the [roadmap](ROADMAP.md).
