import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OnlineStatusProvider } from './context/OnlineStatusContext';
import { Layout } from './components/Layout/Layout';
import { LoginForm } from './components/Auth/LoginForm';
import { PAGE_SYSTEM } from './lib/supabase';
import { AppSystem, wasLoggedIn } from './utils/appSystem';

// Pages
import { Dashboard } from './pages/Ejecutivo/Dashboard';
import { Inventario } from './pages/Almacen/Inventario';
import { ListadoProductos } from './pages/Almacen/ListadoProductos';
import { AjustesInventario } from './pages/Almacen/Ajustes';
import { ReporteAjustes } from './pages/Almacen/ReporteAjustes';
import { ReporteInventario } from './pages/Almacen/ReporteInventario';
import { ReporteCostos } from './pages/Almacen/ReporteCostos';
import { Proveedores } from './pages/Almacen/Proveedores';
import { Kardex } from './pages/Almacen/Kardex';
import { Catalogos } from './pages/Contabilidad/Catalogos';
import { MovimientosBancarios } from './pages/Contabilidad/Bancarios';
import { ReporteGastos } from './pages/Contabilidad/ReporteGastos';
import { Gastos } from './pages/Contabilidad/Gastos';
import { CFDI } from './pages/Ventas/CFDI';
import { PreciosVentas } from './pages/Ventas/Precios';
import { Clientes } from './pages/Ventas/Clientes';
import { ReportesVentas } from './pages/Ventas/Reportes';
import { AnalisisResultados } from './pages/Ejecutivo/Analisis';
import { POSLayout } from './components/POS/POSLayout';
import { HeaderOnly } from './components/POS/HeaderOnly';

// New imports for modified pages
import { ListadoCompras } from './pages/Almacen/ListadoCompras';
import { EstadoTraspaso } from './pages/Almacen/EstadoTraspaso';
import { ListadoTaras } from './pages/Almacen/ListadoTaras';
import { Usuarios } from './pages/Almacen/Usuarios';
import { ListadoSublineas } from './pages/Almacen/ListadoSublineas';
import { Empleados } from './pages/Empleados/Empleados';
import { ListadoRemisiones } from './pages/Ventas/ListadoRemisiones';
import { ReporteInventarioVentas } from './pages/Ventas/ReporteInventarioVentas';
import { ReporteVentasCaja } from './pages/Ventas/ReporteVentasCaja';
import { EstadoCuentaClientes } from './pages/Ventas/EstadoCuentaClientes';
import { ClientesCredito } from './pages/Ventas/ClientesCredito';
import { ReporteCajas } from './pages/Ejecutivo/ReporteCajas';
import { MovimientosEfectivo } from './pages/Contabilidad/MovimientosEfectivo';

function SessionLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-orange-500"></div>
    </div>
  );
}

// Cada página trabaja con la sesión de un solo sistema. Si se llega por dentro de la
// app a una ruta del otro sistema, se recarga para usar la sesión correcta.
function ReloadIntoSystem() {
  React.useEffect(() => {
    window.location.replace(window.location.pathname + window.location.search);
  }, []);
  return <SessionLoading />;
}

function isOtherSystem(system: AppSystem) {
  return PAGE_SYSTEM !== system;
}

function POSRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (isOtherSystem('POS')) return <ReloadIntoSystem />;
  if (loading) return <SessionLoading />;
  return isAuthenticated ? <div className="min-h-screen">{children}</div> : <Navigate to="/login" replace />;
}

function HeaderOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  // Allow access to header-only if user was authenticated in main window
  const wasAuthenticated = wasLoggedIn('POS');
  return (isAuthenticated || wasAuthenticated) ? <div className="min-h-screen">{children}</div> : <Navigate to="/login" replace />;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <SessionLoading />;

  if (!isAuthenticated) return <>{children}</>;

  // Redirige al sistema de esta pestaña
  if (PAGE_SYSTEM === 'POS') {
    return <Navigate to="/pos" replace />;
  }

  return <Navigate to="/ejecutivo/dashboard" replace />;
}

function ProtectedERPRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (isOtherSystem('ERP')) return <ReloadIntoSystem />;
  if (loading) return <SessionLoading />;
  
  // La sesión del ERP solo la abre un administrador (al entrar y al recargar).
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  
  return <Layout>{children}</Layout>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={
        <PublicRoute>
          <LoginForm />
        </PublicRoute>
      } />
      
      {/* POS Route */}
      <Route path="/pos" element={
        <POSRoute>
          <POSLayout />
        </POSRoute>
      } />
      
      {/* Header Only Route for TV Display */}
      <Route path="/header-only" element={
        <HeaderOnlyRoute>
          <HeaderOnly />
        </HeaderOnlyRoute>
      } />
      
      {/* Executive Routes */}
      <Route path="/ejecutivo/dashboard" element={
        <ProtectedERPRoute>
          <Dashboard />
        </ProtectedERPRoute>
      } />
      
      {/* Warehouse Routes */}
      <Route path="/almacen/inventario" element={
        <ProtectedERPRoute>
          <Inventario />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/listado-productos" element={
        <ProtectedERPRoute>
          <ListadoProductos />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/ajustes" element={
        <ProtectedERPRoute>
          <AjustesInventario />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/listado-compras" element={
        <ProtectedERPRoute>
          <ListadoCompras />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/reporte-inventario" element={
        <ProtectedERPRoute>
          <ReporteInventario />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/reporte-ajustes" element={
        <ProtectedERPRoute>
          <ReporteAjustes />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/estado-traspaso" element={
        <ProtectedERPRoute>
          <EstadoTraspaso />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/reporte-costos" element={
        <ProtectedERPRoute>
          <ReporteCostos />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/proveedores" element={
        <ProtectedERPRoute>
          <Proveedores />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/kardex" element={
        <ProtectedERPRoute>
          <Kardex />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/listado-taras" element={
        <ProtectedERPRoute>
          <ListadoTaras />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/usuarios" element={
        <ProtectedERPRoute>
          <Usuarios />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/listado-sublineas" element={
        <ProtectedERPRoute>
          <ListadoSublineas />
        </ProtectedERPRoute>
      } />
      <Route path="/almacen/empleados" element={
        <ProtectedERPRoute>
          <Empleados />
        </ProtectedERPRoute>
      } />
      
      {/* Accounting Routes */}
      <Route path="/contabilidad/catalogos" element={
        <ProtectedERPRoute>
          <Catalogos />
        </ProtectedERPRoute>
      } />
      <Route path="/contabilidad/bancarios" element={
        <ProtectedERPRoute>
          <MovimientosBancarios />
        </ProtectedERPRoute>
      } />
      <Route path="/contabilidad/reporte-gastos" element={
        <ProtectedERPRoute>
          <ReporteGastos />
        </ProtectedERPRoute>
      } />
      <Route path="/contabilidad/gastos" element={
        <ProtectedERPRoute>
          <Gastos />
        </ProtectedERPRoute>
      } />
      <Route path="/contabilidad/movimientos-efectivo" element={
        <ProtectedERPRoute>
          <MovimientosEfectivo />
        </ProtectedERPRoute>
      } />
      
      {/* Sales Routes */}
      <Route path="/ventas/cfdi" element={
        <ProtectedERPRoute>
          <CFDI />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/precios" element={
        <ProtectedERPRoute>
          <PreciosVentas />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/clientes" element={
        <ProtectedERPRoute>
          <Clientes />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/reportes" element={
        <ProtectedERPRoute>
          <ReportesVentas />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/listado-remisiones" element={
        <ProtectedERPRoute>
          <ListadoRemisiones />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/reporte-inventario" element={
        <ProtectedERPRoute>
          <ReporteInventarioVentas />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/reporte-ventas-caja" element={
        <ProtectedERPRoute>
          <ReporteVentasCaja />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/estado-cuenta-clientes" element={
        <ProtectedERPRoute>
          <EstadoCuentaClientes />
        </ProtectedERPRoute>
      } />
      <Route path="/ventas/clientes-credito" element={
        <ProtectedERPRoute>
          <ClientesCredito />
        </ProtectedERPRoute>
      } />
      
      {/* Executive Routes */}
      <Route path="/ejecutivo/analisis" element={
        <ProtectedERPRoute>
          <AnalisisResultados />
        </ProtectedERPRoute>
      } />
      {/* La pantalla anterior mostraba cortes de ejemplo (enero 2025). Los cortes
          reales están en Reporte de Cajas. */}
      <Route path="/ejecutivo/corte-caja" element={<Navigate to="/ejecutivo/reporte-cajas" replace />} />
      <Route path="/ejecutivo/reporte-cajas" element={
        <ProtectedERPRoute>
          <ReporteCajas />
        </ProtectedERPRoute>
      } />
      
      {/* Placeholder routes for remaining modules */}
      
      <Route path="/" element={<Navigate to={PAGE_SYSTEM === 'POS' ? '/pos' : '/ejecutivo/dashboard'} />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <OnlineStatusProvider>
        <Router>
          <AppRoutes />
        </Router>
      </OnlineStatusProvider>
    </AuthProvider>
  );
}

export default App;