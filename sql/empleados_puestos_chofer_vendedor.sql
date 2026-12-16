-- Puestos CHOFER y VENDEDOR en Empleados (diciembre 2026).
--
-- Ejecutar SOLO si al guardar un empleado con puesto CHOFER o VENDEDOR aparece un
-- error que mencione "check constraint". Si la tabla no limita los puestos, este
-- script no cambia nada.
BEGIN;

DO $$
DECLARE
  c record;
  habia_limite boolean := false;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.empleados'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%puesto%'
  LOOP
    EXECUTE format('ALTER TABLE public.empleados DROP CONSTRAINT %I', c.conname);
    habia_limite := true;
  END LOOP;

  IF habia_limite THEN
    ALTER TABLE public.empleados
      ADD CONSTRAINT empleados_puesto_check CHECK (
        puesto IS NULL OR puesto IN (
          'AUXILIAR ADMINISTRATIVO', 'AUXILIAR PRODUCCION', 'CHOFER', 'DIRECTOR', 'GERENTE',
          'JEFE DE DEPARTAMENTO', 'OPERADOR', 'SUPERVISOR', 'VENDEDOR'
        )
      );
  END IF;
END $$;

COMMIT;
