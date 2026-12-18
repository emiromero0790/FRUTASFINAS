-- Deshacer sql/unificar_duplicados_compras_dic2026.sql
-- Regresa productos, existencias por almacén y referencias a como estaban según
-- las tablas respaldo_dup_compras_dic2026_*. Úsalo solo poco después de unir:
-- lo que se haya vendido o comprado de esos productos después se perdería en
-- la existencia.

BEGIN;

-- 1) Volver a crear las copias que se borraron
INSERT INTO public.products
SELECT id, name, code, line, subline, unit, stock, cost, status, created_at, updated_at,
       price1, price2, price3, price4, price5, tara
FROM public.respaldo_dup_compras_dic2026_productos r
WHERE NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = r.id);

-- 2) Regresar existencia, costo, precios y estatus de los originales
UPDATE public.products p
SET stock = r.stock, cost = r.cost, status = r.status,
    price1 = r.price1, price2 = r.price2, price3 = r.price3, price4 = r.price4, price5 = r.price5
FROM public.respaldo_dup_compras_dic2026_productos r
WHERE p.id = r.id;

-- 3) Existencia por almacén como estaba
DELETE FROM public.stock_almacenes
WHERE product_id IN (SELECT id FROM public.respaldo_dup_compras_dic2026_productos);
INSERT INTO public.stock_almacenes (id, almacen_id, product_id, stock, created_at, updated_at)
SELECT id, almacen_id, product_id, stock, created_at, updated_at
FROM public.respaldo_dup_compras_dic2026_stock;

-- 4) Ventas, Kárdex, compras y traspasos regresan a la copia
UPDATE public.sale_items t SET product_id = r.product_id
FROM public.respaldo_dup_compras_dic2026_refs r WHERE r.tabla = 'sale_items' AND t.id = r.id;
UPDATE public.inventory_movements t SET product_id = r.product_id
FROM public.respaldo_dup_compras_dic2026_refs r WHERE r.tabla = 'inventory_movements' AND t.id = r.id;
UPDATE public.purchase_order_items t SET product_id = r.product_id
FROM public.respaldo_dup_compras_dic2026_refs r WHERE r.tabla = 'purchase_order_items' AND t.id = r.id;
UPDATE public.traspasos_almacenes t SET product_id = r.product_id
FROM public.respaldo_dup_compras_dic2026_refs r WHERE r.tabla = 'traspasos_almacenes' AND t.id = r.id;

COMMIT;
