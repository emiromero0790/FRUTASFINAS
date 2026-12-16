// El ERP y el POS guardan su sesión por separado, para poder tenerlos abiertos en
// el mismo navegador (incluso con usuarios distintos) sin que entrar o salir de uno
// cierre el otro. Cada página trabaja con un solo sistema, el de su ruta.

export type AppSystem = 'ERP' | 'POS';

const TAB_SYSTEM_KEY = 'tabSystem';
const LEGACY_MARKER_KEY = 'loginSystem';
const markerKey = (system: AppSystem) => `loginSystem_${system}`;

/** Sistema de una ruta, o null si la ruta sirve para los dos (inicio de sesión, raíz). */
export function systemForPath(path: string): AppSystem | null {
  if (path.startsWith('/pos') || path.startsWith('/header-only')) return 'POS';
  if (path === '' || path === '/' || path.startsWith('/login')) return null;
  return 'ERP';
}

/** Sistema de la página: el de su ruta; en el inicio de sesión, el que eligió esta
 *  pestaña, y en una pestaña nueva el que tenga sesión abierta (ERP si hay duda). */
export function resolvePageSystem(path: string, tabSystem: string | null, preferred: AppSystem = 'ERP'): AppSystem {
  const fromPath = systemForPath(path);
  if (fromPath) return fromPath;
  return tabSystem === 'POS' || tabSystem === 'ERP' ? tabSystem : preferred;
}

/** Llave donde se guarda la sesión de cada sistema. El POS conserva la de siempre,
 *  así los cajeros no tienen que volver a entrar al actualizar. */
export function authStorageKey(supabaseUrl: string, system: AppSystem): string {
  const ref = new URL(supabaseUrl).hostname.split('.')[0];
  const base = `sb-${ref}-auth-token`;
  return system === 'POS' ? base : `${base}-erp`;
}

/** Sistema que eligió esta pestaña (se guarda solo en ella). */
export function readTabSystem(): string | null {
  try {
    return sessionStorage.getItem(TAB_SYSTEM_KEY);
  } catch {
    return null;
  }
}

export function rememberTabSystem(system: AppSystem): void {
  try {
    sessionStorage.setItem(TAB_SYSTEM_KEY, system);
  } catch {
    /* sin sessionStorage la pestaña usa el sistema de su ruta */
  }
}

/** Marca de que hay una sesión abierta en ese sistema: al recargar se recupera. */
export function markLoggedIn(system: AppSystem): void {
  localStorage.setItem(markerKey(system), '1');
}

export function markLoggedOut(system: AppSystem): void {
  localStorage.removeItem(markerKey(system));
  if (localStorage.getItem(LEGACY_MARKER_KEY) === system) localStorage.removeItem(LEGACY_MARKER_KEY);
}

export function wasLoggedIn(system: AppSystem): boolean {
  // 'loginSystem' es la marca de antes de separar las sesiones.
  return !!localStorage.getItem(markerKey(system)) || localStorage.getItem(LEGACY_MARKER_KEY) === system;
}
