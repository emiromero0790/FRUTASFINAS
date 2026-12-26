import { useState, useEffect, useCallback, useRef } from 'react';
import { POSOrder, POSOrderItem, POSClient } from '../types/pos';
import { useAuth } from '../context/AuthContext';
import { useOrderLocks } from './useOrderLocks';
import { newPOSOrder } from '../utils/posOrders';

interface OrderTab {
  id: string;
  order: POSOrder;
  isActive: boolean;
  isLocked?: boolean;
  lockedBy?: string;
  hasUnsavedChanges?: boolean;
  /** Pestaña recuperada al recargar la página: falta apartar el pedido en esta sesión. */
  relockAfterReload?: boolean;
}

export function usePOSTabs() {
  const { user } = useAuth();
  const { createLock, releaseLock, extendLock } = useOrderLocks();
  // Antes se abría aquí una segunda copia completa del punto de venta (que
  // volvía a bajar catálogo, clientes y ventas) solo para crear pedidos nuevos.
  const initializeOrder = useCallback(
    (clientName: string = 'Cliente General', clientId: string | null = null) =>
      newPOSOrder(user?.id, clientName, clientId),
    [user?.id]
  );
  
  const [tabs, setTabs] = useState<OrderTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const openingOrders = useRef(new Set<string>());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  // Las pestañas se guardan en esta ventana del navegador (sessionStorage): al
  // recargar la página (F5) se recuperan los pedidos que estaban en captura.
  const storageKey = `posTabs:${user?.id || 'anon'}`;

  // Initialize with first tab (or the ones saved before a reload)
  useEffect(() => {
    if (tabs.length === 0) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        const savedTabs: OrderTab[] = Array.isArray(saved?.tabs)
          ? saved.tabs.filter((t: any) => t && t.id && t.order && Array.isArray(t.order.items))
          : [];
        if (savedTabs.length > 0) {
          const activeId = savedTabs.some(t => t.id === saved.activeTabId) ? saved.activeTabId : savedTabs[0].id;
          setTabs(savedTabs.map(t => ({
            ...t, isActive: t.id === activeId, isLocked: false, lockedBy: undefined,
            relockAfterReload: !t.order.id.startsWith('temp-')
          })));
          setActiveTabId(activeId);
          return;
        }
      } catch {
        // Datos guardados dañados: se empieza con una pestaña nueva.
      }
      createNewTab();
    }
  }, []);

  useEffect(() => {
    if (tabs.length === 0) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({
        activeTabId,
        tabs: tabs.map(t => ({ id: t.id, order: t.order, isActive: t.isActive, hasUnsavedChanges: t.hasUnsavedChanges }))
      }));
    } catch {
      // Sin espacio en el navegador: no se guardan, pero el punto de venta sigue funcionando.
    }
  }, [tabs, activeTabId, storageKey]);

  const createNewTab = useCallback(() => {
    const newOrder = initializeOrder('Cliente General', null);
    const tabId = `tab-${Date.now()}`;
    
    const newTab: OrderTab = {
      id: tabId,
      order: newOrder,
      isActive: true,
      isLocked: false,
      hasUnsavedChanges: false
    };

    setTabs(prev => {
      const updatedTabs = prev.map(tab => ({ ...tab, isActive: false }));
      return [...updatedTabs, newTab];
    });
    
    setActiveTabId(tabId);
    return newTab;
  }, [initializeOrder]);

  const openOrderInTab = useCallback(async (order: POSOrder): Promise<boolean> => {
    // Check if order is already open in a tab
    const existingTab = tabs.find(tab => tab.order.id === order.id);
    if (existingTab) {
      if (!order.id.startsWith('temp-')) {
        const result = await createLock(order.id);
        if (!result.acquired) {
          alert(result.message);
          return false;
        }
      }
      setTabs(prev => prev.map(tab => ({
        ...tab, isActive: tab.id === existingTab.id,
        isLocked: tab.id === existingTab.id ? false : tab.isLocked
      })));
      setActiveTabId(existingTab.id);
      return true;
    }

    if (openingOrders.current.has(order.id)) return false;
    openingOrders.current.add(order.id);
    try {
    // Skip locking for temp orders (new orders or edited orders)
    const isTempOrder = order.id.startsWith('temp-');
    
    if (!isTempOrder) {
      // Ask the server, not a possibly stale realtime/cache snapshot.
      const result = await createLock(order.id);
      if (!result.acquired) {
        alert(result.message);
        return false;
      }
    }

    // Create new tab with the order
    const tabId = `tab-${Date.now()}`;
    const newTab: OrderTab = {
      id: tabId,
      order: order,
      isActive: true,
      isLocked: false,
      hasUnsavedChanges: isTempOrder // Mark temp orders as having unsaved changes
    };

    setTabs(prev => {
      const updatedTabs = prev.map(tab => ({ ...tab, isActive: false }));
      return [...updatedTabs, newTab];
    });
    
    setActiveTabId(tabId);
    return true;
    } finally {
      openingOrders.current.delete(order.id);
    }
  }, [tabs, createLock]);

  const ensureActiveOrderLock = useCallback(async (): Promise<boolean> => {
    const tab = tabs.find(t => t.id === activeTabId);
    if (!tab || tab.order.id.startsWith('temp-')) return true;
    const result = await createLock(tab.order.id);
    setTabs(prev => prev.map(t => t.id === tab.id
      ? { ...t, isLocked: !result.acquired } : t));
    if (!result.acquired) alert(result.message);
    return result.acquired;
  }, [tabs, activeTabId, createLock]);

  const switchTab = useCallback((tabId: string) => {
    setTabs(prev => prev.map(tab => ({
      ...tab,
      isActive: tab.id === tabId
    })));
    setActiveTabId(tabId);

    // Extend lock for the order if it exists
    const tab = tabs.find(t => t.id === tabId);
    if (tab && tab.order.id && tab.order.id.startsWith('temp-') === false) {
      void extendLock(tab.order.id).then(retained => {
        setTabs(prev => prev.map(t => t.id === tabId ? { ...t, isLocked: !retained } : t));
      });
    }
  }, [tabs, extendLock]);

  const closeTab = useCallback(async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId);
    
    // Release lock if order exists in database
    if (tab && tab.order.id && !tab.order.id.startsWith('temp-')) {
      // Release lock immediately and wait for completion
      try {
        await releaseLock(tab.order.id);
        console.log(`Lock released immediately for order ${tab.order.id}`);
      } catch (err) {
        console.error('Error releasing lock:', err);
      }
    }

    setTabs(prev => {
      const updatedTabs = prev.filter(t => t.id !== tabId);
      
      // If closing active tab, switch to another tab
      if (tabId === activeTabId) {
        if (updatedTabs.length > 0) {
          const newActiveTab = updatedTabs[updatedTabs.length - 1];
          newActiveTab.isActive = true;
          setActiveTabId(newActiveTab.id);
        } else {
          // Create new tab if no tabs left
          const newOrder = initializeOrder('Cliente General', null);
          const newTabId = `tab-${Date.now()}`;
          const newTab: OrderTab = {
            id: newTabId,
            order: newOrder,
            isActive: true,
            isLocked: false,
            hasUnsavedChanges: false
          };
          setActiveTabId(newTabId);
          return [newTab];
        }
      }
      
      return updatedTabs;
    });
  }, [tabs, activeTabId, releaseLock, initializeOrder]);

  const updateActiveOrder = useCallback((updatedOrder: POSOrder) => {
    setTabs(prev => prev.map(tab => 
      tab.id === activeTabId 
        ? { ...tab, order: updatedOrder, hasUnsavedChanges: true }
        : tab
    ));
  }, [activeTabId]);

  const markTabAsSaved = useCallback((tabId: string) => {
    setTabs(prev => prev.map(tab => 
      tab.id === tabId 
        ? { ...tab, hasUnsavedChanges: false }
        : tab
    ));
  }, []);

  const getActiveOrder = useCallback((): POSOrder | null => {
    const activeTab = tabs.find(tab => tab.id === activeTabId);
    return activeTab?.order || null;
  }, [tabs, activeTabId]);

  const getActiveClient = useCallback((): POSClient | null => {
    const activeOrder = getActiveOrder();
    if (!activeOrder?.client_id) return null;
    
    // Get the actual client data from the clients array
    // This needs to be passed from the parent component that has access to clients
    return null; // Will be handled by parent component
  }, [getActiveOrder]);

  // Every open saved-order tab owns a lease, not just the selected tab.
  useEffect(() => {
    let cancelled = false;
    const renew = async () => {
      for (const tab of tabsRef.current) {
        if (tab.order.id && !tab.order.id.startsWith('temp-') && !tab.isLocked) {
          // Una pestaña recuperada al recargar (F5 o Ctrl+Shift+R) todavía no tiene
          // apartado en esta sesión: se aparta si ninguna otra caja lo tiene. Si otra
          // caja lo tiene, se pausa la edición como siempre.
          const retained = tab.relockAfterReload
            ? (await createLock(tab.order.id)).acquired
            : await extendLock(tab.order.id);
          if (!cancelled && (tab.relockAfterReload || !retained)) {
            setTabs(prev => prev.map(t => t.id === tab.id
              ? { ...t, relockAfterReload: false, isLocked: t.isLocked || !retained }
              : t));
          }
        }
      }
    };
    // Las pestañas recuperadas al recargar se apartan enseguida, sin esperar 30 s.
    const firstRenew = setTimeout(() => void renew(), 3000);
    const interval = setInterval(() => void renew(), 30000);
    const onFocus = () => void renew();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearTimeout(firstRenew);
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [extendLock, createLock]);

  return {
    tabs,
    activeTabId,
    createNewTab,
    openOrderInTab,
    switchTab,
    closeTab,
    updateActiveOrder,
    markTabAsSaved,
    getActiveOrder,
    getActiveClient,
    ensureActiveOrderLock
  };
}