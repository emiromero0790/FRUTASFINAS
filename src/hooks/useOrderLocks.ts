import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import {
  acquireOrderLock, renewOrderLock, releaseOrderLock, orderLockSessionId,
  type LockResult
} from '../lib/orderLockService';

export interface OrderLock {
  id: string;
  order_id: string;
  user_id: string;
  user_name: string;
  locked_at: string;
  expires_at: string;
  session_id: string;
}

export function useOrderLocks() {
  const { user } = useAuth();
  const [locks, setLocks] = useState<OrderLock[]>([]);
  const sessionId = orderLockSessionId;
  const userId = user?.id;
  const userName = user?.name || 'Usuario';

  const fetchLocks = useCallback(async () => {
    const { data, error } = await supabase.from('order_locks').select('*')
      .gt('expires_at', new Date().toISOString());
    if (error) {
      console.error('Error fetching locks:', error);
      return;
    }
    setLocks(data || []);
  }, []);

  const createLock = useCallback(async (orderId: string): Promise<LockResult> => {
    if (!userId) return { acquired: false, reason: 'error', message: 'Inicia sesión para abrir el pedido.' };
    const result = await acquireOrderLock(supabase, orderId, { userId, userName, sessionId });
    await fetchLocks();
    return result;
  }, [userId, userName, sessionId, fetchLocks]);

  const extendLock = useCallback(async (orderId: string): Promise<boolean> => {
    if (!userId) return false;
    try {
      return await renewOrderLock(supabase, orderId, { userId, userName, sessionId });
    } catch (error) {
      console.error('Error renovando bloqueo:', error);
      return false;
    }
  }, [userId, userName, sessionId]);

  const releaseLock = useCallback(async (orderId: string) => {
    if (!userId) return;
    await releaseOrderLock(supabase, orderId, { userId, userName, sessionId });
    setLocks(prev => prev.filter(lock => !(lock.order_id === orderId && lock.session_id === sessionId)));
  }, [userId, userName, sessionId]);

  const cleanupUserLocks = useCallback(async () => {
    if (!userId) return;
    const { error } = await supabase.from('order_locks').delete()
      .eq('user_id', userId).eq('session_id', sessionId);
    if (error) console.warn('No se pudieron liberar los bloqueos de esta sesión:', error);
  }, [userId, sessionId]);

  useEffect(() => {
    if (!userId) return;
    // Keepalive survives navigation/reload. Never release other tabs/cajas using
    // the same login, and do not skip pagehide just because the page is hidden.
    let accessToken: string | undefined;
    void supabase.auth.getSession().then(({ data }: any) => { accessToken = data.session?.access_token; });
    const { data: listener } = supabase.auth.onAuthStateChange((_event: any, session: any) => {
      accessToken = session?.access_token;
    });
    const onPageHide = (event: PageTransitionEvent) => {
      if (event.persisted || !accessToken) return;
      const url = new URL(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/order_locks`);
      url.searchParams.set('user_id', `eq.${userId}`);
      url.searchParams.set('session_id', `eq.${sessionId}`);
      void fetch(url, {
        method: 'DELETE', keepalive: true,
        headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` }
      }).catch(() => { /* The short lease expires if the browser cannot send cleanup. */ });
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      listener.subscription.unsubscribe();
      window.removeEventListener('pagehide', onPageHide);
      void cleanupUserLocks();
    };
  }, [userId, sessionId, cleanupUserLocks]);

  useEffect(() => {
    void fetchLocks();
    const interval = setInterval(() => void fetchLocks(), 30000);
    const subscription = supabase.channel(`order_locks_changes-${sessionId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_locks' },
        () => void fetchLocks()).subscribe();
    return () => {
      clearInterval(interval);
      void supabase.removeChannel(subscription);
    };
  }, [fetchLocks, sessionId]);

  const isOrderLocked = (orderId: string): { locked: boolean; lockedBy?: string } => {
    const lock = locks.find(l => l.order_id === orderId && new Date(l.expires_at).getTime() > Date.now());
    if (!lock || (lock.user_id === userId && lock.session_id === sessionId)) return { locked: false };
    return { locked: true, lockedBy: lock.user_name };
  };

  return { locks, createLock, extendLock, releaseLock, cleanupUserLocks, isOrderLocked, sessionId };
}
