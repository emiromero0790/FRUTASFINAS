import { useEffect, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabase';

interface TableConfig {
  name: string;
  timestampColumn?: string;
}

interface AutoSyncOptions {
  /** Recibe las tablas que cambiaron, para actualizar solo eso. */
  onDataUpdate?: (changedTables: string[]) => void;
  interval?: number; // milliseconds
  tables?: (string | TableConfig)[];
}

/**
 * Revisa cada `interval` si cambiaron las tablas (fecha más reciente y cuántos
 * registros hay) y avisa cuáles cambiaron. Cada revisión es pequeña; lo pesado
 * es lo que se baja después, por eso se avisa qué tabla cambió.
 *
 * - No revisa mientras la ventana está oculta o minimizada; al volver a verla
 *   revisa de inmediato.
 * - Sin internet no revisa (no hace falta una consulta de prueba: si la base no
 *   responde, la revisión falla y se intenta en la siguiente vuelta). Al
 *   regresar el internet revisa de inmediato y trae todo lo que cambió mientras
 *   no hubo conexión.
 * - No empieza una revisión si la anterior no ha terminado (internet lento).
 */
export function useAutoSync({ onDataUpdate, interval = 5000, tables: tablesProp = [] }: AutoSyncOptions) {
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastUpdateRef = useRef<Record<string, string>>({});
  const checkingRef = useRef(false);
  // La lista de tablas suele llegar como arreglo nuevo en cada render; se usa su
  // contenido como llave para no reiniciar el intervalo.
  const tablesKey = JSON.stringify(tablesProp);
  const tables = useMemo(() => tablesProp, [tablesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onDataUpdateRef = useRef(onDataUpdate);
  onDataUpdateRef.current = onDataUpdate;

  useEffect(() => {
    // Skip auto-sync if Supabase is not configured
    if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
      console.warn('Supabase not configured - skipping auto-sync');
      return;
    }

    const checkForUpdates = async () => {
      if (checkingRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      // Skip if network is unavailable
      if (!navigator.onLine) return;

      checkingRef.current = true;
      try {
        const changedTables: string[] = [];

        for (const tableConfig of tables) {
          const tableName = typeof tableConfig === 'string' ? tableConfig : tableConfig.name;
          const timestampColumn = typeof tableConfig === 'string' ? 'updated_at' : (tableConfig.timestampColumn || 'updated_at');

          try {
            // Add timeout to prevent hanging requests
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

            const [{ data, error }, { count }] = await Promise.all([
              supabase
                .from(tableName)
                .select(timestampColumn)
                .order(timestampColumn, { ascending: false })
                .limit(1)
                .abortSignal(controller.signal)
                .maybeSingle(),
              // Borrar un registro no cambia la fecha más reciente: también se
              // compara cuántos hay, para notar ventas canceladas en otra caja.
              supabase
                .from(tableName)
                .select('*', { count: 'exact', head: true })
                .abortSignal(controller.signal)
            ]);

            clearTimeout(timeoutId);

            if (error) continue;

            const signature = `${data?.[timestampColumn] ?? ''}|${count ?? ''}`;
            const previous = lastUpdateRef.current[tableName];
            if (signature !== previous) {
              lastUpdateRef.current[tableName] = signature;
              // La primera lectura solo guarda el punto de partida.
              if (previous !== undefined) changedTables.push(tableName);
            }
          } catch (tableError: any) {
            if (tableError?.name === 'AbortError') {
              console.warn(`Timeout checking updates for table ${tableName} - skipping`);
              continue;
            }
            console.warn(`Error checking updates for table ${tableName}:`, tableError);
            continue;
          }
        }

        if (changedTables.length > 0 && onDataUpdateRef.current) {
          onDataUpdateRef.current(changedTables);
        }
      } catch (err) {
        console.warn('Error checking for updates:', err);
      } finally {
        checkingRef.current = false;
      }
    };

    // Al volver a ver la ventana o al regresar el internet se revisa de inmediato.
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkForUpdates();
    };
    const onOnline = () => { checkForUpdates(); };

    // Initial check
    checkForUpdates();

    // Set up interval
    intervalRef.current = setInterval(checkForUpdates, interval);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [interval, tables]);

  const tableNames = useMemo(
    () => tables.map(t => (typeof t === 'string' ? t : t.name)),
    [tables]
  );

  return {
    // Expose method to manually trigger sync
    triggerSync: () => {
      if (onDataUpdateRef.current) {
        onDataUpdateRef.current(tableNames);
      }
    }
  };
}
