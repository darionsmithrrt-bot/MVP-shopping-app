# RPC Contract Note: get_store_product_location_by_barcode

Status: app-inferred contract note (not SQL-authoritative)
Date: 2026-06-05

## Scope

This note documents the currently inferred runtime contract used by the app for the RPC named `get_store_product_location_by_barcode`.

This note is documentation-only. It does not change runtime behavior, database behavior, write behavior, deployment state, or enablement flags.

## RPC Name

- `get_store_product_location_by_barcode`

## Expected Parameters

- `p_store_id`
- `p_barcode`

## Currently Inferred Return Shape (App-Inferred)

The app currently reads the RPC response as an object or the first element of an array.

Currently inferred fields consumed by the app path:

- `found`
- `product_location_id` or `id`
- `store_id`
- `aisle`
- `section`
- `shelf`
- `price` or `avg_price`

Optional/observed fields that may be present and are logged/propagated where available:

- `product_name`
- `brand`
- `category`
- `size_value`
- `size_unit`
- `display_size`
- `barcode`

No SQL definition for this RPC was located in repository migrations at the time of writing, so this shape is explicitly app-inferred until SQL contract provenance is versioned.

## Current App Behavior

- Success currently depends on `found === true`.
- The payload may be an array or an object.
- If payload is an array, the app reads the first row.
- If `found` is false or missing, second-gate flow currently treats it as a miss.

## Known Risk

If `found` is missing/falsy while row fields still contain useful location/price data, the app can produce a false second-gate miss.

## Future Contract Expectation

- Database-side RPC should provide a stable contract with `found boolean`.
- App-side logic may defensively tolerate strong match fields when `found` is missing/falsy.
- SQL-authoritative definition should be versioned in migrations.

## Deferred Items

- Live Supabase verification of the RPC contract.
- SQL migration to restore/version the RPC definition.
- Any `src/App.jsx` tolerance patch.
- Any write-behavior changes.

## Non-Authorization Statement

This document is not implementation authorization.

This document does not authorize:

- runtime-flag enablement,
- deployment,
- migration execution,
- database writes,
- write-path behavior changes,
- scanner/resolver changes,
- or app behavior changes.

Any implementation work requires explicit, separate approval.