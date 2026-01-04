import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { setupOnlineListener, syncPendingSales, getSyncStatus, addSyncListener, SyncStatus } from '../utils/sync';
import { getPendingSalesCount } from '../db/indexeddb';

interface OnlineStatusContextType {
  isOnline: boolean;
  pendingSalesCount: number;
  syncStatus: SyncStatus;
  triggerSync: () => Promise<void>;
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
  triggerSync: async () => {}
});

export const useOnlineStatus = () => useContext(OnlineStatusContext);

interface OnlineStatusProviderProps {
  children: ReactNode;
}

export const OnlineStatusProvider: React.FC<OnlineStatusProviderProps> = ({ children }) => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingSalesCount, setPendingSalesCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(getSyncStatus());

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const cleanupSyncListener = setupOnlineListener();

    const unsubscribe = addSyncListener((status) => {
      setSyncStatus(status);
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
      cleanupSyncListener();
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  const triggerSync = async () => {
    if (isOnline) {
      await syncPendingSales();
      const count = await getPendingSalesCount();
      setPendingSalesCount(count);
    }
  };

  return (
    <OnlineStatusContext.Provider value={{ isOnline, pendingSalesCount, syncStatus, triggerSync }}>
      {children}
    </OnlineStatusContext.Provider>
  );
};
