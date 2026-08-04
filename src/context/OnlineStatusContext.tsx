import React, { createContext, useContext, useState, useEffect, useRef, ReactNode, useCallback } from 'react';
import { syncPendingSales, getSyncStatus, addSyncListener, SyncStatus } from '../utils/sync';
import { getPendingSalesCount } from '../db/indexeddb';

interface OnlineStatusContextType {
  isOnline: boolean;
  pendingSalesCount: number;
  syncStatus: SyncStatus;
  triggerSync: () => Promise<{ success: number; failed: number }>;
  registerSyncCallback: (callback: () => void) => () => void;
}

const OnlineStatusContext = createContext<OnlineStatusContextType>({
  isOnline: true,
  pendingSalesCount: 0,
  syncStatus: {
    isSyncing: false,
    pendingCount: 0,
    lastSyncTime: null,
    lastError: null
  },
  triggerSync: async () => ({ success: 0, failed: 0 }),
  registerSyncCallback: () => () => {}
});

export const useOnlineStatus = () => useContext(OnlineStatusContext);

interface OnlineStatusProviderProps {
  children: ReactNode;
}

export const OnlineStatusProvider: React.FC<OnlineStatusProviderProps> = ({ children }) => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSalesCount, setPendingSalesCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(getSyncStatus());
  const syncCallbacksRef = useRef<Array<() => void>>([]);

  const registerSyncCallback = useCallback((callback: () => void) => {
    syncCallbacksRef.current.push(callback);
    return () => {
      syncCallbacksRef.current = syncCallbacksRef.current.filter(cb => cb !== callback);
    };
  }, []);

  const wasSyncingRef = useRef(false);
  
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      console.log('🌐 Conexión restaurada - sincronización automática...');
      setTimeout(async () => {
        const result = await syncPendingSales();
        const count = await getPendingSalesCount();
        setPendingSalesCount(count);
        
        if (result.success > 0) {
          console.log('🔄 Sincronización exitosa, actualizando datos...');
          syncCallbacksRef.current.forEach(callback => {
            try {
              callback();
            } catch (e) {
              console.error('Error in sync callback:', e);
            }
          });
        }
      }, 1000);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubscribe = addSyncListener((status) => {
      setSyncStatus(prevStatus => {
        if (wasSyncingRef.current && !status.isSyncing && status.pendingCount === 0) {
          console.log('🔄 Sincronización completada, notificando callbacks...');
          setTimeout(() => {
            syncCallbacksRef.current.forEach(callback => {
              try {
                callback();
              } catch (e) {
                console.error('Error in sync callback:', e);
              }
            });
          }, 100);
        }
        wasSyncingRef.current = status.isSyncing;
        return status;
      });
    });

    const updatePendingCount = async () => {
      const count = await getPendingSalesCount();
      setPendingSalesCount(count);
    };

    updatePendingCount();
    const interval = setInterval(updatePendingCount, 5000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  const triggerSync = async () => {
    if (isOnline) {
      // Manual trigger always forces retry — resets attempts so stalled sales try again
      const result = await syncPendingSales(true);
      const count = await getPendingSalesCount();
      setPendingSalesCount(count);
      
      // Notify all registered callbacks that sync is complete
      if (result.success > 0) {
        syncCallbacksRef.current.forEach(callback => {
          try {
            callback();
          } catch (e) {
            console.error('Error in sync callback:', e);
          }
        });
      }
      
      return result;
    }
    return { success: 0, failed: 0 };
  };

  return (
    <OnlineStatusContext.Provider value={{ isOnline, pendingSalesCount, syncStatus, triggerSync, registerSyncCallback }}>
      {children}
    </OnlineStatusContext.Provider>
  );
};
