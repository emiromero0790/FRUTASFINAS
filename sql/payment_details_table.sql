-- Tabla para guardar información detallada de pagos
-- Esta tabla almacena todos los detalles extra cuando se usa anticipo, vale, crédito, transferencia, etc.

CREATE TABLE IF NOT EXISTS payment_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    
    -- Tipo de pago principal
    payment_type VARCHAR(50) NOT NULL, -- 'cash', 'transfer', 'credit', 'anticipo', 'vale', 'mixed'
    
    -- Información de Anticipo
    anticipo_folio VARCHAR(50),
    anticipo_monto_original DECIMAL(12,2),
    anticipo_monto_aplicado DECIMAL(12,2),
    anticipo_saldo_despues DECIMAL(12,2),
    
    -- Información de Vale de Devolución
    vale_folio VARCHAR(50),
    vale_monto_original DECIMAL(12,2),
    vale_monto_aplicado DECIMAL(12,2),
    vale_saldo_despues DECIMAL(12,2),
    
    -- Información de Crédito
    is_credit BOOLEAN DEFAULT FALSE,
    
    -- Información de Transferencia
    is_transfer BOOLEAN DEFAULT FALSE,
    banco_destino VARCHAR(100),
    cuenta_destino VARCHAR(50),
    tipo_cuenta VARCHAR(50),
    banco_emisor VARCHAR(100),
    
    -- Información de pago complementario (cuando vale/anticipo no cubre todo)
    complemento_method VARCHAR(50), -- 'cash', 'transfer', 'mixed'
    complemento_efectivo DECIMAL(12,2),
    complemento_transfer DECIMAL(12,2),
    efectivo_recibido DECIMAL(12,2),
    cambio DECIMAL(12,2),
    
    -- Información del pago mixto general
    monto_efectivo DECIMAL(12,2),
    monto_transferencia DECIMAL(12,2),
    
    -- Texto completo del ticket para reimpresión exacta
    ticket_payment_text TEXT,
    
    -- Metadatos
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by UUID REFERENCES auth.users(id)
);

-- Índice para búsqueda rápida por sale_id
CREATE INDEX IF NOT EXISTS idx_payment_details_sale_id ON payment_details(sale_id);

-- Comentarios
COMMENT ON TABLE payment_details IS 'Almacena información detallada de pagos para reimpresión de tickets';
COMMENT ON COLUMN payment_details.payment_type IS 'Tipo principal de pago: cash, transfer, credit, anticipo, vale, mixed';
COMMENT ON COLUMN payment_details.ticket_payment_text IS 'Texto completo de la sección de pago del ticket para reimpresión exacta';
