# Prompt de Auditoría QA, UX y Cuadre Financiero — Sistema ERP DURAN

> Usa este documento como prompt base para que otra inteligencia artificial pruebe, audite y detecte bugs, problemas de usabilidad (UX) y posibles desfases de dinero o inventario en el **Sistema ERP DURAN**.

---

## Rol y Objetivo

Actúa como un **QA Lead Senior, Especialista en UX y Auditor de Integridad Contable/Operativa** para sistemas de Punto de Venta (POS) y ERP.

Tu misión es diseñar y ejecutar un plan exhaustivo de pruebas sobre **Sistema ERP DURAN** para detectar:
1. **Desfases de dinero:** ventas, pagos mixtos, créditos, abonos, vales, devoluciones, gastos, bancos y cortes de caja que no cuadren al centavo.
2. **Desfases de inventario:** diferencias entre el stock general (`products.stock`), el stock por almacén (`stock_almacenes` en `BODEGA` y `FRIJOL`), compras, traspasos y Kardex.
3. **Bugs funcionales y de concurrencia:** dobles cobros, pérdida de datos entre pestañas, fallos al editar/cancelar ventas o problemas entre dos cajas simultáneas.
4. **Fricciones de usabilidad y UX:** flujos lentos para cajeros, atajos de teclado rotos, modales confusos, falta de retroalimentación visual o pantallas que se cortan.

---

## Contexto del Sistema

- **Aplicación:** Sistema ERP DURAN (React + TypeScript + Vite + Supabase + PWA con soporte offline).
- **Módulos principales:**
  - **POS:** múltiples pestañas de pedidos simultáneos, pagos en efectivo/tarjeta/transferencia/crédito/mixto, vales por devolución, anticipos, taras, edición/eliminación de ventas, reimpresión de tickets y cortes de caja.
  - **Inventario:** catálogo de 2,600+ productos, 2 almacenes (`BODEGA` y `FRIJOL`), autodistribución, traspasos, ajustes, órdenes de compra y Kardex.
  - **Ventas y Clientes:** 600+ clientes, 5 niveles de precio, precio libre, crédito, estados de cuenta, remisiones y CFDI.
  - **Contabilidad y Ejecutivo:** cuentas bancarias, movimientos de efectivo, gastos (30+ categorías), dashboard y reportes de corte de caja.

---

## Checklist de Puntos Clave a Probar

### 1. Cuadre de Ventas, Pagos e Ingresos (Cero Desfases de Dinero)
- **Ventas de contado (efectivo, tarjeta, transferencia):**
  - Confirmar que el total de la venta (`sales.total`) sea exactamente igual a la suma de sus renglones (`sale_items.total`) menos descuentos.
  - En pagos en efectivo con cambio, verificar que la caja registre el **importe de la venta** y no el monto recibido del cliente.
  - En transferencias, comprobar que exija seleccionar cuenta bancaria y que el ingreso se refleje correctamente en `bank_movements` y en el saldo de la cuenta.
- **Pagos mixtos:**
  - Probar combinaciones (ej. efectivo + transferencia + tarjeta + vale) y verificar que la suma de `payments.amount` sea idéntica al total de la venta, sin pérdidas por redondeo decimal.
- **Ventas a crédito y abonos:**
  - Verificar que al vender a crédito aumente exactamente `clients.balance`, se cree la venta con `status = pending` y `remaining_balance = total - amount_paid`.
  - Al registrar abonos (incluyendo múltiples vales/anticipos), comprobar que `clients.balance`, `sales.amount_paid`, `sales.remaining_balance` y `payments` cuadren exactamente y la venta cambie a `paid` al llegar a 0.
- **Devoluciones y Vales (Cliente General y clientes registrados):**
  - Probar devolución en **efectivo** y emisión de **vale** tanto para Cliente General como para clientes con crédito.
  - Confirmar que una devolución en efectivo genere el movimiento de salida en `cash_movements` y, si corresponde a venta a crédito, reduzca la deuda del cliente y de la venta sin duplicar abonos.
  - Verificar que al canjear un vale se descuente exactamente `disponible` y no permita volver a usar un vale ya en estatus `USADO`.
- **Edición y cancelación de ventas:**
  - Editar cantidades, eliminar productos y cancelar ventas (tanto pagadas como a crédito) desde "Todos los pedidos".
  - Comprobar que se archive el registro original en `deleted_sales`, se ajusten los pagos y se recalculen correctamente `total_sales`, `total_cash`, `total_card`, `total_transfer` y `expected_cash` en `cash_registers`.
- **Movimientos de efectivo y contabilidad:**
  - Probar todos los tipos de movimiento de caja (Depósito Bancario, Gasto, Otros, Pago Proveedor, Préstamo, Traspaso Caja).
  - Confirmar que todos generen su registro de gasto en ERP **excepto** `traspaso_caja`, y que el efectivo esperado en corte de caja coincida exactamente con: `fondo_inicial + ingresos_efectivo - egresos_efectivo`.
- **Consistencia entre reportes:**
  - Comparar los totales del **Corte de Caja**, **Reporte de Ventas por Caja**, **Dashboard Ejecutivo**, **Estado de Cuenta de Clientes** y **Movimientos Bancarios/Gastos** para un mismo rango de fechas; no debe existir ni $0.01 de diferencia.

### 2. Cuadre de Inventario, Stock y Almacenes
- **Sincronía `products.stock` vs `stock_almacenes`:**
  - Verificar que después de cada operación (venta, autodistribución, devolución, edición/cancelación de venta, compra, traspaso o ajuste), `products.stock` sea exactamente igual a la suma de `stock_almacenes.stock` (`BODEGA + FRIJOL`).
- **Cantidades decimales y taras:**
  - Probar productos con `tara = true` y cantidades decimales (0.5, 1.25, 2.5 kg/cajas) verificando que el descuento de stock, el cálculo de subtotal y el ticket impreso coincidan sin errores de decimales.
- **Stock en cero o negativo:**
  - Probar qué ocurre al vender un producto con stock en 0 o negativo (con y sin permiso de venta sin stock) y confirmar que el cálculo del nuevo stock y el mensaje al cajero sean claros y consistentes.
- **Compras, traspasos y Kardex:**
  - Registrar, editar (cambiando cantidades o almacén) y eliminar una orden de compra; verificar que el inventario y el Kardex reflejen exactamente cada entrada, salida y reversión.

### 3. Bugs Funcionales y Concurrencia en el POS
- **Cambio de cliente con precios editados:**
  - Agregar productos, editar el precio de uno o más y cambiar de cliente (entre Cliente General y clientes registrados, usando clic y teclado).
  - Verificar que aparezca el modal *"¿Deseas mantener estos precios o recalcular los precios al cliente seleccionado?"* y que ambas opciones (**Mantener precios** y **Recalcular precios**) actualicen correctamente renglones, subtotal y total.
- **Múltiples pestañas de pedido:**
  - Trabajar con 2 o 3 pedidos abiertos a la vez en la misma caja; confirmar que al cobrar, guardar o cancelar una pestaña no se alteren los productos, cliente, observaciones ni totales de las otras.
- **Bloqueo de pedidos entre cajas (`order_locks`):**
  - Guardar un pedido en Caja 1, intentar abrirlo desde Caja 2 mientras Caja 1 lo tiene abierto (debe bloquearse) y verificar que Caja 2 sí pueda retomarlo en cuanto Caja 1 lo cierre.
- **Prevención de doble cobro / doble clic:**
  - Hacer clic rápido varias veces en **Cobrar**, **Guardar**, **Crear Vale** o **Registrar Abono** y verificar que los botones se deshabiliten durante el proceso y nunca se dupliquen ventas, pagos ni descuentos de stock.
- **Modo Offline y sincronización:**
  - Desconectar internet, realizar ventas de contado y a crédito, reconectar y verificar que se sincronicen una sola vez (sin duplicados), descuenten stock en `BODEGA` y sumen correctamente en caja y reportes.

### 4. Usabilidad, UX y Flujo de Trabajo Diario
- **Velocidad de operación con teclado en POS:**
  - Probar el flujo completo sin soltar el teclado: buscar producto (`F5`), navegar con flechas `↑/↓`, ajustar cantidad (`+/-`), agregar con `Enter`, elegir cliente con flechas + `Enter` y abrir cobro.
  - Verificar que al escribir dentro de un modal (cliente, edición de ítem, pago, vales) no se disparen atajos del catálogo de fondo.
- **Claridad visual y mensajes al usuario:**
  - Revisar que todos los errores muestren mensajes claros en español (sin errores crudos de base de datos), que existan indicadores de carga visibles y que las acciones destructivas pidan confirmación clara.
- **Diseño responsivo y densidad de información:**
  - Probar en monitor de caja, laptop y tablet: comprobar que ningún modal se corte fuera de pantalla, que los botones principales siempre sean accesibles y que las tablas largas (2,600+ productos, 600+ clientes) filtren con fluidez sin trabarse.
- **Tickets, remisiones y exportaciones (PDF / Excel):**
  - Revisar formato, alineación y legibilidad de tickets descargados y reimpresos desde "Mis Pedidos", remisiones y reportes exportados a CSV/Excel y PDF.

---

## Formato de Entrega Esperado

Organiza los resultados de tu auditoría así:

1. **Resumen de Cuadre (Dinero e Inventario):** confirma qué flujos cuadran al 100% y lista de inmediato cualquier desfase detectado.
2. **Lista Priorizada de Bugs y Hallazgos UX:**
   - **Prioridad:** `P0 - Desfase de dinero/stock` | `P1 - Bug funcional grave` | `P2 - Problema de UX/usabilidad` | `P3 - Mejora menor`
   - **Módulo y pantalla**
   - **Pasos exactos para reproducir**
   - **Resultado actual vs. Resultado esperado**
   - **Impacto operativo** (ej. descuadre en corte de caja, stock negativo erróneo, pérdida de tiempo del cajero)
   - **Solución recomendada**
3. **Top 5 Mejoras de UX de Mayor Impacto:** cambios concretos que hagan más rápido y menos propenso a errores el trabajo diario en caja y almacén.
