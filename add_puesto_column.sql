-- Agregar columna PUESTO a la tabla empleados
-- Ejecutar este script en el SQL Editor de Supabase

-- Agregar la columna puesto
ALTER TABLE empleados 
ADD COLUMN puesto VARCHAR(50);

-- Opcional: Agregar un comentario descriptivo
COMMENT ON COLUMN empleados.puesto IS 'Puesto del empleado en la empresa';

-- Opcional: Actualizar empleados existentes con un puesto por defecto
UPDATE empleados 
SET puesto = 'OPERADOR' 
WHERE puesto IS NULL;
