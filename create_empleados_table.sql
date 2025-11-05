-- Crear tabla EMPLEADOS para el sistema ERP DURAN
-- Ejecutar este script en el SQL Editor de Supabase Dashboard

CREATE TABLE IF NOT EXISTS empleados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre VARCHAR(100) NOT NULL,
  apellido_paterno VARCHAR(100) NOT NULL,
  apellido_materno VARCHAR(100),
  rfc VARCHAR(13),
  curp VARCHAR(18),
  empresa VARCHAR(100),
  telefono VARCHAR(20),
  usuario_asociado UUID,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Índices para mejorar el rendimiento
CREATE INDEX IF NOT EXISTS idx_empleados_nombre ON empleados(nombre);
CREATE INDEX IF NOT EXISTS idx_empleados_rfc ON empleados(rfc);

-- Comentario en la tabla
COMMENT ON TABLE empleados IS 'Tabla de empleados del sistema - usada para selección de choferes y vendedores en el POS';
