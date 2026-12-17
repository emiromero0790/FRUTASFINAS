-- Cajas y tara en los artículos de venta (diciembre 2026).
--
-- Cuando un producto se agrega con tara, el POS guarda los kilos de tara y el
-- número de cajas del renglón. Con estas columnas, los pedidos guardados y las
-- reimpresiones conservan P.BRUTO, TARA y P.NETO. Mientras no se ejecute, el POS
-- vende normal, pero esos datos solo salen en el ticket del momento.
--
-- Ejecutar completo en Supabase → SQL Editor. Se puede ejecutar más de una vez.

ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS tara numeric(12,3) DEFAULT 0;
ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS cajas numeric(12,3) DEFAULT 0;

COMMENT ON COLUMN public.sale_items.tara IS 'Kilos de tara del renglón; el peso bruto es quantity + tara.';
COMMENT ON COLUMN public.sale_items.cajas IS 'Cajas del renglón capturadas con tara.';

-- Que la API vea las columnas nuevas de inmediato.
NOTIFY pgrst, 'reload schema';
