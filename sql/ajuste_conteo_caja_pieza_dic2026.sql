-- Ajuste por conteo físico de caja y pieza (21 dic 2026).
--
-- Estas parejas ya estaban ligadas (sql/conversiones_caja_pieza*.sql) pero la
-- existencia de la caja y la de la pieza no cuadraba. Se pone la de la caja
-- según el conteo de la tienda y la pieza = cajas × lo que trae la caja, en el
-- total y en BODEGA (es el único almacén donde están). Mientras se corrige se
-- apagan los triggers de la liga para que una no mueva a la otra.
--
-- Conteo (en cajas): Zarzamora 0, Frambuesa 0, Blueberry mediano 17,
-- Blueberry jumbo 20, Miel con penca 10, Miel comercial 1 kg 3, Miel pura
-- 1 kg 3, Ciruela pasa 14, Uva pasa 6. Sin conteo, se toma la caja que ya
-- tienen: Hojas de guanábana, Pistache y Plátano costillón.
-- Cada cambio queda en el Kardex como ajuste "CONTEO-FISICO-21DIC-BODEGA".

begin;

-- null = se queda la caja que ya tiene.
create temporary table tmp_conteo (caja_code text, cajas numeric) on commit drop;
insert into tmp_conteo values
  ('GEN-00072', 0),     -- ZARZAMORA
  ('GEN-00061', 0),     -- FRAMBUESA (caja de 12 paquetes)
  ('GEN-00763', 17),    -- BLUEBERRY MEDIANO
  ('GEN-00086', 20),    -- BLUEBERRY JUMBO
  ('GEN-00074', 10),    -- MIEL C/ PENCA 1 KG
  ('GEN-00058', 3),     -- MIEL COMERCIAL 1KG
  ('GEN-00057', 3),     -- MIEL PURA 1KG
  ('GEN-00063', 14),    -- CIRUELA PASA SIN HUESO (caja de 10 kg)
  ('GEN-00062', 6),     -- UVA PASA JUMBO (caja de 10 kg)
  ('GEN-00054', null),  -- HOJAS DE GUANABANA (sin conteo)
  ('GEN-00075', null),  -- PISTACHE (sin conteo)
  ('GEN-00003', null);  -- PLATANO COSTILLON (sin conteo, caja de 20 kg)

-- Existencia nueva de cada producto: la caja y su pieza ligada.
create temporary table tmp_nuevo on commit drop as
select x.product_id, x.nuevo
from tmp_conteo t
join public.products l on l.code = t.caja_code
join public.product_conversions c on c.larger_product_id = l.id
cross join lateral (values
  (l.id, coalesce(t.cajas, l.stock)),
  (c.smaller_product_id, round(coalesce(t.cajas, l.stock) * c.factor, 3))
) as x(product_id, nuevo);

-- Revisiones: las 12 cajas ligadas, y los 24 productos solo en BODEGA.
do $$
declare
  v_parejas int;
  v_fuera int;
begin
  select count(*) / 2 into v_parejas from tmp_nuevo;
  if v_parejas <> 12 then
    raise exception 'Se esperaban 12 parejas ligadas y hay %', v_parejas;
  end if;
  select count(*) into v_fuera
  from tmp_nuevo n
  where (select count(*) from public.stock_almacenes s join public.almacenes a on a.id = s.almacen_id
          where s.product_id = n.product_id and a.nombre = 'BODEGA') <> 1
     or exists (select 1 from public.stock_almacenes s join public.almacenes a on a.id = s.almacen_id
                where s.product_id = n.product_id and a.nombre <> 'BODEGA' and s.stock <> 0);
  if v_fuera > 0 then
    raise exception '% productos no están solo en BODEGA; no se cambia nada', v_fuera;
  end if;
end $$;

-- Respaldo antes de cambiar.
create table if not exists public.respaldo_existencias_conteo_dic2026 as
select p.id as product_id, p.code, p.name, p.unit, p.stock,
       (select jsonb_agg(jsonb_build_object('almacen_id', s.almacen_id, 'stock', s.stock))
          from public.stock_almacenes s where s.product_id = p.id) as stock_almacenes,
       now() as respaldado_en
from public.products p
where p.id in (select product_id from tmp_nuevo);
alter table public.respaldo_existencias_conteo_dic2026 enable row level security;

-- Kardex: un ajuste por cada producto que cambia.
insert into public.inventory_movements (product_id, product_name, type, quantity, date, reference, user_name)
select p.id, p.name, 'ajuste', n.nuevo, (now() at time zone 'America/Mexico_City')::date,
       'CONTEO-FISICO-21DIC-BODEGA', 'Sistema (conteo físico)'
from tmp_nuevo n
join public.products p on p.id = n.product_id
where p.stock is distinct from n.nuevo;

alter table public.products disable trigger trg_sync_conversion_product_stock;
alter table public.stock_almacenes disable trigger trg_sync_conversion_warehouse_stock;

update public.products p set stock = n.nuevo
from tmp_nuevo n
where p.id = n.product_id and p.stock is distinct from n.nuevo;

update public.stock_almacenes s set stock = n.nuevo
from tmp_nuevo n, public.almacenes a
where s.product_id = n.product_id and s.almacen_id = a.id and a.nombre = 'BODEGA'
  and s.stock is distinct from n.nuevo;

alter table public.products enable trigger trg_sync_conversion_product_stock;
alter table public.stock_almacenes enable trigger trg_sync_conversion_warehouse_stock;

commit;
