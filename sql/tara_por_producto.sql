-- Tara por producto (POS)
-- Deja "con tara" SOLO los productos de la lista productos_con_tara.xlsx
-- (119 nombres) y "sin tara" todos los demás.
--   * Con tara: el POS abre la pantalla de tara para escoger el número de tara.
--   * Sin tara: el POS abre la pantalla ya con SIN TARA, los kilos de CANTIDAD
--     en el peso y el cursor en Cantidad de Cajas (1, o lo que se escriba).
-- Los productos se buscan por nombre (sin importar mayúsculas, acentos ni
-- espacios de más). Correr una vez en el SQL Editor de Supabase.
-- Al final muestra cuántos quedaron con y sin tara, y los nombres del Excel
-- que no se encontraron (esos se marcan a mano en el ERP, en el producto).

-- 1) Respaldo de cómo están hoy (para deshacer, ver el final)
CREATE TABLE IF NOT EXISTS public.respaldo_tara_productos_dic2026 AS
  SELECT id, tara, now() AS respaldado_en FROM public.products;
ALTER TABLE public.respaldo_tara_productos_dic2026 ENABLE ROW LEVEL SECURITY;

-- 2) Lista del Excel
DROP TABLE IF EXISTS pg_temp.lista_con_tara;
CREATE TEMP TABLE lista_con_tara (nombre text);
INSERT INTO lista_con_tara (nombre) VALUES
  ('AJO'),
  ('AJO CAJA BLANCA PERUANO'),
  ('AJO DON PRIMO'),
  ('AJO MONDRAGON'),
  ('AJO PEREZ'),
  ('AJO SAN JUAN'),
  ('AJOS RAICES'),
  ('ALFAJOR'),
  ('ALMENDRA CARMEL'),
  ('BLUEBERRY DRISCOLL'),
  ('BLUEBERRY GRANDE'),
  ('BLUEBERRY GRANEL'),
  ('BLUEBERRY X BURBUJA CHICA'),
  ('CAJAS DOMINICO'),
  ('CALABAZA BRUJITA GRANEL'),
  ('CALABAZA MINI BRUJITA'),
  ('CALAVERITA AZUCAR'),
  ('CAMOTE YUCA'),
  ('CARAMBOLO'),
  ('CHAROLA ROLLITO RELLENO COCO'),
  ('CHICHARO CHINO'),
  ('CHILE MOLIDO PIQUIN'),
  ('CHIRIMOYA GR'),
  ('COCADA CHAROLA PZA'),
  ('COCADA PZ'),
  ('COL DE BRUSELAS'),
  ('CUBRE BOCAS KN95'),
  ('DELICIA GRANEL CANICA'),
  ('DURAZNO CRIOLLO EXTRA'),
  ('DURAZNO CRIOLLO PLASTICO EXTRA'),
  ('DURAZNO CRIOLLO PLASTICO PRIMERA'),
  ('DURAZNO CRIOLLO PRIMERA'),
  ('DURAZNO CRIOLLO SEGUNDA'),
  ('ESPARRAGO (MANOJO)'),
  ('ESPARRAGO MORADO'),
  ('ESPINACA POPEYE'),
  ('FLETE'),
  ('FRAMBUESA GRANEL'),
  ('FRAMBUESA X BURBUJA'),
  ('FRESA GRANEL'),
  ('FRUTA SECA MANZANA'),
  ('FRUTA SECA SURTIDA'),
  ('GELATINA'),
  ('GERMINADO CHICO'),
  ('GOLDEN BERRY BURBUJA'),
  ('GRANADA COLOMBIANA KGR'),
  ('GRANADA ROJA'),
  ('GRANOLA GR MIX FINO'),
  ('GUANABANA'),
  ('GUAYA-COCO LADRILLO'),
  ('HIGO KG'),
  ('JITOMATE HEYRLOM'),
  ('KG MAMEY MERIDA'),
  ('LICHI'),
  ('LIMA'),
  ('LULO'),
  ('MAMEY'),
  ('MAMEY ESPECIAL CAJA DE PLASTICO'),
  ('MAMEY MERIDA'),
  ('MANDARINA FARCHY'),
  ('MANDARINA GRANDE GRANEL'),
  ('MANDARINA GRANDE X KILO'),
  ('MANDARINA MINI GRANEL'),
  ('MANDARINA TANGERINA'),
  ('MANDARINA ZARZUMA'),
  ('MANGO BOLA MADURO MADERA'),
  ('MANGO BOLA MADURO DE ARBOL'),
  ('MANGO BOLA PLASTICO'),
  ('MANGO HEIDEN'),
  ('MANGO KENT PLASTICO'),
  ('MANGO KEY'),
  ('MANZ. DELICIA CANICA'),
  ('MANZ. DELICIA GRANEL'),
  ('MANZ. GALA 88 KENKS BROS'),
  ('MANZ. GALA GR CANICA'),
  ('MANZ. GALA GRANEL'),
  ('MANZ. GOLDEN CANICA'),
  ('MANZ. GOLDEN GRAN.'),
  ('MEMBRILLO'),
  ('MIEL DE ABEJA ORGANICA 600 GR'),
  ('NARANJA JUGO'),
  ('NARANJA SIN SEMILLA'),
  ('NUEZ PEDAZO'),
  ('PEPINILLO'),
  ('PERSIMO DIAMANTE NACIONAL'),
  ('PERSIMO REDONDO'),
  ('PINATA FIGURA CHICA PIEZA'),
  ('PINATA PAYASO'),
  ('PITAHAYA AMARILLA'),
  ('PITAHAYA BLANCA'),
  ('PITAHAYA ROJA CJA MADERA'),
  ('PITAHAYA ROJA PLASTICO'),
  ('PIÑON'),
  ('PLATANO COSTILLON KG'),
  ('PLATANO DOMINICO'),
  ('PLATANO DORADO'),
  ('PLATANO MACHO'),
  ('PLATANO MACHO KG'),
  ('PLATANO MANZANO'),
  ('PLATANO MORADO'),
  ('PZA ROLLITO RELLENO'),
  ('RABANO SANDIA'),
  ('RAMBUTAN CAJA GRANDE'),
  ('RAMBUTAN X KILO'),
  ('ROLLITO COCO LETY'),
  ('SALDO'),
  ('TAMARINDO CAJA CAFE'),
  ('TAMARINDO PLUS CAJA BLANCA'),
  ('TAMARINDO SELECTO'),
  ('TORONJA GR'),
  ('UVA FLAME GRANEL'),
  ('UVA FLAME KG'),
  ('UVA GLOBO GRANEL'),
  ('UVA NEGRA GRANEL'),
  ('UVA PERLETTE GRANEL'),
  ('UVA SUPERIOR GRANEL GRANDE PLAST'),
  ('UVA SUPERIOR MALINCHITA'),
  ('UVA SUPERIOR ZACATECAS'),
  ('UVA SWEET CELEBRATION GRANEL');

-- 3) Con tara solo los de la lista; todos los demás sin tara
UPDATE public.products p
SET tara = EXISTS (
  SELECT 1 FROM lista_con_tara l
  WHERE upper(translate(regexp_replace(btrim(l.nombre), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN')) = upper(translate(regexp_replace(btrim(p.name), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN'))
)
WHERE p.tara IS DISTINCT FROM EXISTS (
  SELECT 1 FROM lista_con_tara l
  WHERE upper(translate(regexp_replace(btrim(l.nombre), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN')) = upper(translate(regexp_replace(btrim(p.name), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN'))
);

-- 4) Resultado
SELECT 'Productos con tara' AS dato, count(*)::text AS valor FROM public.products WHERE tara IS TRUE
UNION ALL
SELECT 'Productos sin tara', count(*)::text FROM public.products WHERE tara IS NOT TRUE
UNION ALL
SELECT 'No encontrado en productos: ' || l.nombre, '' FROM lista_con_tara l
WHERE NOT EXISTS (
  SELECT 1 FROM public.products p
  WHERE upper(translate(regexp_replace(btrim(p.name), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN')) = upper(translate(regexp_replace(btrim(l.nombre), '\s+', ' ', 'g'), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN'))
);

-- Para deshacer (dejar la tara como estaba antes de correr esto):
-- UPDATE public.products p SET tara = r.tara
-- FROM public.respaldo_tara_productos_dic2026 r WHERE r.id = p.id;
