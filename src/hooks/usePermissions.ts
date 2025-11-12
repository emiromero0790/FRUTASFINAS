import { useAuth } from '../context/AuthContext';

export interface UserPermissions {
  // Permisos del sistema
  permiso_corte_normal: boolean;
  permiso_des_reimpresion_remisiones: boolean;
  permiso_cancelaciones: boolean;
  permiso_cobro_directo: boolean;
  permiso_precio_libre: boolean;
  permiso_venta_sin_existencia: boolean;
  permiso_ventas_credito: boolean;
  permiso_ventas_especiales: boolean;
  permiso_antipos: boolean;
  permiso_ver_imprimir_cortes: boolean;
  permiso_agregar_clientes: boolean;
}

export function usePermissions() {
  const { user } = useAuth();

  const permissions: UserPermissions = {
    permiso_corte_normal: user?.permiso_corte_normal ?? false,
    permiso_des_reimpresion_remisiones: user?.permiso_des_reimpresion_remisiones ?? false,
    permiso_cancelaciones: user?.permiso_cancelaciones ?? false,
    permiso_cobro_directo: user?.permiso_cobro_directo ?? false,
    permiso_precio_libre: user?.permiso_precio_libre ?? false,
    permiso_venta_sin_existencia: user?.permiso_venta_sin_existencia ?? false,
    permiso_ventas_credito: user?.permiso_ventas_credito ?? false,
    permiso_ventas_especiales: user?.permiso_ventas_especiales ?? false,
    permiso_antipos: user?.permiso_antipos ?? false,
    permiso_ver_imprimir_cortes: user?.permiso_ver_imprimir_cortes ?? false,
    permiso_agregar_clientes: user?.permiso_agregar_clientes ?? false,
  };

  // Funciones auxiliares para verificar permisos específicos
  const hasPermission = (permission: keyof UserPermissions): boolean => {
    return permissions[permission] === true;
  };

  const can = {
    // Funciones con nombres descriptivos
    hacerCorteNormal: () => hasPermission('permiso_corte_normal'),
    deshabilitarReimpresionRemisiones: () => hasPermission('permiso_des_reimpresion_remisiones'),
    cancelarVentas: () => hasPermission('permiso_cancelaciones'),
    cobroDirecto: () => hasPermission('permiso_cobro_directo'),
    usarPrecioLibre: () => hasPermission('permiso_precio_libre'),
    venderSinExistencia: () => hasPermission('permiso_venta_sin_existencia'),
    venderACredito: () => hasPermission('permiso_ventas_credito'),
    ventasEspeciales: () => hasPermission('permiso_ventas_especiales'),
    registrarCancelarAntipos: () => hasPermission('permiso_antipos'),
    verImprimirCortes: () => hasPermission('permiso_ver_imprimir_cortes'),
    agregarClientes: () => hasPermission('permiso_agregar_clientes'),
  };

  return {
    permissions,
    hasPermission,
    can,
    user,
  };
}
