# Production and inventory architecture

## Shared workspace

Production work runs through the `/production` workspace. The Admin framework's Production entry opens that same workspace on its management overview tab. Material, formula, batch, and quality work remains available in the same workspace, subject to role permissions.

The application already uses one Supabase `charm` schema. Its existing `useLiveUpdates` subscription listens to database changes and invalidates workspace queries; periodic refresh remains a fallback when realtime is disconnected.

## Canonical inventory transactions

`charm.inventory_transactions` is the shared append-only ledger for both raw materials and finished goods. Each event identifies one material or one finished product, a signed quantity, unit, movement type, lot/expiry details, the responsible actor, and the source row that created it. `(source_table, source_id)` is unique, so each source document can be imported or mirrored once.

Existing domain records remain the operational documents that users create:

- `production_stock_movements` records material receipts and batch consumption.
- `sales_finished_stock` records released production output and counted adjustments.
- A delivered `sales_delivery_items` row records a finished-goods dispatch.

Database triggers copy these events to the canonical ledger in the same transaction. Historical rows are imported by the migration. The production material balance, available-to-promise calculation, logistics inventory summary, and finished-goods activity register now read the central ledger. Source documents and their existing finance, batch, audit, and delivery workflows are preserved.

The central ledger rejects updates and deletes. Users can read it through authenticated access; writes occur through the existing protected source workflows and database triggers. Raw material and finished goods share this transaction model while retaining their own domain-specific units and source forms.

## Current boundary

This change centralizes stock movements and stock balance calculations. It does not create multi-warehouse/bin locations or replace source documents with a new universal data-entry form. Those changes need a separate design because the current application has no location dimension in its material, production, or delivery records.
