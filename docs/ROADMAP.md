# Roadmap

Suggested sequence based on dependencies. These are completion criteria, not scheduled releases. Sessions 1–6 are recorded in [progress](PROGRESS_LOG.md).

| Stage | Work | Exit criteria |
|---|---|---|
| 1. Validate the baseline | Review local hardening, include new dependencies in the reviewed change set and establish repeatable checks. | Clean checkout passes API tests, type checks, web and container builds. Record simulated and real integration evidence separately. |
| 2. Protect orders | Address [recovery issues](KNOWN_ISSUES.md) for events, reservations, payments and dispatch. | Concurrent claims, retries, late captures and worker restarts leave correct stock, one payment effect and at most one shipment. Exceptions can be reconciled. |
| 3. Prepare a controlled pilot | Complete seller Instagram linking, verify WhatsApp, UPI, seller settlement arrangements and Shiprocket. Add readiness checks and rehearse rollback. | Two isolated sellers pass staging workflows and negative access tests. Prepare Meta review screencast. Gate the proposed three-seller pilot on provider approval, operational readiness and explicit deployment instructions. |
| 4. Introduce subscriptions | Decide plans, entitlements, renewal and lapse rules. | Duplicate billing events cannot extend access twice. Enforce entitlements server-side and preserve fulfilment of existing orders. |
| 5. Commercialise shipping | Separate shipments from live orders, support external references, introduce negotiated tariffs and compare additional providers. | Ship one external sale without a Boli payment. Reconcile quote, AWB, invoice, seller savings and margin, including retries and adjustments. |
| 6. Explore bags and storefronts | Define seller-scoped catalogues, multi-item checkout and consolidation. | Validate inventory expiry, cancellation, partial fulfilment and parcel grouping before choosing a schema. |

Update this document when acceptance evidence changes. Record incomplete verification in [testing](TESTING.md) or the progress log.
