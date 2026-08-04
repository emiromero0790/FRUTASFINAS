-- RPC para sincronizar ventas offline
-- IMPORTANTE: Ejecutar este script en la consola SQL de Supabase

-- Función para sincronizar una venta offline de forma atómica
CREATE OR REPLACE FUNCTION sync_offline_sale(
  sale_data JSONB,
  sale_items JSONB,
  warehouse_dist JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  new_sale_id UUID;
  item JSONB;
  item_warehouse_dist JSONB;
  dist_entry JSONB;
  current_stock DECIMAL;
  new_stock DECIMAL;
  result JSONB;
  resolved_warehouse_id UUID;
  bodega_id UUID;
  is_credit BOOLEAN;
  sale_total DECIMAL;
BEGIN
  -- Obtener el ID del almacén BODEGA para resolver 'BODEGA_OFFLINE'
  SELECT id INTO bodega_id FROM almacenes WHERE nombre = 'BODEGA' AND activo = true LIMIT 1;

  -- Verificar si la venta ya existe (por UUID)
  IF EXISTS (SELECT 1 FROM sales WHERE id = (sale_data->>'id')::UUID) THEN
    RETURN jsonb_build_object(
      'success', true,
      'message', 'Venta ya sincronizada previamente',
      'sale_id', sale_data->>'id',
      'already_exists', true
    );
  END IF;

  -- Determinar si es venta a crédito
  is_credit := COALESCE(sale_data->>'payment_method', 'cash') = 'credit';
  sale_total := (sale_data->>'total')::DECIMAL;

  -- Insertar la venta
  -- Para crédito: amount_paid = 0, remaining_balance = total, status = 'pending'
  -- Para otros:   amount_paid = total, remaining_balance = 0, status según sale_data
  INSERT INTO sales (
    id,
    client_id,
    client_name,
    date,
    total,
    amount_paid,
    remaining_balance,
    status,
    payment_method,
    created_by,
    created_at
  ) VALUES (
    (sale_data->>'id')::UUID,
    NULLIF(sale_data->>'client_id', '')::UUID,
    COALESCE(sale_data->>'client_name', 'Cliente General'),
    COALESCE((sale_data->>'created_at')::TIMESTAMPTZ, NOW())::DATE,
    sale_total,
    CASE WHEN is_credit THEN 0 ELSE sale_total END,
    CASE WHEN is_credit THEN sale_total ELSE 0 END,
    CASE WHEN is_credit THEN 'pending' ELSE COALESCE(sale_data->>'status', 'paid') END,
    COALESCE(sale_data->>'payment_method', 'cash'),
    NULLIF(sale_data->>'user_id', '')::UUID,
    COALESCE((sale_data->>'created_at')::TIMESTAMPTZ, NOW())
  )
  RETURNING id INTO new_sale_id;

  -- Insertar los items de la venta y actualizar stock
  FOR item IN SELECT * FROM jsonb_array_elements(sale_items)
  LOOP
    -- Insertar item
    INSERT INTO sale_items (
      sale_id,
      product_id,
      product_name,
      quantity,
      price,
      total
    ) VALUES (
      new_sale_id,
      (item->>'product_id')::UUID,
      item->>'product_name',
      (item->>'quantity')::DECIMAL,
      (item->>'unit_price')::DECIMAL,
      (item->>'total')::DECIMAL
    );

    -- Obtener distribución de almacén para este producto
    item_warehouse_dist := warehouse_dist->(item->>'product_id');

    IF item_warehouse_dist IS NOT NULL AND jsonb_array_length(item_warehouse_dist) > 0 THEN
      -- Actualizar stock por almacén
      FOR dist_entry IN SELECT * FROM jsonb_array_elements(item_warehouse_dist)
      LOOP
        -- Resolver warehouse_id: si es 'BODEGA_OFFLINE', usar el ID real de BODEGA
        IF dist_entry->>'warehouse_id' = 'BODEGA_OFFLINE' THEN
          resolved_warehouse_id := bodega_id;
        ELSE
          -- Intentar parsear como UUID, si falla usar bodega_id como fallback
          BEGIN
            resolved_warehouse_id := (dist_entry->>'warehouse_id')::UUID;
          EXCEPTION WHEN invalid_text_representation THEN
            resolved_warehouse_id := bodega_id;
          END;
        END IF;
        
        -- Skip if no valid warehouse found
        IF resolved_warehouse_id IS NULL THEN
          CONTINUE;
        END IF;
        
        -- Actualizar stock en stock_almacenes
        UPDATE stock_almacenes
        SET stock = GREATEST(0, stock - (dist_entry->>'quantity')::DECIMAL)
        WHERE almacen_id = resolved_warehouse_id
          AND product_id = (item->>'product_id')::UUID;

        -- Si no existe el registro, crearlo
        IF NOT FOUND THEN
          INSERT INTO stock_almacenes (almacen_id, product_id, stock)
          VALUES (
            resolved_warehouse_id,
            (item->>'product_id')::UUID,
            0
          )
          ON CONFLICT (almacen_id, product_id) DO NOTHING;
        END IF;

        -- Crear movimiento de inventario
        INSERT INTO inventory_movements (
          product_id,
          product_name,
          type,
          quantity,
          date,
          reference,
          user_name,
          created_by
        ) VALUES (
          (item->>'product_id')::UUID,
          item->>'product_name',
          'salida',
          (dist_entry->>'quantity')::DECIMAL,
          NOW()::DATE,
          'POS-OFFLINE-SYNC-' || new_sale_id::TEXT,
          COALESCE(sale_data->>'user_name', 'Sistema'),
          NULLIF(sale_data->>'user_id', '')::UUID
        );
      END LOOP;

      -- Actualizar stock general del producto
      SELECT stock INTO current_stock FROM products WHERE id = (item->>'product_id')::UUID;
      new_stock := GREATEST(0, COALESCE(current_stock, 0) - (item->>'quantity')::DECIMAL);
      
      UPDATE products
      SET stock = new_stock
      WHERE id = (item->>'product_id')::UUID;

    ELSE
      -- Sin distribución de almacén, solo actualizar stock general
      SELECT stock INTO current_stock FROM products WHERE id = (item->>'product_id')::UUID;
      new_stock := GREATEST(0, COALESCE(current_stock, 0) - (item->>'quantity')::DECIMAL);
      
      UPDATE products
      SET stock = new_stock
      WHERE id = (item->>'product_id')::UUID;

      -- Crear movimiento de inventario
      INSERT INTO inventory_movements (
        product_id,
        product_name,
        type,
        quantity,
        date,
        reference,
        user_name,
        created_by
      ) VALUES (
        (item->>'product_id')::UUID,
        item->>'product_name',
        'salida',
        (item->>'quantity')::DECIMAL,
        NOW()::DATE,
        'POS-OFFLINE-SYNC-' || new_sale_id::TEXT,
        COALESCE(sale_data->>'user_name', 'Sistema'),
        NULLIF(sale_data->>'user_id', '')::UUID
      );
    END IF;
  END LOOP;

  -- Insertar pago solo si NO es venta a crédito
  -- Las ventas a crédito no tienen pago inicial; el saldo queda pendiente en remaining_balance
  IF NOT is_credit THEN
    INSERT INTO payments (
      sale_id,
      amount,
      payment_method,
      reference,
      created_by,
      created_at
    ) VALUES (
      new_sale_id,
      sale_total,
      COALESCE(sale_data->>'payment_method', 'cash'),
      COALESCE(sale_data->>'payment_reference', 'OFFLINE-SYNC-' || new_sale_id::TEXT),
      NULLIF(sale_data->>'user_id', '')::UUID,
      COALESCE((sale_data->>'created_at')::TIMESTAMPTZ, NOW())
    );

    -- Actualizar los totales de la caja abierta del usuario para que el corte
    -- refleje correctamente esta venta offline sincronizada.
    UPDATE cash_registers
    SET
      total_cash     = total_cash     + CASE WHEN COALESCE(sale_data->>'payment_method', 'cash') = 'cash'     THEN sale_total ELSE 0 END,
      total_card     = total_card     + CASE WHEN COALESCE(sale_data->>'payment_method', 'cash') = 'card'     THEN sale_total ELSE 0 END,
      total_transfer = total_transfer + CASE WHEN COALESCE(sale_data->>'payment_method', 'cash') = 'transfer' THEN sale_total ELSE 0 END,
      total_sales    = total_sales    + sale_total
    WHERE user_id = NULLIF(sale_data->>'user_id', '')::UUID
      AND status   = 'open';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Venta sincronizada exitosamente',
    'sale_id', new_sale_id,
    'already_exists', false
  );

EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', true,
      'message', 'Venta ya existe (conflicto de unicidad)',
      'sale_id', sale_data->>'id',
      'already_exists', true
    );
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', SQLERRM,
      'sale_id', NULL,
      'error_code', SQLSTATE
    );
END;
$$;

-- Comentario explicativo
COMMENT ON FUNCTION sync_offline_sale IS 'Sincroniza una venta creada offline de forma atómica. Para ventas a crédito: amount_paid=0, remaining_balance=total, sin registro de pago. Para otros métodos: amount_paid=total, remaining_balance=0, con registro de pago.';
