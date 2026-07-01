-- Add estatus column to cash_movements for soft-delete (cancelados tab)
-- Run this in Supabase Studio > SQL Editor

ALTER TABLE cash_movements
  ADD COLUMN IF NOT EXISTS estatus BOOLEAN DEFAULT TRUE;

-- Backfill existing rows to active (true)
UPDATE cash_movements SET estatus = TRUE WHERE estatus IS NULL;
