# Product requirements

Boli helps Indian sellers convert Instagram Live comments into paid orders and arrange shipping, including for sales made elsewhere. Sellers pay a subscription for automation. Boli also earns a share of negotiated shipping savings.

## Scope and acceptance

| Capability | Seller or buyer outcome | Current evidence and remaining acceptance |
|---|---|---|
| Seller automation | A seller can subscribe and use features covered by their plan. | Authentication and a dashboard exist. Billing, entitlement enforcement, renewal and lapse handling are planned. A lapse must preserve access to existing paid obligations. |
| Live sales | A seller starts a session, adds coded items and selects the active item. A matching comment starts checkout. | Session endpoints, parser and private replies exist. Verify account linking and provider delivery with an isolated seller. |
| Allocation | Buyers receive a reservation or waitlist position. Expired capacity goes to the next eligible buyer. | Item lock and FIFO list exist. Prove recovery and define multi-unit behaviour before promising parallel holds. |
| Checkout | A buyer follows the private link, supplies an address on WhatsApp and pays via UPI. | Flow and payment payloads plus capture reconciliation exist. Demonstrate one stock decrement per valid payment and recover mismatches. |
| Shipping | A seller can compare serviceable offers, accept a price and track one shipment per booking. | Shiprocket dispatch and tracking exist. Provider comparison, seller quotes and margin accounting are planned. |
| External orders | A seller can ship a sale from another channel without creating an Instagram session or collecting payment again. | Planned. Accept a seller reference, pickup, destination and parcel details. A replay must return the original booking. |
| Shopping bags and storefronts | Buyers can group purchases and discover a seller's catalogue outside a live session. | Future discovery. Define hold expiry, pricing, grouping, payment and fulfilment boundaries before implementation. |

## Business constraints

- Keep subscription charges, buyer funds, shipping revenue and carrier costs independently reconcilable. The existing payment fee field does not define subscription pricing.
- Pass part of comparable wholesale shipping savings to sellers and retain the remainder as Boli margin. See [shipping commercials](SHIPPING_COMMERCIALS.md).
- Scope all seller operations to the authenticated account. A seller must never see another seller's buyer history, shipment details or private rates.
- Track pilot outcomes by seller using counts and timings for valid comments, reservations, paid orders, overdue holds, duplicate bookings, dispatch failures and realised shipping margin. Avoid buyer identifiers in metrics.

## Decisions still open

Plan prices and limits, billing provider, access to standalone shipping without a subscription, multi-unit allocation, settlement terms, quote validity and return charges require product decisions. No numeric pricing example in these docs establishes commercial policy.

See the [roadmap](ROADMAP.md) for sequencing and [known issues](KNOWN_ISSUES.md) for release risks.
