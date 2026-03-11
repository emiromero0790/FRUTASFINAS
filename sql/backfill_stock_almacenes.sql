-- Backfill stock_almacenes entries for products that don't have them.
-- This creates a row with stock = 0 for every (product, warehouse) combination
-- that is missing from stock_almacenes.
-- Safe to run multiple times (uses WHERE NOT EXISTS).

INSERT INTO stock_almacenes (product_id, almacen_id, stock)
SELECT p.id, a.id, 0
FROM products p
CROSS JOIN almacenes a
WHERE NOT EXISTS (
  SELECT 1
  FROM stock_almacenes sa
  WHERE sa.product_id = p.id
    AND sa.almacen_id = a.id
);
