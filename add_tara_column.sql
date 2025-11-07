-- Agregar columna TARA a la tabla products
-- Ejecutar este script en el SQL Editor de Supabase

-- Agregar la columna tara (booleano)
ALTER TABLE products 
ADD COLUMN tara BOOLEAN DEFAULT FALSE;

-- Actualizar todos los productos existentes a 'NO' (false)
UPDATE products 
SET tara = FALSE 
WHERE tara IS NULL;

-- Opcional: Agregar un comentario descriptivo
COMMENT ON COLUMN products.tara IS 'Indica si el producto requiere tara';
