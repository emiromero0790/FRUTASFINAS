-- ============================================================
-- TABLA: deleted_sales
-- Propósito: Auditoría de ventas eliminadas o editadas desde
--            "Todos los pedidos" en el módulo POS.
-- Ejecutar en Supabase Studio > SQL Editor
-- ============================================================

CREATE TABLE IF NOT EXISTS deleted_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_sale_id uuid,
  client_id uuid,
  client_name text,
  date date,
  total decimal(10,2) DEFAULT 0,
  subtotal decimal(10,2) DEFAULT 0,
  discount_total decimal(10,2) DEFAULT 0,
  amount_paid decimal(10,2) DEFAULT 0,
  remaining_balance decimal(10,2) DEFAULT 0,
  amount_for_total decimal(10,2),
  status text,
  payment_method text,
  is_credit boolean DEFAULT false,
  is_invoice boolean DEFAULT false,
  is_quote boolean DEFAULT false,
  is_external boolean DEFAULT false,
  observations text DEFAULT '',
  driver text DEFAULT '',
  seller text DEFAULT '',
  route text DEFAULT '',
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz DEFAULT now(),
  deleted_by uuid,
  deletion_type text DEFAULT 'deleted' CHECK (deletion_type IN ('deleted', 'edited'))
);

ALTER TABLE deleted_sales ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage deleted sales"
  ON deleted_sales
  FOR ALL
  TO authenticated
  USING (true);

CREATE INDEX IF NOT EXISTS idx_deleted_sales_original_sale_id ON deleted_sales(original_sale_id);
CREATE INDEX IF NOT EXISTS idx_deleted_sales_created_by ON deleted_sales(created_by);
CREATE INDEX IF NOT EXISTS idx_deleted_sales_deleted_at ON deleted_sales(deleted_at);
CREATE INDEX IF NOT EXISTS idx_deleted_sales_deletion_type ON deleted_sales(deletion_type);
