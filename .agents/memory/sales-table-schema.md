---
name: Sales table schema quirks
description: What columns the sales table actually has (and doesn't), and how to determine payment method
---

The `sales` table columns are: id, client_id, client_name, date, total, status, created_by, created_at, updated_at, amount_paid, remaining_balance, caja_id.

**No `payment_method` column exists.**

`caja_id` is often `null` for older sales and cannot be relied on as the only filter.

**Why:** These columns were never added to the DB even though the frontend code references them. The actual payment method is only reliably stored in the ticket `.txt` files in Supabase Storage bucket `Tickets`, as `Ticket_{sale_id}.txt`.

**How to apply:** When you need payment method breakdown (e.g. for cash register reports), query `sales` by `created_by + gte(created_at, opened_at)` to get sale IDs, then download each `Ticket_{id}.txt` from the `Tickets` bucket and parse `METODO DE PAGO: EFECTIVO/TARJETA/TRANSFERENCIA/CREDITO/MIXTO`.

For mixed payments, parse individual amounts:
- `EFECTIVO EN CAJA: $X` (net cash, preferred)
- `EFECTIVO RECIBIDO: $X` minus `CAMBIO: $X` (gross fallback)
- `TARJETA: $X`
- `TRANSFERENCIA: $X`

Sales with no ticket found → treat as unknown; add to expectedCash as cash (safety fallback).
