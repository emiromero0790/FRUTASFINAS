-- ============================================================
-- Agrega columna caja_id a sales y deleted_sales
-- Ejecutar en Supabase Studio > SQL Editor
-- ============================================================

-- 1. Agregar caja_id a la tabla sales
ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS caja_id uuid REFERENCES cash_registers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_caja_id ON sales(caja_id);

-- 2. Agregar caja_id a la tabla deleted_sales
ALTER TABLE deleted_sales
  ADD COLUMN IF NOT EXISTS caja_id uuid REFERENCES cash_registers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_deleted_sales_caja_id ON deleted_sales(caja_id);
