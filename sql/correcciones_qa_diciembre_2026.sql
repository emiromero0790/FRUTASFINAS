-- ============================================================
-- Correcciones de la revisión de diciembre de 2026
-- Ejecutar UNA vez en Supabase Studio > SQL Editor, ANTES de publicar.
-- Se puede volver a correr sin problema.
--
-- No borra ni modifica ventas, pagos, existencias ni movimientos:
-- solo agrega columnas, amplía una regla y ajusta la zona horaria.
-- ============================================================

BEGIN;

-- 1. Anticipos y abonos -------------------------------------------------
-- La regla de "tipo" no aceptaba 'ingreso' y por eso el registro de
-- anticipos era rechazado.
ALTER TABLE public.cash_movements DROP CONSTRAINT IF EXISTS cash_movements_tipo_check;
ALTER TABLE public.cash_movements
  ADD CONSTRAINT cash_movements_tipo_check CHECK (tipo IN (
    'caja_mayor', 'deposito_bancario', 'gasto', 'pago_proveedor',
    'prestamo', 'traspaso_caja', 'otros', 'ingreso', 'anticipo'
  ));

-- 2. Datos del pedido que se perdían al reabrirlo ------------------------
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS observations text DEFAULT '',
  ADD COLUMN IF NOT EXISTS driver text DEFAULT '',
  ADD COLUMN IF NOT EXISTS seller text DEFAULT '',
  ADD COLUMN IF NOT EXISTS route text DEFAULT '';

-- 3. Nivel de precio con el que se vendió cada producto ------------------
ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS price_level smallint;

-- 4. Qué productos incluye cada vale, para no devolver dos veces ----------
ALTER TABLE public.vales_devolucion
  ADD COLUMN IF NOT EXISTS productos jsonb;

-- 5. Motivo de la cancelación de una venta -------------------------------
ALTER TABLE public.deleted_sales
  ADD COLUMN IF NOT EXISTS deletion_reason text DEFAULT '';

-- 6. Fechas con hora de México -------------------------------------------
-- El servidor trabaja en hora UTC: después de las 6 pm guardaba el día
-- siguiente cuando la fecha la ponía la base de datos.
ALTER TABLE public.sales               ALTER COLUMN date             SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.payments            ALTER COLUMN date             SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.expenses            ALTER COLUMN date             SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.inventory_movements ALTER COLUMN date             SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.purchase_orders     ALTER COLUMN date             SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.bank_movements      ALTER COLUMN fecha            SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.cash_movements      ALTER COLUMN fecha            SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.traspasos_almacenes ALTER COLUMN fecha            SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.remisiones          ALTER COLUMN fecha            SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);
ALTER TABLE public.vales_devolucion    ALTER COLUMN fecha_expedicion SET DEFAULT ((now() AT TIME ZONE 'America/Mexico_City')::date);

-- Lo mismo para las ventas hechas sin internet, si esa función existe.
DO $$
BEGIN
  IF to_regprocedure('public.sync_offline_sale(jsonb,jsonb,jsonb)') IS NOT NULL THEN
    ALTER FUNCTION public.sync_offline_sale(jsonb, jsonb, jsonb) SET timezone = 'America/Mexico_City';
  END IF;
END $$;

COMMIT;

-- 7. Avisar a la API de Supabase que hay columnas nuevas -----------------
NOTIFY pgrst, 'reload schema';
