-- Recalcula el campo `balance` (crédito usado) de todos los clientes.
-- La fuente de verdad es la suma de `remaining_balance` de las ventas
-- a crédito con status = 'pending' (deuda vigente sin saldar).
--
-- Ejecutar en Supabase Studio > SQL Editor.
-- Es seguro correrlo varias veces.

UPDATE clients c
SET balance = COALESCE(
  (
    SELECT SUM(s.remaining_balance)
    FROM sales s
    WHERE s.client_name = c.name
      AND s.status = 'pending'
      AND s.remaining_balance > 0
      AND s.is_credit = true
  ),
  0
);
