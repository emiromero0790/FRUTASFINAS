-- Un solo inventario para la caja y la pieza (diciembre 2026).
--
-- La caja y la pieza siguen siendo dos productos, cada uno con sus 5 precios,
-- pero quedan ligados: "1 caja = N piezas". Cuando la existencia de uno cambia
-- (venta, compra, devolución, traspaso, ajuste), la del otro cambia en la misma
-- proporción, en el total (products.stock) y en cada almacén (stock_almacenes):
--   comprar 1 caja de 12  -> caja +1, pieza +12
--   vender 1 pieza        -> pieza -1, caja -1/12
-- El ajuste se calcula con el total y no sumando pedacitos: vender 12 piezas
-- una por una baja exactamente 1 caja (sin restos de decimales).
--
-- Las existencias de hoy NO se tocan: si hoy no cuadran, siguen igual de
-- descuadradas hasta que se decida con cuál empezar (o se haga conteo físico).
--
-- Partes:
--   1. Respaldo de las existencias de los productos que se ligan.
--   2. Tabla product_conversions (con RLS).
--   3. Funciones y triggers que mueven la existencia del producto ligado.
--   4. Los 34 productos de la revisión del Excel que no tienen dudas.
-- Para deshacer: sql/conversiones_caja_pieza_deshacer.sql

begin;

-- 2. Tabla de equivalencias: 1 larger_product_id = factor smaller_product_id.
create table if not exists public.product_conversions (
  id uuid primary key default gen_random_uuid(),
  larger_product_id uuid not null references public.products(id) on delete cascade,
  smaller_product_id uuid not null references public.products(id) on delete cascade,
  factor numeric(12,4) not null check (factor > 0),
  created_at timestamptz not null default now(),
  constraint product_conversions_distintos check (larger_product_id <> smaller_product_id),
  constraint product_conversions_larger_unico unique (larger_product_id),
  constraint product_conversions_smaller_unico unique (smaller_product_id)
);

comment on table public.product_conversions is
  'Caja y pieza con un solo inventario: 1 larger_product_id = factor smaller_product_id.';

alter table public.product_conversions enable row level security;

drop policy if exists "Users can read product_conversions" on public.product_conversions;
create policy "Users can read product_conversions" on public.product_conversions
  for select to authenticated using (true);

drop policy if exists "Users can manage product_conversions" on public.product_conversions;
create policy "Users can manage product_conversions" on public.product_conversions
  for all to authenticated using (true) with check (true);

-- Un producto solo puede estar en una pareja (como caja o como pieza).
create or replace function public.product_conversions_check_unique()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1 from public.product_conversions c
    where c.id <> new.id
      and (c.larger_product_id in (new.larger_product_id, new.smaller_product_id)
        or c.smaller_product_id in (new.larger_product_id, new.smaller_product_id))
  ) then
    raise exception 'El producto ya está ligado con otro (solo puede estar en una pareja caja/pieza)';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_product_conversions_check_unique on public.product_conversions;
create trigger trg_product_conversions_check_unique
  before insert or update on public.product_conversions
  for each row execute function public.product_conversions_check_unique();

-- 3a. Pareja de un producto y cuántas unidades del otro equivalen a una suya.
create or replace function public.product_conversion_partner(p_product_id uuid,
  out partner_id uuid, out per_unit numeric)
language sql
stable
set search_path = public
as $$
  select case when c.larger_product_id = p_product_id then c.smaller_product_id else c.larger_product_id end,
         case when c.larger_product_id = p_product_id then c.factor else 1 / c.factor end
  from public.product_conversions c
  where c.larger_product_id = p_product_id or c.smaller_product_id = p_product_id
  limit 1
$$;

-- Cuánto debe cambiar el producto ligado: se convierten el antes y el después
-- (redondeados a 3 decimales como la columna) y se restan; así los cambios
-- suman exacto aunque se hagan de uno en uno.
create or replace function public.product_conversion_delta(p_old numeric, p_new numeric, p_per_unit numeric)
returns numeric
language sql
immutable
as $$
  select round(coalesce(p_new, 0) * p_per_unit, 3) - round(coalesce(p_old, 0) * p_per_unit, 3)
$$;

-- 3b. Existencia total (products.stock).
create or replace function public.sync_conversion_product_stock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_partner uuid;
  v_per_unit numeric;
  v_delta numeric;
begin
  -- El cambio que hace este mismo trigger en el producto ligado no se regresa.
  if pg_trigger_depth() > 1 then
    return null;
  end if;

  select partner_id, per_unit into v_partner, v_per_unit
  from public.product_conversion_partner(new.id);
  if v_partner is null then
    return null;
  end if;

  v_delta := public.product_conversion_delta(old.stock, new.stock, v_per_unit);
  if v_delta <> 0 then
    update public.products set stock = coalesce(stock, 0) + v_delta where id = v_partner;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_conversion_product_stock on public.products;
create trigger trg_sync_conversion_product_stock
  after update of stock on public.products
  for each row
  when (old.stock is distinct from new.stock)
  execute function public.sync_conversion_product_stock();

-- 3c. Existencia por almacén (stock_almacenes). Al borrar el renglón de un
-- almacén (la app lo borra cuando queda en 0) cuenta como bajar a 0; al
-- crearlo, como subir desde 0.
create or replace function public.sync_conversion_warehouse_stock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_product uuid;
  v_almacen uuid;
  v_old numeric := 0;
  v_new numeric := 0;
  v_partner uuid;
  v_per_unit numeric;
  v_delta numeric;
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_product := old.product_id;
    v_almacen := old.almacen_id;
    v_old := old.stock;
  elsif tg_op = 'INSERT' then
    v_product := new.product_id;
    v_almacen := new.almacen_id;
    v_new := new.stock;
  else
    v_product := new.product_id;
    v_almacen := new.almacen_id;
    v_old := old.stock;
    v_new := new.stock;
  end if;

  select partner_id, per_unit into v_partner, v_per_unit
  from public.product_conversion_partner(v_product);
  if v_partner is null then
    return null;
  end if;

  v_delta := public.product_conversion_delta(v_old, v_new, v_per_unit);
  if v_delta <> 0 then
    insert into public.stock_almacenes (almacen_id, product_id, stock)
    values (v_almacen, v_partner, v_delta)
    on conflict (almacen_id, product_id)
    do update set stock = coalesce(public.stock_almacenes.stock, 0) + excluded.stock;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_conversion_warehouse_stock on public.stock_almacenes;
create trigger trg_sync_conversion_warehouse_stock
  after insert or delete or update of stock on public.stock_almacenes
  for each row
  execute function public.sync_conversion_warehouse_stock();

-- 4. Las parejas (por código): grande, chico, cuántos chicos trae el grande.
-- Quedan fuera, hasta que se confirmen: BLUEBERRY DRISCOLL y FRAMBUESA
-- (productos repetidos), FRAMBUESA DRISCOLL CJA/4PZ (4 o 12), MIEL C/ PENCA,
-- MIEL COMERCIAL 1KG y MIEL PURA 1KG (12 o 20), PLATANO COSTILLON (1000 kg)
-- y PLATANO MACHO (no tiene producto en kilo).
create temporary table tmp_conversiones (larger_code text, smaller_code text, factor numeric) on commit drop;
insert into tmp_conversiones values
  ('GEN-00104', 'GEN-00067', 10),  -- ALMENDRA CARMEL: caja = 10 kg
  ('GEN-00403', 'GEN-00404', 20),  -- ATE DE MEMBRILLO
  ('GEN-00097', 'GEN-00048', 12),  -- BLUEBERRY DRISCOLL.
  ('GEN-00605', 'GEN-00416', 12),  -- BLUEBERRY GRANDE (el Excel lo traía al revés)
  ('GEN-00410', 'GEN-00768', 12),  -- BLUEBERRY JJ DRISCOLLS DOBLE JUMBO
  ('GEN-00086', 'GEN-00045', 12),  -- BLUEBERRY JUMBO
  ('GEN-00763', 'GEN-00719', 12),  -- BLUEBERRY MEDIANO
  ('GEN-00707', 'GEN-00708', 12),  -- BLUEBERRY MEDIANO 312 GR
  ('GEN-00795', 'GEN-00796', 10),  -- CIRUELA PASA C/H: caja = 10 kg
  ('GEN-00063', 'GEN-00032', 10),  -- CIRUELA PASA SIN HUESO: caja = 10 kg
  ('GEN-00620', 'GEN-00621', 11),  -- ESPARRAGO BLANCO
  ('GEN-00622', 'GEN-00105', 11),  -- ESPARRAGO MORADO
  ('GEN-00630', 'GEN-00624', 11),  -- ESPARRAGOS: caja = 11 paquetes
  ('GEN-00049', 'GEN-00013', 10),  -- FRASCO UVA PASA JUMBO SUNVIEW: caja = 10 kg
  ('GEN-00060', 'GEN-00038', 6),   -- GELATINA
  ('GEN-00054', 'GEN-00017', 10),  -- HOJAS DE GUANABANA: caja = 10 paquetes
  ('GEN-00083', 'GEN-00042', 10),  -- JAMAICA: caja = 10 paquetes
  ('GEN-00676', 'GEN-00677', 30),  -- MAMEY ESPECIAL CAJA DE PLASTICO: caja = 30 kg
  ('GEN-00008', 'GEN-00006', 30),  -- MAMEY MERIDA: caja = 30 kg
  ('WP843',     'GEN-01238', 60),  -- MIEL COMERCIAL 350GR/12PZ
  ('WP839',     'GEN-01239', 24),  -- MIEL COMERCIAL 700GR/12PZ
  ('GEN-00218', 'GEN-00221', 12),  -- MIEL DE ABEJA ORGANICA CAJA
  ('GEN-00052', 'GEN-00009', 60),  -- MIEL PURA 350GR/60PZ
  ('GEN-00073', 'GEN-00019', 24),  -- MIEL PURA 500 GR/30PZ
  ('GEN-00066', 'GEN-00018', 24),  -- MIEL PURA 700GR/12PZ
  ('GEN-00285', 'GEN-00284', 7),   -- PAQUETE CAPULIN: paquete = 7 piezas
  ('GEN-00075', 'GEN-00039', 10),  -- PISTACHE: caja = 10 paquetes
  ('GEN-00183', 'GEN-00182', 14),  -- RAMBUTAN: caja = 14 kg
  ('GEN-00327', 'GEN-01093', 10),  -- UVA PASA ANJARY: caja = 10 kg
  ('GEN-00062', 'GEN-00029', 10),  -- UVA PASA JUMBO: caja = 10 kg
  ('GEN-01094', 'GEN-00371', 12),  -- UVA PASA JUMBO SUNVIEW
  ('GEN-00343', 'GEN-01095', 10),  -- UVA PASA PAGANO: caja = 10 kg
  ('GEN-00344', 'GEN-01096', 10),  -- UVA PASA UNION: caja = 10 kg
  ('GEN-00072', 'GEN-00034', 12);  -- ZARZAMORA

-- 1. Respaldo (antes de ligar): existencia total y por almacén de los 68 productos.
create table if not exists public.respaldo_existencias_conversiones_dic2026 as
select p.id as product_id, p.code, p.name, p.unit, p.stock,
       (select jsonb_agg(jsonb_build_object('almacen_id', s.almacen_id, 'stock', s.stock))
          from public.stock_almacenes s where s.product_id = p.id) as stock_almacenes,
       now() as respaldado_en
from public.products p
where p.code in (select larger_code from tmp_conversiones union select smaller_code from tmp_conversiones);
alter table public.respaldo_existencias_conversiones_dic2026 enable row level security;

-- Cada código debe ser exactamente un producto; si no, no se aplica nada.
do $$
declare
  v_faltan int;
begin
  select count(*) into v_faltan
  from tmp_conversiones t
  where (select count(*) from public.products where code = t.larger_code) <> 1
     or (select count(*) from public.products where code = t.smaller_code) <> 1;
  if v_faltan > 0 then
    raise exception 'Hay % parejas con un código que no es exactamente un producto', v_faltan;
  end if;
end $$;

insert into public.product_conversions (larger_product_id, smaller_product_id, factor)
select l.id, s.id, t.factor
from tmp_conversiones t
join public.products l on l.code = t.larger_code
join public.products s on s.code = t.smaller_code
on conflict do nothing;

commit;
