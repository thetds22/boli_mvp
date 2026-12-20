# Boli roadmap

Only Sprint 00 has started. Combine or reorder proposed packages as evidence changes. See [current status](PROJECT_STATUS.md) for authorisation and [issues](KNOWN_ISSUES.md) for release gates.

| Sprint | Objective | Completion evidence |
|---|---|---|
| 00 | Stabilise local development and continuity | Local checkpoint preserved, baseline checks recorded and handover verified. Complete locally. |
| 01 | Reproduce isolated development | Fresh checkout passes local checks and container startup. Disposable PostgreSQL, Redis and BullMQ process a job across a worker restart. |
| 02 | Protect stock and waitlist fairness | Agree capacity and deadline rules. Race last-unit claims, recover lost expiry jobs and verify FIFO for multiple units. |
| 03 | Recover webhooks and transactions | Interrupt after claim and after commit. Replay produces one business effect and resumes pending actions. |
| 04 | Isolate sellers and buyer data | Two sellers cannot access each other's records. Changing a buyer address leaves prior order delivery details intact. |
| 05 | Reconcile captures and refunds | Approve late-payment policy. Match every test capture to one paid order or tracked exception and reconcile refunds. |
| 06 | Authorise Instagram Live | Two test sellers link and renew access. Comments reach only the intended broadcast and seller. |
| 07 | Verify WhatsApp checkout | Complete address Flow and UPI handoff. Replayed messages preserve one checkout and confirmation. |
| 08 | Make Shiprocket dispatch recoverable | Recover ambiguous acceptance with one AWB. Verify tracking through delivery or cancellation. |
| 09 | Aggregate shipping offers | Compare equivalent negotiated rates and save one accepted seller quote. Book an external sale without a Boli payment. |
| 10 | Reconcile shipping finances | Match seller charges, carrier invoices, weight adjustments, COD settlement and RTO costs to realised margin in paise. |
| 11 | Improve seller operations | Seller locates overdue orders and resolves a failed dispatch with an auditable action. |
| 12 | Bill for SaaS entitlements | Replayed renewals apply once. Server enforces plan access and keeps existing paid obligations accessible after lapse. |
| 13 | Run controlled pilot | Obtain provider approvals and explicit pilot permission. Record end-to-end outcomes and exceptions for each approved seller. |
| 14 | Prepare production rollout | Rehearse backup restoration, rollback and alerts. Obtain explicit release approval and verify rollout health. |

See [shipping economics](SHIPPING_COMMERCIALS.md) for open pricing terms. Bags and storefronts remain future [product discovery](PRODUCT_REQUIREMENTS.md).

## Git workflow

`main` is the accepted stable branch. Normally use one active development branch, currently `hardening/pre-deploy`, across sprints. Make meaningful checkpoint commits when authorised. Review the diff and verify before merging, preferably by pull request. Never discard work, push or force-push without explicit approval. Check automatic deployment settings before publication. Deployment requires separate approval. Reserve tags for deliberate recovery or release milestones.
