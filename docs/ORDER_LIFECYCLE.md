# Order lifecycle

The persisted statuses are defined in [shared enums](../packages/shared/src/enums.ts). A comment, a waitlist entry and an order are distinct records. Neither a checkout link nor a WhatsApp response proves payment.

## Current path

| Trigger | Behaviour |
|---|---|
| Verified Live comment | The Meta route claims the event and queues a comment. The [coordinator](../apps/api/src/services/order-coordinator.ts) resolves the seller, live session and matching item. |
| Item lock busy | Push buyer details onto the Redis waitlist and send a waitlist reply. This does not reserve stock. |
| Lock acquired | Store the order ID in Redis for 300 seconds, create a LOCKED order with a deadline, schedule expiry and send the private checkout link. Available stock has not yet been decremented. |
| WhatsApp checkout | Resolve the reference, collect address details via Flow and issue payment details. Order remains LOCKED. |
| Verified payment.captured | [Reconciliation](../apps/api/src/services/razorpay-reconciliation.ts) locks the order row, checks status and amount, conditionally decrements available stock and marks the order PAID in one transaction. |
| After commit | Release the matching lock and queue WhatsApp confirmation when a phone is available. The server queues dispatch for a new PAID result. |
| Unpaid expiry | Conditionally mark a still-LOCKED order EXPIRED. Process the next eligible waitlist entry with a new lock and order. Stock was never decremented for the expired hold. |
| Paid dispatch | [Logistics](../apps/api/src/services/logistics-dispatch.ts) checks existing AWB, payment, address and serviceability. Successful AWB assignment sets SHIPPED. Missing address or unavailable service returns a fallback outcome. |
| Tracking | The dispatch service maps cancellation and RTO signals to CANCELLED. Other tracking can mark an order SHIPPED. There is no separate delivered or refunded order status. |

SHIPPED indicates an AWB or tracking update. It does not certify delivery. CANCELLED alone does not establish a refund or stock restoration.

## Timing and recovery requirements

- The configured hold is 300 seconds. [Server wiring](../apps/api/src/server.ts) adds 30 seconds to the expiry job. A job can run later still. The payment transaction checks LOCKED status without an independent deadline check. Decide late-capture policy before changing the timer.
- Waitlists use LPUSH and RPOP, with RPUSH to return an entry to the front. The list has a 24-hour TTL refreshed on enqueue or requeue. A Redis list alone cannot guarantee recovery after data loss.
- Duplicate captures for PAID or SHIPPED return ALREADY_PAID. A missing reference, amount mismatch, invalid status or exhausted stock requires investigation. Never infer that a captured payment was refunded.
- Required recovery work includes finding overdue holds, respecting the current lock owner, reconciling captured funds and resuming missing dispatch without a second stock decrement. Query provider state before retrying an ambiguous shipment. See [known issues](KNOWN_ISSUES.md).

Standalone shipping is planned as a separate fulfilment path. It must not force an external sale through this payment state machine.
