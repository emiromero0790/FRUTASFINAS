-- Recalcula el campo `balance` (crédito usado) de todos los clientes.
-- Fuente de verdad: total - amount_paid de ventas pendientes.
-- Se usa total - amount_paid en lugar de remaining_balance porque este
-- último puede estar desincronizado; total y amount_paid siempre son correctos.
--
-- Ejecutar en Supabase Studio > SQL Editor.
-- Es seguro correrlo varias veces.

UPDATE clients c
SET balance = COALESCE(
  (
    SELECT SUM(GREATEST(s.total - COALESCE(s.amount_paid, 0), 0))
    FROM sales s
    WHERE s.client_name = c.name
      AND s.status = 'pending'
      AND (s.total - COALESCE(s.amount_paid, 0)) > 0
  ),
  0
);
