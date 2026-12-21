-- Caja y pieza, segunda parte (diciembre 2026): los productos que tenían duda,
-- ya confirmados por la tienda. Usa la tabla y los triggers de
-- sql/conversiones_caja_pieza.sql (córrelo antes).
--
-- Lo que confirmaron:
--   Miel de 1 kg (con penca, comercial y pura): la caja trae 12 piezas.
--   Frambuesa Driscoll: la caja trae 12; se vende por caja y por pieza.
--   Plátano costillón: la caja trae 20 kg.
--   Plátano macho: se vende por kilo; no se liga.
--   Blueberry Driscoll: está repetido; se deja una caja y una pieza (caja de 12)
--     y se desactivan los demás. Ninguno se ha vendido ni comprado nunca y los
--     tres son iguales: se deja el primero que se dio de alta.
--   Frambuesa: se deja la caja que sí se ha vendido; la caja trae 12 paquetes.
--
-- No cambia existencias, precios ni ventas: solo liga y desactiva.

begin;

create temporary table tmp_conversiones2 (larger_code text, smaller_code text, factor numeric) on commit drop;
insert into tmp_conversiones2 values
  ('GEN-00074', 'GEN-00025', 12),  -- MIEL C/ PENCA IKG /12: caja = 12 piezas
  ('GEN-00058', 'GEN-00015', 12),  -- MIEL COMERCIAL 1KG/12PZ: caja = 12 piezas
  ('GEN-00057', 'GEN-00014', 12),  -- MIEL PURA 1KG/12PZ: caja = 12 piezas
  ('GEN-00626', 'GEN-00691', 12),  -- FRAMBUESA DRISCOLL CJA/4PZ: caja = 12 piezas
  ('GEN-00003', 'GEN-00004', 20),  -- PLATANO COSTILLON: caja = 20 kg
  ('GEN-00401', 'GEN-00402', 12),  -- BLUEBERRY DRISCOLL: caja = 12 piezas
  ('GEN-00061', 'GEN-00024', 12);  -- FRAMBUESA: caja = 12 paquetes

-- Repetidos que se desactivan (no se borran: siguen en reportes y ventas viejas).
create temporary table tmp_desactivar (code text) on commit drop;
insert into tmp_desactivar values
  ('GEN-00408'), ('WP1675'),               -- BLUEBERRY DRISCOLL caja (repetidas)
  ('GEN-00409'), ('GEN-01227'),            -- BLUEBERRY DRISCOLL pieza (repetidas)
  ('GEN-00106'),                           -- BLUEBERRY DRISCOLL paquete
  ('WP2315');                              -- FRAMBUESA caja (repetida, sin ventas)

-- Respaldo de los productos que se tocan: existencia, estado y por almacén.
create table if not exists public.respaldo_productos_conversiones2_dic2026 as
select p.id as product_id, p.code, p.name, p.unit, p.stock, p.status,
       (select jsonb_agg(jsonb_build_object('almacen_id', s.almacen_id, 'stock', s.stock))
          from public.stock_almacenes s where s.product_id = p.id) as stock_almacenes,
       now() as respaldado_en
from public.products p
where p.code in (select larger_code from tmp_conversiones2
                 union select smaller_code from tmp_conversiones2
                 union select code from tmp_desactivar);
alter table public.respaldo_productos_conversiones2_dic2026 enable row level security;

-- Cada código debe ser exactamente un producto; si no, no se aplica nada.
do $$
declare
  v_mal int;
begin
  select count(*) into v_mal
  from (select larger_code as code from tmp_conversiones2
        union all select smaller_code from tmp_conversiones2
        union all select code from tmp_desactivar) c
  where (select count(*) from public.products p where p.code = c.code) <> 1;
  if v_mal > 0 then
    raise exception 'Hay % códigos que no son exactamente un producto', v_mal;
  end if;
end $$;

update public.products set status = 'disabled'
where code in (select code from tmp_desactivar);

insert into public.product_conversions (larger_product_id, smaller_product_id, factor)
select l.id, s.id, t.factor
from tmp_conversiones2 t
join public.products l on l.code = t.larger_code
join public.products s on s.code = t.smaller_code
on conflict do nothing;

commit;
