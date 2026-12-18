-- Unir los productos que el modal de compra duplicó (18 dic 2026)
--
-- Falla: el modal "Alta Compra" buscaba el producto por NOMBRE. Cuando dos
-- productos se llaman igual (la caja y el kilo de CIRUELA PASA SIN HUESO), la
-- búsqueda fallaba y la compra daba de alta otro producto con el mismo código.
-- El código ya se arregló: la compra entra al producto escogido en la lista.
--
-- Este script une las 10 copias en su producto original (el más viejo):
--   * La existencia general y la de cada almacén se suman.
--   * Ventas, Kárdex, compras y traspasos de la copia pasan al original.
--   * Costo y 5 precios quedan como en la compra más reciente (lo que la compra
--     habría dejado si no hubiera fallado).
--   * El original queda activo (PLATANO MACHO GEN-00001 estaba desactivado).
--   * Se borran las copias.
-- Antes guarda respaldo en 3 tablas respaldo_dup_compras_dic2026_* (con RLS).
-- Para deshacer: sql/deshacer_unificar_duplicados_compras_dic2026.sql
-- Correr una sola vez, de preferencia DESPUÉS de publicar el arreglo del código.

BEGIN;

CREATE TEMP TABLE dup_map (dup_id uuid PRIMARY KEY, keep_id uuid NOT NULL) ON COMMIT DROP;
INSERT INTO dup_map (dup_id, keep_id) VALUES
  -- CIRUELA PASA SIN HUESO KILOGRAMO GEN-00032
  ('633788f8-1492-4e19-975d-18053c862282', '4d3425b0-ea5e-4573-838c-dc4ef936503d'),
  -- CIRUELA PASA SIN HUESO CAJA GEN-00063
  ('422c49ec-9359-4382-88b5-8f154ebfabe8', 'eb63d0fb-182d-47ed-8630-6f646f671a9e'),
  -- DURAZNO CRIOLLO EXTRA KILOGRAMO WP1499
  ('5cebd3a3-f68b-4994-8f78-dc6081d40499', '6a29f98d-dd52-4364-bd3b-469d5d87fcd3'),
  -- FRAMBUESA PAQUETE GEN-00024
  ('f1ad5081-5553-4ac0-b13d-a41ef5c2b52e', 'd2d2ebdb-49a9-484f-a5e7-ad591955ce62'),
  -- HOJAS DE GUANABANA PAQUETE GEN-00017
  ('9d50731e-af9b-4083-925a-26e0d4ba2d55', '5e5c392f-5acb-43ff-ae6d-6b142f56a555'),
  -- PLATANO COSTILLON CAJA GEN-00003 (2 copias)
  ('f790cab2-c26a-4cf6-8eb3-dc2009bdc0fd', '25a8ba8a-d427-4689-ad98-7b65ab8f8659'),
  ('1fce9715-8471-4df8-b156-2f3261e6f5ef', '25a8ba8a-d427-4689-ad98-7b65ab8f8659'),
  -- PLATANO MACHO CAJA GEN-00001 (2 copias)
  ('561f9053-6e12-4c86-9f35-e8a7ede5d4ae', '26281ab0-7de0-4fbb-996c-7bfaba2c57bd'),
  ('6494aacc-8ff9-4172-ab1b-369bf9d25b7a', '26281ab0-7de0-4fbb-996c-7bfaba2c57bd'),
  -- ZARZAMORA PIEZA GEN-00034
  ('857025a0-9942-458e-a75e-22134dabc0ef', '4b662a51-b7e9-4827-b3d2-1fb9ec22f40e');

-- 1) Respaldo
CREATE TABLE public.respaldo_dup_compras_dic2026_productos AS
  SELECT *, now() AS respaldado_en FROM public.products
  WHERE id IN (SELECT dup_id FROM dup_map UNION SELECT keep_id FROM dup_map);
CREATE TABLE public.respaldo_dup_compras_dic2026_stock AS
  SELECT *, now() AS respaldado_en FROM public.stock_almacenes
  WHERE product_id IN (SELECT dup_id FROM dup_map UNION SELECT keep_id FROM dup_map);
CREATE TABLE public.respaldo_dup_compras_dic2026_refs AS
  SELECT 'sale_items'::text AS tabla, id, product_id FROM public.sale_items
    WHERE product_id IN (SELECT dup_id FROM dup_map)
  UNION ALL SELECT 'inventory_movements', id, product_id FROM public.inventory_movements
    WHERE product_id IN (SELECT dup_id FROM dup_map)
  UNION ALL SELECT 'purchase_order_items', id, product_id FROM public.purchase_order_items
    WHERE product_id IN (SELECT dup_id FROM dup_map)
  UNION ALL SELECT 'traspasos_almacenes', id, product_id FROM public.traspasos_almacenes
    WHERE product_id IN (SELECT dup_id FROM dup_map);
ALTER TABLE public.respaldo_dup_compras_dic2026_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.respaldo_dup_compras_dic2026_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.respaldo_dup_compras_dic2026_refs ENABLE ROW LEVEL SECURITY;

-- 2) Costo y precios de la compra más reciente (la copia más nueva)
UPDATE public.products k
SET cost = n.cost, price1 = n.price1, price2 = n.price2, price3 = n.price3,
    price4 = n.price4, price5 = n.price5
FROM (
  SELECT DISTINCT ON (m.keep_id) m.keep_id, p.cost, p.price1, p.price2, p.price3, p.price4, p.price5
  FROM dup_map m JOIN public.products p ON p.id = m.dup_id
  ORDER BY m.keep_id, p.created_at DESC
) n
WHERE k.id = n.keep_id;

-- 3) Existencia general: la del original más la de sus copias; queda activo
UPDATE public.products k
SET stock = k.stock + s.extra, status = 'active'
FROM (
  SELECT m.keep_id, sum(p.stock) AS extra
  FROM dup_map m JOIN public.products p ON p.id = m.dup_id
  GROUP BY m.keep_id
) s
WHERE k.id = s.keep_id;

-- 4) Existencia por almacén: se suma la de las copias en el mismo almacén
INSERT INTO public.stock_almacenes (almacen_id, product_id, stock)
SELECT sa.almacen_id, m.keep_id, sum(sa.stock)
FROM public.stock_almacenes sa JOIN dup_map m ON m.dup_id = sa.product_id
GROUP BY sa.almacen_id, m.keep_id
ON CONFLICT (almacen_id, product_id)
  DO UPDATE SET stock = public.stock_almacenes.stock + EXCLUDED.stock;
DELETE FROM public.stock_almacenes WHERE product_id IN (SELECT dup_id FROM dup_map);

-- 5) Ventas, Kárdex, compras y traspasos pasan al original
UPDATE public.sale_items t SET product_id = m.keep_id FROM dup_map m WHERE t.product_id = m.dup_id;
UPDATE public.inventory_movements t SET product_id = m.keep_id FROM dup_map m WHERE t.product_id = m.dup_id;
UPDATE public.purchase_order_items t SET product_id = m.keep_id FROM dup_map m WHERE t.product_id = m.dup_id;
UPDATE public.traspasos_almacenes t SET product_id = m.keep_id FROM dup_map m WHERE t.product_id = m.dup_id;

-- 6) Borrar las copias (ya nada las usa)
DELETE FROM public.products WHERE id IN (SELECT dup_id FROM dup_map);

COMMIT;

-- Revisión: no debe quedar ningún producto con el mismo código y el mismo nombre.
SELECT code, lower(trim(name)) AS nombre, count(*) AS veces FROM public.products
GROUP BY 1, 2 HAVING count(*) > 1;
