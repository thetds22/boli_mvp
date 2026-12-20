# Shipping commercials

## Current boundary

The [dispatch service](../apps/api/src/services/logistics-dispatch.ts) checks a paid Boli order, address, pickup and Shiprocket serviceability, requests an AWB and records shipping status. An AWB is a carrier tracking number. The current order record has no wholesale rate, seller quote, final carrier invoice or shipping margin ledger.

## Target pricing

Negotiate wholesale rates with Shiprocket and other providers. Compare the same lane, service level, chargeable weight, payment mode and included surcharges on the same tax basis. Record the source and effective date of the comparable seller rate. A retail list price alone may overstate savings.

Proposed calculation for a positive saving, entirely in integer paise. The seller share is expressed in basis points, with 10,000 representing 100%.

| Quantity | Calculation | Illustrative paise |
|---|---|---:|
| Comparable seller rate | Reference for equivalent service | 10000 |
| Wholesale cost | Negotiated provider quote | 7000 |
| Available saving | Reference less wholesale | 3000 |
| Seller saving | Round down (saving × 6000 / 10000) | 1800 |
| Seller charge | Reference less seller saving | 8200 |
| Boli quoted gross margin | Seller charge less wholesale | 1200 |

The example uses a hypothetical 60% seller share. No rate or share is approved. Use bounded integer arithmetic. Allocate rounding residue once. Verify that seller saving plus quoted margin equals available saving. For zero or negative savings, show no claimed saving and require an approved fallback price before booking.

## Proposed booking and reconciliation

1. Identify the seller and source. For a Live sale verify order ownership. For an external sale use a seller-scoped external reference and parcel identifier. Do not fabricate a buyer payment, Live item or stock change.
2. Validate pickup and delivery pincodes, address, dimensions, actual weight and service requirements. Normalise provider quotes using each contract's weight slabs and volumetric rules.
3. Show the seller the total, service, conditions and expiry. Save the accepted quote, rate version, cost assumptions and breakdown. Requote expired offers before charging. Keep negotiated provider costs private.
4. Persist a booking key per seller, source, parcel and booking attempt. A retry reuses the key. Reconcile ambiguous provider responses before rebooking or switching carriers. Store provider references and AWB independently of payment state.
5. Match carrier invoices to bookings. Record weight corrections, surcharges, returns to origin (RTO), cancellations and credits as adjustments. Calculate realised gross margin from net seller charges less actual provider costs on a consistent basis. Preserve negative margins for review.

Decide how taxes, COD fees, rounding, disputes, RTO costs and cancellation credits are allocated before launch. Keep shipping economics separate from subscription billing and payment platform fees. See [test cases](TESTING.md).
