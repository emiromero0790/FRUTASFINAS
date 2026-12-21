-- Deshace sql/conversiones_caja_pieza.sql: la caja y la pieza vuelven a tener
-- cada una su existencia sin moverse juntas. No regresa las existencias al
-- respaldo (eso borraría las ventas y compras hechas después); si hace falta,
-- están en respaldo_existencias_conversiones_dic2026.

begin;

drop trigger if exists trg_sync_conversion_product_stock on public.products;
drop trigger if exists trg_sync_conversion_warehouse_stock on public.stock_almacenes;
drop function if exists public.sync_conversion_product_stock();
drop function if exists public.sync_conversion_warehouse_stock();
drop function if exists public.product_conversion_delta(numeric, numeric, numeric);
drop function if exists public.product_conversion_partner(uuid);
drop table if exists public.product_conversions;
drop function if exists public.product_conversions_check_unique();

commit;
