# Prompt de Auditoría de Seguridad — Sistema ERP DURAN

> Usa este documento como prompt base para que otra inteligencia artificial realice una revisión de seguridad defensiva (análisis de arquitectura, código, controles de acceso e integridad de negocio) sobre la aplicación.

---

## Rol y Objetivo

Actúa como un **Ingeniero Senior de Seguridad de Aplicaciones (AppSec)** especializado en aplicaciones web SPA (React + TypeScript + Vite), arquitecturas **Supabase (PostgreSQL, Auth, Realtime, Storage)** y aplicaciones **PWA con modo offline (IndexedDB/Dexie)**.

Tu objetivo es **auditar el diseño, la configuración y el código fuente** del **Sistema ERP DURAN** (Punto de Venta y ERP) para identificar brechas de seguridad, debilidades de control de acceso y riesgos de integridad financiera, entregando **recomendaciones concretas de remediación** priorizadas por severidad.

### Reglas de alcance
- Enfoque estrictamente **defensivo y de revisión**: analiza arquitectura, código, políticas RLS y flujos de negocio; no ejecutes acciones destructivas contra datos reales ni generes código malicioso.
- Prioriza hallazgos con impacto real en **integridad financiera, control de acceso y protección de datos**.
- Cada hallazgo debe incluir: **Severidad (Crítica / Alta / Media / Baja)**, **Componente afectado**, **Descripción del riesgo** y **Remediación recomendada**.

---

## Contexto de la Aplicación

- **Stack:** React 18, TypeScript, Vite 5, React Router DOM v7, Tailwind CSS.
- **Backend / BaaS:** Supabase (PostgreSQL, Realtime en `products`, RPCs como `sync_offline_sale`, Storage bucket `Tickets`).
- **PWA / Offline:** `vite-plugin-pwa` (Workbox Service Worker) + Dexie.js (IndexedDB) para ventas offline, clientes a crédito y sesión offline por 24 horas.
- **Roles y permisos:** Multi-rol (`Admin`, `Warehouse`, `Sales`, `POS`) con permisos granulares (`permiso_cancelar`, `permiso_precio_libre`, ventas sin stock, etc.).
- **Módulos críticos:** Punto de Venta (POS multi-pestaña, pagos mixtos, crédito, vales por devolución, anticipos, edición/cancelación de ventas, cortes de caja), Inventario (múltiples almacenes `BODEGA`/`FRIJOL`, traspasos, ajustes, compras, taras), Ventas (clientes, precios, remisiones, CFDI) y Contabilidad (bancos, gastos, movimientos de efectivo).

---

## Puntos Clave a Auditar

### 1. Autenticación, Sesiones y Autorizaciones de Administrador
- **Gestión de sesión online y offline:**
  - Verificar cómo se persiste la sesión en `localStorage` e IndexedDB, si los tokens expiran correctamente tras 24 horas y si existen riesgos de suplantación al cambiar de usuario en la misma terminal POS.
  - Revisar el flujo de cierre de sesión (`logout`) para confirmar que limpia por completo credenciales, cachés locales y estado sensible.
- **Autorizaciones privilegiadas en el POS:**
  - Auditar cualquier validación de contraseña/PIN de administrador en el frontend (por ejemplo, autorización de precio libre menor al costo, ventas a crédito por encima del límite o edición/eliminación de ventas).
  - Verificar que las autorizaciones sensibles no dependan de contraseñas hardcodeadas ni de validaciones exclusivamente del lado del cliente.
- **Rutas protegidas (`App.tsx`):**
  - Revisar `POSRoute`, `ProtectedERPRoute` y `HeaderOnlyRoute` (incluyendo el uso de `localStorage.getItem('loginSystem')`) para detectar posibles desvíos de navegación o exposición de vistas restringidas.

### 2. Control de Acceso en Base de Datos (Supabase RLS y RBAC)
- **Row Level Security (RLS):**
  - Comprobar si RLS está habilitado en **todas** las tablas de `public` (`users`, `sales`, `sale_items`, `payments`, `cash_registers`, `cash_movements`, `clients`, `products`, `stock_almacenes`, `vales_devolucion`, `expenses`, `bank_accounts`, `bank_movements`, `deleted_sales`, `order_locks`, etc.).
  - Evaluar qué puede leer, insertar, actualizar o eliminar un usuario autenticado con rol `POS` o `Sales` (o un cliente anónimo con la clave `anon`) si consulta la API REST de Supabase directamente fuera de la interfaz React.
- **Separación de privilegios:**
  - Confirmar que los permisos granulares (`usePermissions`) tengan respaldo en políticas de base de datos o funciones `SECURITY DEFINER` validadas, y no solo ocultamiento visual de botones en el frontend.

### 3. Integridad Financiera y Reglas de Negocio (POS y ERP)
- **Precios, descuentos y totales:**
  - Revisar si los precios unitarios, niveles de precio (1 a 5), precios libres, descuentos y totales de venta se validan en el servidor/base de datos o si el cliente puede enviar valores arbitrarios (incluyendo negativos o cero).
- **Vales por devolución y anticipos:**
  - Verificar controles contra doble uso (race conditions) al aplicar un mismo vale en dos cajas simultáneas, validación del saldo disponible (`disponible`) y consistencia al vincular devoluciones con ventas a crédito o Cliente General.
- **Edición y cancelación de ventas:**
  - Auditar el registro en `deleted_sales`, la reversión exacta de inventario (`products` y `stock_almacenes`), la actualización de saldos de clientes y el recálculo de `cash_registers`.
- **Cortes de caja y movimientos de efectivo:**
  - Validar que los movimientos de caja y egresos automáticos de contabilidad mantengan trazabilidad (usuario, fecha, caja) y que los asientos automáticos de compras estén efectivamente protegidos contra alteración.

### 4. Sincronización Offline y Concurrencia Multi-Caja
- **RPC `sync_offline_sale`:**
  - Auditar la atomicidad, idempotencia (deduplicación por UUID), validación de permisos del usuario que sincroniza y validación de importes y stock en el servidor.
- **Bloqueos exclusivos de pedidos (`order_locks`):**
  - Revisar que una caja no pueda robar, liberar ni renovar el bloqueo perteneciente a otra sesión activa y que el manejo de expiración de leases sea consistente.
- **Integridad de datos locales (IndexedDB):**
  - Evaluar qué pasa si se manipulan registros locales pendientes de sincronizar (precios, saldos de crédito de clientes o límites) antes de recuperar conexión.

### 5. Seguridad de Almacenamiento (Supabase Storage — Bucket `Tickets`)
- Revisar la configuración del bucket público `Tickets`:
  - ¿Los nombres de archivo (`Ticket_{sale_id}.txt`) permiten enumeración o acceso no autorizado a información de clientes, montos o créditos?
  - ¿Las políticas de escritura (`upsert: true`) permiten sobrescribir o borrar tickets históricos de otras ventas o cajas?
  - Evaluar si conviene migrar el bucket a privado con URLs firmadas de corta duración.

### 6. Manejo de Secretos, Bundle y Exposición de Datos
- Revisar que el código frontend y el bundle compilado solo expongan variables públicas autorizadas (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) y nunca claves `service_role`, credenciales administrativas ni contraseñas.
- Revisar logs de consola (`console.log`) en producción para evitar volcar listas completas de clientes (RFC, teléfonos, domicilios, saldos) o datos de sesión.

### 7. Validación de Entradas, XSS y Exportación de Documentos
- Auditar puntos de renderizado de texto ingresado por usuarios (nombres de productos, clientes, observaciones, conceptos de gasto, referencias bancarias) en:
  - Interfaz React (verificar ausencia de usos inseguros de `dangerouslySetInnerHTML`).
  - Generación de tickets imprimibles / descargas `.txt`.
  - Exportaciones a **CSV/Excel** (prevención de inyección de fórmulas en celdas que inicien con `=`, `+`, `-`, `@`).
  - Generación de **PDF** (`jsPDF` / `html2canvas`).

### 8. Configuración PWA, Service Worker y Cabeceras HTTP
- Revisar qué rutas y respuestas almacena en caché el Service Worker (`sw-v2.js` y `supabase-api-cache`): asegurar que datos privados de usuarios o respuestas autenticadas no persistan entre sesiones de distintos cajeros en una terminal compartida.
- Evaluar las cabeceras HTTP de seguridad en producción (`serve.json` / proxy): `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` y `Strict-Transport-Security`.
- Revisar el script de redirección de dominio en `index.html` para asegurar que no sea vulnerable a redirecciones abiertas.

---

## Formato de Entrega Esperado

Organiza tu auditoría en las siguientes secciones:

1. **Resumen Ejecutivo:** postura general de seguridad y los 5 riesgos prioritarios.
2. **Matriz de Hallazgos:** tabla con ID, Severidad, Módulo, Descripción corta y Esfuerzo estimado de corrección.
3. **Detalle por Hallazgo:**
   - Archivo(s) o tabla(s) involucradas.
   - Causa raíz y riesgo de negocio.
   - Remediación recomendada (con propuesta de política RLS, ajuste de arquitectura o patrón seguro en código).
4. **Plan de Acción Priorizado:** Quick wins (corto plazo) vs. mejoras estructurales (mediano plazo).
