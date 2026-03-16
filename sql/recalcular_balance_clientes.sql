-- Recalcula el campo `balance` de todos los clientes en dos pasos,
-- replicando la lógica del modal de Estado de Cuenta.
--
-- PASO 1: Corrige remaining_balance en ventas pendientes donde
--         está desincronizado respecto a (total - amount_paid).
-- PASO 2: Actualiza clients.balance con la suma de remaining_balance
--         de las ventas pendientes a nombre del cliente.
--
-- Ejecutar en Supabase Studio > SQL Editor.
-- Es seguro correrlo varias veces.

-- PASO 1: Sincronizar remaining_balance
UPDATE sales
SET remaining_balance = GREATEST(total - COALESCE(amount_paid, 0), 0)
WHERE status = 'pending'
  AND ABS(COALESCE(remaining_balance, -1) - GREATEST(total - COALESCE(amount_paid, 0), 0)) > 0.01;

-- PASO 2: Recalcular balance del cliente desde remaining_balance ya corregido
UPDATE clients c
SET balance = COALESCE(
  (
    SELECT SUM(s.remaining_balance)
    FROM sales s
    WHERE s.client_name = c.name
      AND s.status = 'pending'
      AND s.remaining_balance > 0
  ),
  0
);
