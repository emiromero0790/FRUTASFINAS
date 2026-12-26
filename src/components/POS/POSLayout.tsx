import React, { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useOnlineStatus } from '../../context/OnlineStatusContext';
import { POSMenuBar } from './POSMenuBar';
import { POSOrderTabs } from './POSOrderTabs';
import { POSOrderPanel } from './POSOrderPanel';
import { supabase } from '../../lib/supabase';
import { POSProductPanel } from './POSProductPanel';
import { POSPaymentModal } from './POSPaymentModal';
import { POSOrdersModal } from './POSOrdersModal';
import { POSCashModal } from './POSCashModal';
import { POSTaraModal } from './POSTaraModal';
import { POSCreditPaymentsModal } from './POSCreditPaymentsModal';
import { POSAdvancesModal } from './POSAdvancesModal';
import { POSCashCutsModal } from './POSCashCutsModal';
import { POSCashMovementsModal } from './POSCashMovementsModal';
import { POSRemisionesModal } from './POSRemisionesModal';
import { POSValesModal } from './POSValesModal';
import { POSClientesCreditoModal } from './POSClientesCreditoModal';
import { POSPrintPricesModal } from './POSPrintPricesModal';
import { POSCollectOrderModal } from './POSCollectOrderModal';
import { POSWarehouseModal } from './POSWarehouseModal';
import { usePOS } from '../../hooks/usePOS';
import { usePOSTabs } from '../../hooks/usePOSTabs';
import { useAutoSync } from '../../hooks/useAutoSync';
import { POSProduct, POSClient, POSOrder, POSOrderItem } from '../../types/pos';
import { queueOfflineSale, clearPendingSales } from '../../db/indexeddb';
import { v4 as uuidv4 } from 'uuid';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX, getMexicoCityDateString } from '../../utils/timezone';
import { newId, saleFolio } from '../../utils/ids';
import { removeSale, findSaleReturns } from '../../utils/saleRemoval';
import { registerSaleTransfer } from '../../utils/bankMovement';
import { confirmDialog } from '../Common/AppDialogs';
import { ticketItemsText, compactTicket, centerText } from '../../utils/ticketItems';
import { mergeByProduct } from '../../utils/orderLines';
import { money } from '../../utils/money';

// Helper function to upload ticket to Supabase Storage
const uploadTicketToStorage = async (saleId: string, ticketContent: string, ticketType: 'regular' | 'credit_client' | 'credit_caja' | 'pre' = 'regular') => {
  if (!saleId || !ticketContent) {
    console.warn('⚠️ uploadTicketToStorage: saleId o ticketContent vacío, se omite subida.', { saleId: saleId || 'VACIO', contentLength: ticketContent?.length || 0 });
    return;
  }
  let fileName: string;
  switch (ticketType) {
    case 'credit_client':
      fileName = `Ticket_Credito_Cliente_${saleId}.txt`;
      break;
    case 'credit_caja':
      fileName = `Ticket_Credito_Caja_${saleId}.txt`;
      break;
    case 'pre':
      fileName = `PreTicket_${saleId}.txt`;
      break;
    default:
      fileName = `Ticket_${saleId}.txt`;
  }
  try {
    const ticketBlob = new Blob([ticketContent], { type: 'text/plain;charset=utf-8' });
    const { error } = await supabase.storage
      .from('Tickets')
      .upload(fileName, ticketBlob, {
        contentType: 'text/plain;charset=utf-8',
        upsert: true
      });
    if (error) {
      console.error(`❌ Error subiendo ticket ${fileName}:`, error.message, error);
    } else {
      console.log(`✅ Ticket subido exitosamente: ${fileName}`);
    }
  } catch (err) {
    console.error(`❌ Excepción subiendo ticket ${fileName}:`, err);
  }
};

export function POSLayout() {
  const {
    products,
    clients,
    orders,
    ordersSince,
    cashRegister,
    loading,
    addItemToOrder,
    removeItemFromOrder,
    updateItemQuantity,
    updateItemTara,
    updateItemPrice,
    saveOrder,
    openCashRegister,
    closeCashRegister,
    updateProductPrices,
    getEffectivePrice,
    refetch,
    refreshChanged,
    processPayment
  } = usePOS();

  const { isOnline, pendingSalesCount, syncStatus, triggerSync, registerSyncCallback } = useOnlineStatus();
  const { user } = useAuth();
  
  // Ref to track isOnline in event handlers
  const isOnlineRef = useRef(isOnline);
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  // Register callback to refresh products after sync completes
  useEffect(() => {
    const unregister = registerSyncCallback(() => {
      console.log('🔄 Sincronización completada - refrescando productos...');
      refreshChanged();
    });
    return unregister;
  }, [registerSyncCallback, refreshChanged]);

  // Also watch for sync status changes to auto-refetch when sync finishes
  const prevSyncingRef = useRef(syncStatus.isSyncing);
  useEffect(() => {
    // When isSyncing goes from true to false, refetch products
    if (prevSyncingRef.current === true && syncStatus.isSyncing === false) {
      console.log('🔄 Sincronización automática completada - refrescando productos...');
      refreshChanged();
    }
    prevSyncingRef.current = syncStatus.isSyncing;
  }, [syncStatus.isSyncing, refreshChanged]);

  const {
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
  } = usePOSTabs();
  const activeOrderLocked = !!tabs.find(tab => tab.id === activeTabId)?.isLocked;

  
  // Get the actual client data based on the active order
  const getActiveClientData = (): POSClient | null => {
    const activeOrder = getActiveOrder();
    if (!activeOrder?.client_id || activeOrder.client_id === 'general') {
      // Return Cliente General data
      return {
        id: 'general',
       name: 'Cliente General',
        rfc: 'XAXX010101000',
        credit_limit: 0,
        balance: 0,
       default_price_level: 1,
        zone: 'General'
      };
    }
    
    const clientData = clients.find(c => c.id === activeOrder.client_id);
    console.log('Active client data:', clientData);
    return clientData || null;
  };

  const currentOrder = getActiveOrder();
  const selectedClient = getActiveClientData();

  const [selectedPriceLevel, setSelectedPriceLevel] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const showOrdersModalRef = useRef(false);
  showOrdersModalRef.current = showOrdersModal;
  const [showCashModal, setShowCashModal] = useState(false);
  const [showTaraModal, setShowTaraModal] = useState(false);
  // Renglón del pedido cuya tara se está revisando con el botón de tara.
  const [taraEditItem, setTaraEditItem] = useState<POSOrderItem | null>(null);
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [currentDistributionIndex, setCurrentDistributionIndex] = useState(0);
  const [distributionProducts, setDistributionProducts] = useState<any[]>([]);
  const [warehouseDistributionData, setWarehouseDistributionData] = useState<Record<string, Array<{warehouse_id: string; warehouse_name: string; quantity: number}>>>({});
  const [showCreditPaymentsModal, setShowCreditPaymentsModal] = useState(false);
  const [showAdvancesModal, setShowAdvancesModal] = useState(false);
  const [showCashCutsModal, setShowCashCutsModal] = useState(false);
  const [showCashMovementsModal, setShowCashMovementsModal] = useState(false);
  const [showRemisionesModal, setShowRemisionesModal] = useState(false);
  const [showValesModal, setShowValesModal] = useState(false);
  const [showClientesCreditoModal, setShowClientesCreditoModal] = useState(false);
  const [showPrintPricesModal, setShowPrintPricesModal] = useState(false);
  const [showCollectOrderModal, setShowCollectOrderModal] = useState(false);
  const [showOfflineWarningModal, setShowOfflineWarningModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<POSProduct | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [quantity, setQuantity] = useState(1);
  // Cada nota (pestaña) tiene su propio buscador de productos y su cantidad: al
  // cambiar de nota se guarda lo escrito en la anterior y se recupera lo de la
  // nueva (vacío en una nota nueva).
  const productInputByTab = useRef<Record<string, { searchTerm: string; quantity: number }>>({});
  const productInputTabId = useRef('');
  const [tabInputSignal, setTabInputSignal] = useState(0);
  useEffect(() => {
    const previousTabId = productInputTabId.current;
    if (previousTabId === activeTabId) return;
    productInputTabId.current = activeTabId;
    if (previousTabId && tabs.some(tab => tab.id === previousTabId)) {
      productInputByTab.current[previousTabId] = { searchTerm, quantity };
    }
    // Las notas cerradas ya no guardan nada.
    for (const tabId of Object.keys(productInputByTab.current)) {
      if (!tabs.some(tab => tab.id === tabId)) delete productInputByTab.current[tabId];
    }
    const saved = productInputByTab.current[activeTabId];
    setSearchTerm(saved?.searchTerm ?? '');
    setQuantity(saved?.quantity ?? 1);
    setTabInputSignal(signal => signal + 1);
  }, [activeTabId]);
  const [lastOrder, setLastOrder] = useState<any>(null);
  const [showCreditAuthModal, setShowCreditAuthModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [pendingAction, setPendingAction] = useState<'save' | 'pay' | null>(null);
  const [pendingPaymentData, setPendingPaymentData] = useState<any>(null);
  const [warehouseDistributions, setWarehouseDistributions] = useState<Record<string, Array<{warehouse_id: string; warehouse_name: string; quantity: number}>>>({});
  const [showNoCajaAlert, setShowNoCajaAlert] = useState(false);

  const handleOpenPaymentModal = async () => {
    if (!cashRegister) {
      setShowNoCajaAlert(true);
      return;
    }
    if (await ensureActiveOrderLock()) setShowPaymentModal(true);
  };

  // Handle browser back button for POS
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      // Prevent default back navigation
      event.preventDefault();
      
      // Redirect to login
      window.location.href = '/login';
    };

    // Add event listener for browser back button
    window.addEventListener('popstate', handlePopState);
    
    // Push a state to handle back button
    window.history.pushState(null, '', window.location.pathname);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Auto-sync for real-time updates: solo se baja lo que cambió. Con la
  // ventana de pedidos abierta, la lista de ventas se baja completa.
  useAutoSync({
    onDataUpdate: changed => refreshChanged(changed, { fullOrders: showOrdersModalRef.current }),
    interval: 5000, // 5 seconds for real-time feel
    tables: ['sales', 'products', 'clients']
  });

  // Update last order when orders change
  useEffect(() => {
    if (orders.length > 0) {
      const latest = orders[0];
      
      // Get products from the latest order
      const products = latest.items.map(item => ({
        name: item.product_name,
        quantity: item.quantity
      }));
      
      setLastOrder({
        id: latest.id,
        client_name: latest.client_name,
        total: latest.total,
        items_count: latest.items.length,
        products: products,
        date: latest.created_at,
        status: latest.status
      });
    }
  }, [orders]);

  // Keyboard shortcuts
  useEffect(() => {
    // Listen for warehouse distribution start event
    const handleStartWarehouseDistribution = (event: CustomEvent) => {
      const order = event.detail.order;
      if (order && order.items.length > 0) {
        // If offline, skip warehouse modal and use BODEGA by default
        if (!isOnlineRef.current) {
          console.log('📴 Offline mode: Skipping warehouse modal, using BODEGA by default');
          
          // Create automatic distribution using BODEGA for all products
          const autoDistribution: Record<string, Array<{ warehouse_id: string; warehouse_name: string; quantity: number }>> = {};
          
          mergeByProduct(order.items as Array<{ product_id: string; quantity: number }>).forEach((item: any) => {
            autoDistribution[item.product_id] = [{
              warehouse_id: 'BODEGA_OFFLINE', // Will be resolved during sync
              warehouse_name: 'BODEGA',
              quantity: item.quantity
            }];
          });
          
          // Store distribution and proceed to payment
          setWarehouseDistributionData(autoDistribution);
          localStorage.setItem('warehouseDistribution', JSON.stringify(autoDistribution));
          
          console.log('🚀 Auto-distributed ALL products to BODEGA (offline):', autoDistribution);
          
          // Open payment modal directly
          handleOpenPaymentModal();
          return;
        }
        
        // Online mode: Prepare products with complete product data for warehouse modal
        const productsForDistribution = order.items.map((item: any) => {
          const fullProduct = products.find(p => p.id === item.product_id);
          if (!fullProduct) {
            console.error('Product not found for item:', item);
            return null;
          }
          return {
            ...fullProduct,
            order_item_quantity: item.quantity
          };
        }).filter(Boolean);
        
        setDistributionProducts(productsForDistribution);
        setCurrentDistributionIndex(0);
        setWarehouseDistributionData({});
        localStorage.removeItem('warehouseDistribution');
        setShowWarehouseModal(true);
      }
    };

    window.addEventListener('startWarehouseDistribution', handleStartWarehouseDistribution as EventListener);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5') {
        e.preventDefault();
        document.getElementById('product-search')?.focus();
      } else if (e.key === 'F12') {
        e.preventDefault();
        if (currentOrder && currentOrder.items.length > 0 && !showPaymentModal && !showWarehouseModal) {
          window.dispatchEvent(new CustomEvent('startWarehouseDistribution', {
            detail: { order: currentOrder }
          }));
        }
      } else if (e.key === 'Escape') {
        setShowPaymentModal(false);
        setShowOrdersModal(false);
        setShowCashModal(false);
        setShowTaraModal(false);
        setShowWarehouseModal(false);
        setShowCashMovementsModal(false);
        setShowCreditPaymentsModal(false);
        setShowAdvancesModal(false);
        setShowCashCutsModal(false);
        localStorage.removeItem('warehouseDistribution');
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('startWarehouseDistribution', handleStartWarehouseDistribution as EventListener);
    };
  }, [currentOrder, showPaymentModal, showWarehouseModal]);

  // Después de agregar un producto, la cantidad y el buscador quedan vacíos para
  // el siguiente. Con mouse y teclado el cursor vuelve a la cantidad; en
  // pantallas táctiles no, para no abrir el teclado en cada producto.
  const [productAddedCount, setProductAddedCount] = useState(0);
  const clearProductSearch = () => {
    setSearchTerm('');
    setQuantity(1);
    setProductAddedCount(count => count + 1);
    if (window.matchMedia?.('(pointer: fine)').matches) {
      setTimeout(() => document.getElementById('product-quantity')?.focus(), 0);
    }
  };

  const handleAddProduct = (product: POSProduct) => {
    try {
      if (quantity > 0) {
        // Check if cash register is open
        if (!cashRegister) {
          setShowNoCajaAlert(true);
          return;
        }

        // Check if client is selected
        if (!selectedClient) {
          alert('Debe seleccionar un cliente antes de agregar productos');
          return;
        }
        
        // Todos los productos pasan por la pantalla de tara. Los que no usan
        // tara la abren ya con SIN TARA, los kilos de CANTIDAD y el cursor en
        // Cantidad de Cajas.
        setSelectedProduct(product);
        setShowTaraModal(true);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al agregar producto');
    }
  };

  const handleSelectClient = (client: POSClient) => {
    // Update the price level to match client's default
    setSelectedPriceLevel(client.default_price_level);
    if (currentOrder) {
      const updatedOrder = { ...currentOrder, client_id: client.id, client_name: client.name };
      updateActiveOrder(updatedOrder);
    }
  };

  const handleRemoveItem = (itemId: string) => {
    if (currentOrder) {
      const updatedOrder = removeItemFromOrder(currentOrder, itemId);
      updateActiveOrder(updatedOrder);
    }
  };

  const handleUpdateQuantity = (itemId: string, newQuantity: number) => {
    if (currentOrder) {
      try {
        // Ensure quantity is properly formatted for decimal support
        const updatedOrder = updateItemQuantity(currentOrder, itemId, newQuantity);
        updateActiveOrder(updatedOrder);
      } catch (err) {
        alert(err instanceof Error ? err.message : 'Error al actualizar cantidad');
      }
    }
  };

  const handleUpdateItemPrice = (itemId: string, priceLevel: 1 | 2 | 3 | 4 | 5, customPrice?: number) => {
    if (currentOrder) {
      try {
        const updatedOrder = updateItemPrice(currentOrder, itemId, priceLevel, customPrice);
        updateActiveOrder(updatedOrder);
      } catch (err) {
        alert(err instanceof Error ? err.message : 'Error al actualizar precio');
      }
    }
  };
  // Evita cobrar dos veces el mismo pedido si se confirma de nuevo mientras se procesa.
  const payingRef = useRef(false);
  // Devuelve true solo si la venta quedó cobrada: entonces la ventana de cobro
  // descuenta los vales y anticipos usados.
  const handlePayOrder = async (paymentData: any): Promise<boolean> => {
    if (payingRef.current) {
      alert('Ya se está procesando un cobro. Espere a que termine.');
      return false;
    }
    payingRef.current = true;
    try {
      return await payOrder(paymentData);
    } finally {
      payingRef.current = false;
    }
  };

  const payOrder = async (paymentData: any): Promise<boolean> => {
    if (!currentOrder) return false;
    if (currentOrder.edit_of && !isOnlineRef.current) {
      alert('Sin conexión no se puede cobrar una venta en edición: la original debe cancelarse al mismo tiempo. Intente cuando vuelva la conexión.');
      return false;
    }
    // Copia del pedido para terminar la edición aunque la pestaña ya se haya cerrado.
    const orderBeingPaid = currentOrder;
    // A partir de que empieza el cobro, un error puede dejar la venta a medias.
    let chargeStarted = false;
    if (!(await ensureActiveOrderLock())) return false;

    // Prepare products for warehouse distribution with complete product data
    const productsForDistribution = currentOrder.items.map(item => {
      const fullProduct = products.find(p => p.id === item.product_id);
      if (!fullProduct) {
        console.error('Product not found for item:', item);
        return null;
      }
      return {
        ...fullProduct,
        order_item_quantity: item.quantity
      };
    }).filter(Boolean);

    try {
      // Clear any pending auth state when starting payment process
      setPendingAction(null);
      setPendingPaymentData(null);
      
      // OFFLINE PAYMENT PROCESSING
      if (!isOnlineRef.current) {
        console.log('📴 Procesando pago OFFLINE');
        
        // Only allow cash, card, transfer, and credit payments offline (no vales, anticipos)
        if (paymentData.method !== 'cash' && paymentData.method !== 'card' && paymentData.method !== 'transfer' && paymentData.method !== 'credit') {
          alert('⚠️ Sin conexión: Solo se permiten pagos en efectivo, tarjeta, transferencia o crédito cuando estás offline. Los pagos con vales o anticipos requieren conexión a internet.');
          return false;
        }
        
        // Get warehouse distribution from localStorage (set by offline bypass)
        const warehouseDistribution = JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
        
        // Prepare offline sale data
        // Note: client_id must be null for Cliente General, not 'general' string (UUID validation)
        const clientId = currentOrder.client_id && currentOrder.client_id !== 'general' ? currentOrder.client_id : null;
        const isCredit = paymentData.method === 'credit';
        
        // NOTE: For credit sales, we do NOT update the client balance in IndexedDB
        // The balance will be updated in Supabase when the sale syncs online
        // This ensures we add to the CURRENT balance in Supabase, not a stale offline value
        if (isCredit) {
          console.log('📴 Venta a crédito offline - El balance se actualizará al sincronizar');
        }
        
        const offlineSale = {
          uuid: uuidv4(),
          client_id: clientId,
          client_name: currentOrder.client_name || 'Cliente General',
          user_id: user?.id || null,
          user_name: user?.name || user?.email || 'Usuario Offline',
          total: currentOrder.total,
          payment_method: paymentData.method,
          payment_reference: paymentData.method === 'transfer' ? paymentData.bankAccount?.banco : undefined,
          status: isCredit ? 'pending' : 'paid',
          items: currentOrder.items.map(item => ({
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            total: item.total,
            warehouse_id: warehouseDistribution[item.product_id]?.[0]?.warehouse_id || 'BODEGA_OFFLINE',
            warehouse_name: warehouseDistribution[item.product_id]?.[0]?.warehouse_name || 'BODEGA'
          })),
          warehouse_distribution: warehouseDistribution,
          created_at: new Date().toISOString(),
          is_credit: isCredit
        };
        
        // Queue the sale for offline storage
        await queueOfflineSale(offlineSale);
        
        // Update UI
        setLastOrder({
          id: offlineSale.uuid,
          client_name: currentOrder.client_name,
          total: currentOrder.total,
          items_count: currentOrder.items.length,
          date: new Date().toISOString(),
          status: isCredit ? 'pending' : 'paid'
        });
        
        // Clear the order
        markTabAsSaved(activeTabId);
        closeTab(activeTabId);
        setShowPaymentModal(false);
        
        // Clear warehouse distribution from localStorage
        localStorage.removeItem('warehouseDistribution');
        
        // Trigger sync check (will show pending count)
        triggerSync();
        
        const successMessage = isCredit 
          ? '✅ Venta a crédito guardada offline - Se sincronizará automáticamente cuando haya conexión'
          : '✅ Venta guardada offline - Se sincronizará automáticamente cuando haya conexión';
        alert(successMessage);
        return true;
      }
      
      // COBRO EN LÍNEA. Siempre se guarda primero el pedido tal como está en la pestaña
      // (así se cobra lo que se ve) y después se cobra sobre ese registro.
      // Si una copia en edición ya se había cobrado (un intento anterior que falló
      // al final), solo falta reemplazar la venta original.
      if (orderBeingPaid.edit_of && !orderBeingPaid.id.startsWith('temp-')) {
        const { data: copyNow } = await supabase.from('sales').select('status').eq('id', orderBeingPaid.id).maybeSingle();
        if (copyNow && copyNow.status !== 'saved' && copyNow.status !== 'draft') {
          await completeEdit(orderBeingPaid, orderBeingPaid.id);
          markTabAsSaved(activeTabId);
          closeTab(activeTabId);
          setShowPaymentModal(false);
          alert(`La venta corregida #${saleFolio(orderBeingPaid.id)} ya estaba cobrada. Se terminó de reemplazar la venta original.`);
          return false;
        }
      }
      // Si a la original le hicieron una devolución mientras se editaba, ya no se puede reemplazar.
      if (orderBeingPaid.edit_of) {
        const originalReturns = await findSaleReturns(orderBeingPaid.edit_of.id);
        if (originalReturns.length > 0) {
          alert(`La venta original #${orderBeingPaid.edit_of.ref} recibió devoluciones (${originalReturns.join(', ')}) mientras se editaba. Ya no se puede reemplazar: cierre esta copia y consulte al administrador.`);
          return false;
        }
      }
      {
        // For new orders, save first then process payment
        // Check if payment method is vales OR if vales were selected with the unified design
        const hasValesSelected = paymentData.method === 'vales' || (paymentData.totalValesAmount && paymentData.totalValesAmount > 0);
        if (hasValesSelected) {
          const savedOrder = await saveOrder(currentOrder, paymentData.stockOverride);
          updateActiveOrder(savedOrder);
          const actualValeAmount = paymentData.valeAmount || paymentData.totalValesAmount || 0;
          const actualCashAmount = paymentData.cashAmount || 0;
          chargeStarted = true;
          const result = await processPayment(savedOrder.id, {
            amount: currentOrder.total,
            method: 'vales',
            reference: paymentData.reference,
            stockOverride: paymentData.stockOverride,
            selectedVale: paymentData.selectedVale,
            selectedVales: paymentData.selectedVales,
            valeAmount: actualValeAmount,
            cashAmount: actualCashAmount,
            cardAmount: paymentData.cardAmount || 0,
            transferAmount: paymentData.transferAmount || 0,
            creditAmount: paymentData.creditAmount || 0,
            chequeAmount: paymentData.chequeAmount || 0,
            valeComplementMethod: actualCashAmount > 0 ? 'cash' : (paymentData.transferAmount > 0 ? 'transfer' : (paymentData.creditAmount > 0 ? 'credit' : undefined)),
            bankAccount: paymentData.bankAccount,
            cashReceived: paymentData.cashReceived,
            change: paymentData.change,
            ticketPaymentText: paymentData.ticketPaymentText,
            warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}')
          });
          await completeEdit(orderBeingPaid, savedOrder.id);
          registerTransfer(savedOrder.id, paymentData);
          setLastOrder({
            id: savedOrder.id,
            client_name: currentOrder.client_name,
            total: currentOrder.total,
            items_count: currentOrder.items.length,
            date: new Date().toISOString(),
            status: result.newStatus
          });
          markTabAsSaved(activeTabId);
          closeTab(activeTabId);
          setShowPaymentModal(false);
          if (paymentData.ticketContent) {
            uploadTicketToStorage(savedOrder.id, paymentData.ticketContent, 'regular');
          }
          if (paymentData.creditTickets) {
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.clientTicket, 'credit_client');
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.cajaTicket, 'credit_caja');
          }
          alert(`✅ Venta de ${money(currentOrder.total)} pagada con vale registrada correctamente`);
        } else if (paymentData.method === 'anticipo' && paymentData.selectedAnticipo || (paymentData.totalAnticiposAmount && paymentData.totalAnticiposAmount > 0)) {
          // For anticipo payments (legacy or unified design), save order first then process with anticipo data
          console.log('🔍 ANTICIPO ROUTE - paymentData received:', {
            method: paymentData.method,
            anticipoCashAmount: paymentData.anticipoCashAmount,
            anticipoCardAmount: paymentData.anticipoCardAmount,
            anticipoTransferAmount: paymentData.anticipoTransferAmount,
            anticipoChequeAmount: paymentData.anticipoChequeAmount,
            anticipoCreditAmount: paymentData.anticipoCreditAmount,
            totalAnticiposAmount: paymentData.totalAnticiposAmount,
            breakdown: paymentData.breakdown
          });
          
          const savedOrder = await saveOrder(currentOrder, paymentData.stockOverride);
          updateActiveOrder(savedOrder);
          
          const anticipoAmount = paymentData.anticipoAmount || (paymentData.selectedAnticipo ? Math.min(paymentData.selectedAnticipo.remaining_amount, currentOrder.total) : 0);
          
          chargeStarted = true;
          
          const result = await processPayment(savedOrder.id, {
            amount: currentOrder.total,
            method: 'anticipo', // Force anticipo method to use correct processing path
            reference: paymentData.reference,
            stockOverride: paymentData.stockOverride,
            selectedAnticipo: paymentData.selectedAnticipo,
            anticipoAmount: anticipoAmount,
            anticipoCashAmount: paymentData.anticipoCashAmount || 0,
            anticipoCardAmount: paymentData.anticipoCardAmount || 0,
            anticipoTransferAmount: paymentData.anticipoTransferAmount || 0,
            anticipoChequeAmount: paymentData.anticipoChequeAmount || 0,
            anticipoCreditAmount: paymentData.anticipoCreditAmount || 0,
            anticipoComplementMethod: paymentData.anticipoComplementMethod || 'mixed',
            bankAccount: paymentData.bankAccount,
            cashReceived: paymentData.cashReceived,
            change: paymentData.change,
            ticketPaymentText: paymentData.ticketPaymentText,
            warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}')
          });
          await completeEdit(orderBeingPaid, savedOrder.id);
          registerTransfer(savedOrder.id, paymentData);

          setLastOrder({
            id: savedOrder.id,
            client_name: currentOrder.client_name,
            total: currentOrder.total,
            items_count: currentOrder.items.length,
            date: new Date().toISOString(),
            status: result.newStatus
          });

          markTabAsSaved(activeTabId);
          closeTab(activeTabId);
          setShowPaymentModal(false);
          
          // Upload tickets to Supabase Storage with real sale ID
          if (paymentData.ticketContent) {
            uploadTicketToStorage(savedOrder.id, paymentData.ticketContent, 'regular');
          }
          if (paymentData.creditTickets) {
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.clientTicket, 'credit_client');
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.cajaTicket, 'credit_caja');
          }

          const complementCash = paymentData.anticipoCashAmount || 0;
          const complementCard = paymentData.anticipoCardAmount || 0;
          const complementTransfer = paymentData.anticipoTransferAmount || 0;
          const complementCheque = paymentData.anticipoChequeAmount || 0;
          const complementCredit = paymentData.anticipoCreditAmount || 0;
          
          if (complementCash > 0 || complementCard > 0 || complementTransfer > 0 || complementCheque > 0 || complementCredit > 0) {
            const parts = [];
            if (complementCash > 0) parts.push(`Efectivo: ${money(complementCash)}`);
            if (complementCard > 0) parts.push(`Tarjeta: ${money(complementCard)}`);
            if (complementTransfer > 0) parts.push(`Transferencia: ${money(complementTransfer)}`);
            if (complementCheque > 0) parts.push(`Cheque: ${money(complementCheque)}`);
            if (complementCredit > 0) parts.push(`Crédito: ${money(complementCredit)}`);
            alert(`✅ Pago con anticipo procesado - ${parts.join(', ')}, Anticipo usado: ${money(anticipoAmount)}`);
          } else {
            alert(`✅ Pago con anticipo procesado - Anticipo cubrió el total: ${money(anticipoAmount)}`);
          }
        } else {
          // For non-vale/non-anticipo payments, save order first then process payment
          const savedOrder = await saveOrder(currentOrder, paymentData.stockOverride);
          
          // Update the active order with the new database ID
          updateActiveOrder(savedOrder);
          
          // Process the payment using the hook
          // Calculate payment amount - exclude vale amounts from cash register totals
          // The breakdown contains the actual cash/card/transfer amounts (WITHOUT vales)
          const valesUsed = paymentData.totalValesAmount || 0;
          const paymentAmount = paymentData.breakdown 
            ? paymentData.breakdown.cash + paymentData.breakdown.card + paymentData.breakdown.transfer + paymentData.breakdown.credit + (paymentData.breakdown.cheque || 0)
            : currentOrder.total - valesUsed;
            
          chargeStarted = true;
            
          const result = await processPayment(savedOrder.id, {
            amount: paymentAmount,
            method: paymentData.method,
            reference: paymentData.reference,
            stockOverride: paymentData.stockOverride,
            breakdown: paymentData.breakdown,
            bankAccount: paymentData.bankAccount,
            cashReceived: paymentData.cashReceived,
            change: paymentData.change,
            ticketPaymentText: paymentData.ticketPaymentText,
            warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}'),
            selectedVale: paymentData.selectedVale,
            valeAmount: paymentData.valeAmount,
            totalValesAmount: paymentData.totalValesAmount
          });
          await completeEdit(orderBeingPaid, savedOrder.id);
          registerTransfer(savedOrder.id, paymentData);
          
          setLastOrder({
            id: savedOrder.id,
            client_name: currentOrder.client_name,
            total: currentOrder.total,
            items_count: currentOrder.items.length,
            date: new Date().toISOString(),
            status: result.newStatus
          });
          
          markTabAsSaved(activeTabId);
          closeTab(activeTabId); // Close the tab after payment
          setShowPaymentModal(false);
          
          // Upload tickets to Supabase Storage with real sale ID
          if (paymentData.ticketContent) {
            uploadTicketToStorage(savedOrder.id, paymentData.ticketContent, 'regular');
          }
          if (paymentData.creditTickets) {
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.clientTicket, 'credit_client');
            uploadTicketToStorage(savedOrder.id, paymentData.creditTickets.cajaTicket, 'credit_caja');
          }
          
          if (paymentData.method === 'credit') {
            alert('✅ Pedido guardado como CRÉDITO - Estado: PENDIENTE');
          } else if (result.newStatus === 'paid') {
            alert('✅ Pago procesado exitosamente - Pedido marcado como PAGADO');
          } else {
            alert(`✅ Abono procesado exitosamente - Saldo restante: ${money(result.newRemainingBalance)}`);
          }
        }
      }
    } catch (err) {
      console.error('Error processing payment:', err);
      alert('Error al procesar el pago' + (err instanceof Error && err.message ? `: ${err.message}` : ''));
      if (chargeStarted) return await settleFailedCharge(orderBeingPaid);
      return false;
    }
    return true;
  };

  const handleEditOrder = async (order: POSOrder) => {
    // Check if order is already open in tabs
    const isAlreadyOpen = tabs.some(tab => tab.order.id === order.id);
    if (isAlreadyOpen) {
      alert('Este pedido ya está abierto en una pestaña. Cierra la pestaña actual o selecciónala para continuar editando.');
      setShowOrdersModal(false);
      return;
    }

    // Check if order is already paid
    if (order.status === 'paid') {
      const confirmed = confirm('Este pedido ya ha sido pagado. ¿Seguro que quieres editarlo?');
      if (!confirmed) {
        return;
      }
    }

    const success = await openOrderInTab(order);
    if (success) {
      setShowOrdersModal(false);
    }
  };

  const handleFullEditSale = async (order: POSOrder) => {
    try {
      // La venta original NO se toca aquí: sigue vigente hasta que se cobre la copia.
      const { data: original, error } = await supabase
        .from('sales')
        .select('id, status, total, amount_paid, remaining_balance')
        .eq('id', order.id)
        .maybeSingle();
      if (error) throw error;
      if (!original) {
        alert('Esta venta ya no existe: pudo haberse cancelado o editado en otra caja. Se actualizará la lista.');
        refetch();
        return;
      }
      if (tabs.some(tab => tab.order.edit_of?.id === order.id)) {
        alert('Esta venta ya se está editando en otra pestaña.');
        setShowOrdersModal(false);
        return;
      }
      // Con devoluciones no se puede reemplazar: el cliente ya recibió ese dinero o saldo.
      const saleReturns = await findSaleReturns(order.id);
      if (saleReturns.length > 0) {
        alert(`La venta #${order.id.slice(-6).toUpperCase()} ya tiene devoluciones (${saleReturns.join(', ')}). No se puede editar porque el cliente ya recibió ese dinero o saldo. Consulte al administrador.`);
        return;
      }
      const alreadyPaid = original.status === 'pending' ? Number(original.amount_paid || 0) : 0;

      const originalRef = order.id.slice(-6).toUpperCase();
      const returns: Record<string, number> = {};
      for (const item of order.items || []) {
        returns[item.product_id] = (returns[item.product_id] || 0) + Number(item.quantity || 0);
      }

      const editedOrder: POSOrder = {
        ...order,
        id: `temp-edit-${Date.now()}`,
        sale_id: newId(),
        edit_of: { id: order.id, ref: originalRef, returns },
        status: 'draft',
        observations: `*** VENTA MODIFICADA *** Venta original: #${originalRef} | Fecha original: ${order.date}${order.observations ? ` | ${order.observations}` : ''}`,
        created_at: new Date().toISOString(),
        date: getMexicoCityDateString(),
        total: order.sale_total ?? order.total
      };

      await openOrderInTab(editedOrder);
      setShowOrdersModal(false);
      alert(`Editando una copia de la venta #${originalRef}. La original sigue vigente y se cancelará solo cuando cobres esta copia. Si cierras la pestaña sin cobrar, no cambia nada.`
        + (alreadyPaid > 0
          ? `\n\nOjo: esta venta a crédito ya tiene pagos por ${money(alreadyPaid)}. Al cobrar la copia, esos pagos se cuentan como devueltos al cliente (salen del corte). Téngalo en cuenta al cobrar.`
          : ''));
    } catch (err) {
      console.error('Error in full edit sale:', err);
      alert('Error al preparar la venta para edición: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    }
  };

  /** Lo que se pagó por transferencia entra a la cuenta bancaria elegida. */
  const registerTransfer = (saleId: string | undefined, paymentData: any) => {
    const amount = Number(paymentData?.transferAmount || paymentData?.breakdown?.transfer || paymentData?.anticipoTransferAmount || 0);
    if (!saleId || !(amount > 0) || !paymentData?.bankAccount?.id) return;
    registerSaleTransfer(saleId, paymentData.bankAccount.id, amount, saleFolio(saleId)).then(ok => {
      if (!ok) alert(`La venta #${saleFolio(saleId)} quedó cobrada, pero la transferencia no se pudo registrar en Movimientos Bancarios. Captúrela en el ERP.`);
    });
  };

  /** Después de cobrar la copia editada, cancela la venta original. */
  const completeEdit = async (order: POSOrder | null | undefined, newSaleId: string | undefined) => {
    if (!order?.edit_of) return;
    try {
      const result = await removeSale(order.edit_of.id, {
        type: 'edited',
        reason: `Editada: reemplazada por la venta #${saleFolio(newSaleId)}`,
        user: { id: user?.id, name: user?.name },
        cajaId: cashRegister?.id || null
      });
      if (result.alreadyGone) {
        alert(`Aviso: la venta original #${order.edit_of.ref} ya no existía cuando se cobró la corregida. Revise que no haya quedado cobrada dos veces.`);
      }
      refetch();
    } catch (err) {
      console.error('Error replacing edited sale:', err);
      alert(`La venta corregida quedó cobrada, pero no se pudo cancelar la original #${order.edit_of.ref}. Cancélela desde Mis Pedidos.`);
    }
  };

  const handleSaveOrder = async () => {
    if (currentOrder) {
      if (currentOrder.edit_of) {
        alert('Una venta en edición no se puede guardar: cóbrela para reemplazar la original, o cierre la pestaña para descartar los cambios.');
        return;
      }
      if (!(await ensureActiveOrderLock())) return;
      try {
        const orderDistributions = Object.keys(warehouseDistributions).length > 0 
          ? warehouseDistributions 
          : (window as any).currentWarehouseDistributions || {};
        
        console.log('Saving order with distributions:', orderDistributions);
        const savedOrder = await saveOrder({ ...currentOrder, status: 'saved' }, false, orderDistributions);
        updateActiveOrder(savedOrder);
        
        if (currentOrder.id.startsWith('temp-')) {
          setWarehouseDistributions(prev => {
            const updated = { ...prev };
            delete updated[currentOrder.id];
            return updated;
          });
        }
        
        const preTicketContent = compactTicket(`
${centerText('DURAN ERP - PUNTO DE VENTA')}
CAJA: ${user?.name || 'POS'}
PEPINO 18-19, CENTRAL DE ABASTOS,
MORELIA, MICHOACAN CP 58118
4433336812 Y 4434270991 WHATS: 4437334131
EMAIL: administracion@duranfrutasfinas.com
==========================
${centerText('PRE-TICKET (PEDIDO GUARDADO)')}

ID VENTA: ${savedOrder.id}
FOLIO: ${savedOrder.id.slice(-6).toUpperCase()}
FECHA: ${formatDateMX(new Date())}
HORA: ${new Date().toLocaleTimeString('es-MX')}

CLIENTE: ${savedOrder.client_name}

--------------------------
${ticketItemsText(savedOrder.items)}
--------------------------

SUBTOTAL: ${money(savedOrder.items.reduce((s: number, i: any) => s + i.total, 0))}
${savedOrder.discount_total > 0 ? `DESCUENTO: -${money(savedOrder.discount_total)}\n` : ''}TOTAL: ${money(savedOrder.total)}

METODO DE PAGO: Pendiente (Guardado)

OBSERVACIONES: ${savedOrder.observations || 'ninguna'}

LE ATENDIO: ${user?.name || 'Usuario'}

==========================
${centerText('PEDIDO GUARDADO - PENDIENTE DE COBRO')}
${centerText('SISTEMA ERP DURAN')}
        `);
        
        uploadTicketToStorage(savedOrder.id, preTicketContent, 'pre');
        
        markTabAsSaved(activeTabId);
        closeTab(activeTabId);
        alert('Pedido guardado');
      } catch (err) {
        console.error('Error saving order:', err);
        alert('Error al guardar el pedido' + (err instanceof Error && err.message ? `: ${err.message}` : ''));
      }
    }
  };

  // Una copia en edición que llegó a guardarse (un cobro que falló) no debe quedar como
  // pedido suelto: si ya se cobró, se termina el reemplazo; si no, se elimina.
  const settleEditCopy = async (order: POSOrder): Promise<'charged' | 'removed' | 'none'> => {
    if (!order.edit_of) return 'none';
    const copyId = !order.id.startsWith('temp-') ? order.id : order.sale_id;
    if (!copyId) return 'none';
    const { data: copyNow, error } = await supabase.from('sales').select('status').eq('id', copyId).maybeSingle();
    if (error) throw error;
    if (!copyNow) return 'none';
    if (copyNow.status !== 'saved' && copyNow.status !== 'draft') {
      await completeEdit(order, copyId);
      return 'charged';
    }
    await removeSale(copyId, {
      type: 'deleted',
      reason: `Edición no cobrada de la venta #${order.edit_of.ref}`,
      user: { id: user?.id, name: user?.name },
      cajaId: cashRegister?.id || null
    });
    return 'removed';
  };

  // Un cobro que falló a la mitad. Si la venta alcanzó a quedar como cobrada, se cierra
  // la pestaña para no cobrarla otra vez y se pide revisarla. Si es una copia en edición
  // que no se cobró, se elimina y la pestaña vuelve a ser una copia sin guardar.
  // Devuelve true si la venta quedó cobrada.
  const settleFailedCharge = async (order: POSOrder): Promise<boolean> => {
    const savedId = !order.id.startsWith('temp-') ? order.id : order.sale_id;
    if (!savedId) return false;
    try {
      const { data: state } = await supabase.from('sales').select('status').eq('id', savedId).maybeSingle();
      if (state && state.status !== 'saved' && state.status !== 'draft') {
        if (order.edit_of) await completeEdit(order, savedId);
        markTabAsSaved(activeTabId);
        closeTab(activeTabId);
        setShowPaymentModal(false);
        alert(`La venta #${saleFolio(savedId)} quedó registrada como cobrada, pero el proceso no terminó completo. No la vuelva a cobrar: revísela con el administrador (pagos, inventario y corte).`);
        return true;
      }
      if (state && order.edit_of) {
        await settleEditCopy({ ...order, id: savedId });
        updateActiveOrder({ ...order, id: `temp-edit-${Date.now()}`, sale_id: newId() });
      }
    } catch (settleError) {
      console.error('No se pudo revisar el cobro incompleto:', settleError);
    }
    return false;
  };

  // La X de la pestaña también resuelve una copia en edición que llegó a guardarse.
  const handleTabClose = async (tabId: string) => {
    const tab = tabs.find(t => t.id === tabId);
    if (tab?.order.edit_of && isOnlineRef.current) {
      try {
        const result = await settleEditCopy(tab.order);
        if (result === 'charged') alert('La venta corregida ya estaba cobrada, así que reemplazó a la original.');
        if (result !== 'none') refetch();
      } catch (err) {
        alert('No se pudo descartar la copia guardada: ' + (err instanceof Error ? err.message : '') + '. Revise Mis Pedidos.');
      }
    }
    closeTab(tabId);
  };

  const handleCancelOrder = () => {
    confirmDialog({
      title: 'Cancelar pedido',
      message: currentOrder?.edit_of
        ? `¿Descartar la edición? La venta original #${currentOrder.edit_of.ref} queda sin cambios.`
        : '¿Cancelar pedido actual?',
      confirmLabel: 'Sí, cancelar',
      cancelLabel: 'No',
      danger: true
    }).then(async ok => {
      if (!ok) return;
      const order = currentOrder;
      if (order?.edit_of && isOnlineRef.current) {
        try {
          const result = await settleEditCopy(order);
          if (result === 'charged') alert('La venta corregida ya estaba cobrada, así que reemplazó a la original.');
          if (result !== 'none') refetch();
        } catch (err) {
          alert('No se pudo descartar la copia guardada: ' + (err instanceof Error ? err.message : '') + '. Revise Mis Pedidos.');
        }
      }
      closeTab(activeTabId);
    });
  };

  const validateAdminPassword = (password: string) => {
    return password === 'admin123'; // En producción, validar contra la base de datos
  };

  const handleCreditAuth = async () => {
    if (payingRef.current) return;
    payingRef.current = true;
    try {
      await handleCreditAuthOnce();
    } finally {
      payingRef.current = false;
    }
  };

  const handleCreditAuthOnce = async () => {
    if (!(await ensureActiveOrderLock())) return;
    if (!validateAdminPassword(adminPassword)) {
      alert('Contraseña de administrador incorrecta');
      setAdminPassword('');
      return;
    }

    setShowCreditAuthModal(false);
    setAdminPassword('');

    // Execute the pending action
    if (pendingAction === 'save') {
      try {
        await saveOrder({ ...currentOrder!, status: 'saved' }, false);
        markTabAsSaved(activeTabId);
        alert('Pedido guardado con autorización de administrador');
      } catch (err) {
        console.error('Error saving order:', err);
        alert('Error al guardar el pedido' + (err instanceof Error && err.message ? `: ${err.message}` : ''));
      }
    } else if (pendingAction === 'pay' && pendingPaymentData && !isOnlineRef.current && currentOrder?.edit_of) {
      alert('Sin conexión no se puede cobrar una venta en edición: la original debe cancelarse al mismo tiempo. Intente cuando vuelva la conexión.');
    } else if (pendingAction === 'pay' && pendingPaymentData) {
      // Check if we're offline - use offline flow
      if (!isOnlineRef.current) {
        try {
          console.log('📴 Procesando venta a crédito autorizada en modo offline...');
          
          const warehouseDistribution = JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
          const clientId = currentOrder!.client_id && currentOrder!.client_id !== 'general' ? currentOrder!.client_id : null;
          
          const offlineSale = {
            uuid: uuidv4(),
            client_id: clientId,
            client_name: currentOrder!.client_name || 'Cliente General',
            user_id: user?.id || null,
            items: currentOrder!.items.map(item => ({
              product_id: item.product_id,
              product_name: item.product_name,
              quantity: item.quantity,
              unit_price: item.unit_price,
              total: item.total,
              warehouse_id: null
            })),
            total: currentOrder!.total,
            discount: currentOrder!.discount || 0,
            payment_method: 'credit',
            status: 'pending',
            observations: currentOrder!.observations || '',
            warehouse_distribution: warehouseDistribution,
            created_at: new Date().toISOString()
          };
          
          await queueOfflineSale(offlineSale);
          
          setLastOrder({
            id: offlineSale.uuid,
            client_name: currentOrder!.client_name,
            total: currentOrder!.total,
            items_count: currentOrder!.items.length,
            date: new Date().toISOString(),
            status: 'pending'
          });
          
          markTabAsSaved(activeTabId);
          closeTab(activeTabId);
          setShowPaymentModal(false);
          localStorage.removeItem('warehouseDistribution');
          triggerSync();
          
          alert('✅ Venta a crédito (autorizada) guardada offline - Se sincronizará automáticamente cuando haya conexión');
        } catch (err) {
          console.error('Error saving offline credit sale:', err);
          alert('Error al guardar la venta offline');
        }
      } else {
        // ONLINE flow - original logic
        let creditChargeStarted = false;
        try {
          const orderToSave = {
            ...currentOrder!,
            payment_method: pendingPaymentData.method,
            is_credit: pendingPaymentData.method === 'credit',
            // Se guarda como pedido y processPayment lo marca cobrado; si el cobro
            // falla, queda en Guardados en lugar de quedar como deuda.
            status: pendingPaymentData.method === 'credit' ? 'saved' : 'paid'
          } as any;

          // For credit sales with admin authorization, process payment with warehouse distribution
          if (pendingPaymentData.method === 'credit') {
            // Save order first if it's a temp order
            // Se guarda siempre: así el cobro usa los productos que se ven en la pestaña.
            const orderToProcess = await saveOrder(orderToSave, false);
            updateActiveOrder(orderToProcess);
            creditChargeStarted = true;
            
            // Process credit payment with warehouse distribution
            const result = await processPayment(orderToProcess.id, {
              amount: orderToProcess.total,
              method: 'credit',
              reference: `CREDIT-AUTH-${Date.now().toString().slice(-6)}`,
              stockOverride: false,
              warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}')
            });
            await completeEdit(currentOrder, orderToProcess.id);
            
            // Upload credit tickets after admin-authorized credit sale
            if (pendingPaymentData.ticketContent) {
              uploadTicketToStorage(orderToProcess.id, pendingPaymentData.ticketContent, 'regular');
            }
            if (pendingPaymentData.creditTickets) {
              uploadTicketToStorage(orderToProcess.id, pendingPaymentData.creditTickets.clientTicket, 'credit_client');
              uploadTicketToStorage(orderToProcess.id, pendingPaymentData.creditTickets.cajaTicket, 'credit_caja');
            }
            
            setLastOrder({
              id: orderToProcess.id,
              client_name: orderToProcess.client_name,
              total: orderToProcess.total,
              items_count: orderToProcess.items.length,
              date: new Date().toISOString(),
              status: result.newStatus
            });
          } else {
            const savedOrder = await saveOrder(orderToSave, false);
            
            setLastOrder({
              id: savedOrder.id,
              client_name: orderToSave.client_name,
              total: orderToSave.total,
              items_count: orderToSave.items.length,
              date: new Date().toISOString(),
              status: orderToSave.status
            });
          }
          
          markTabAsSaved(activeTabId);
          closeTab(activeTabId); // Close the tab after payment
          setShowPaymentModal(false);
          alert('Pedido procesado con autorización de administrador');
        } catch (err) {
          console.error('Error processing payment:', err);
          alert('Error al procesar el pago' + (err instanceof Error && err.message ? `: ${err.message}` : ''));
          if (creditChargeStarted && currentOrder) await settleFailedCharge(currentOrder);
        }
      }
    }

    setPendingAction(null);
    setPendingPaymentData(null);
  };

  const handleCancelCreditAuth = () => {
    setShowCreditAuthModal(false);
    setAdminPassword('');
    setPendingAction(null);
    setPendingPaymentData(null);
  };

  const handleClearPendingSales = async () => {
    if (!confirm('¿Estás seguro de borrar todas las ventas offline pendientes? Esta acción no se puede deshacer.')) {
      return;
    }
    try {
      const count = await clearPendingSales();
      if (count > 0) {
        alert(`✅ ${count} venta(s) offline eliminada(s)`);
        triggerSync();
      } else {
        alert('No hay ventas pendientes para borrar');
      }
    } catch (err) {
      console.error('Error clearing pending sales:', err);
      alert('Error al borrar ventas pendientes');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-white text-lg">Cargando DURAN-Desk...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-gray-50 text-gray-900 overflow-hidden flex flex-col">
      {/* Menu Bar */}
      <POSMenuBar
        onOpenOrders={() => { refreshChanged(undefined, { fullOrders: true }); setShowOrdersModal(true); }}
        onOpenCash={() => {
          if (!isOnline) {
            setShowOfflineWarningModal(true);
            return;
          }
          setShowCashModal(true);
        }}
        onOpenCreditPayments={() => {
          if (!cashRegister) { setShowNoCajaAlert(true); return; }
          setShowCreditPaymentsModal(true);
        }}
        onOpenAdvances={() => {
          if (!cashRegister) { setShowNoCajaAlert(true); return; }
          setShowAdvancesModal(true);
        }}
        onOpenCashCuts={() => {
          if (!isOnline) {
            setShowOfflineWarningModal(true);
            return;
          }
          setShowCashCutsModal(true);
        }}
        onOpenCashMovements={() => {
          if (!cashRegister) { setShowNoCajaAlert(true); return; }
          setShowCashMovementsModal(true);
        }}
        onOpenRemisiones={() => setShowRemisionesModal(true)}
        onOpenVales={() => setShowValesModal(true)}
        onOpenClientesCredito={() => setShowClientesCreditoModal(true)}
        onOpenPrintPrices={() => setShowPrintPricesModal(true)}
        onOpenCollectOrder={() => setShowCollectOrderModal(true)}
        cashRegister={cashRegister}
        lastOrder={lastOrder}
        isOnline={isOnline}
        pendingSalesCount={pendingSalesCount}
        syncStatus={syncStatus}
        onTriggerSync={triggerSync}
        onClearPendingSales={handleClearPendingSales}
      />

      {/* Order Tabs */}
      <POSOrderTabs
        tabs={tabs}
        activeTabId={activeTabId}
        onTabChange={switchTab}
        onTabClose={handleTabClose}
        onNewTab={createNewTab}
      />
      {activeOrderLocked && (
        <div role="alert" className="bg-red-50 text-red-800 px-4 py-3">
          No se puede confirmar el bloqueo de este pedido. La edición está pausada para evitar que dos cajas lo modifiquen.
          <button className="ml-3 underline font-semibold" onClick={() => void ensureActiveOrderLock()}>
            Verificar de nuevo
          </button>
        </div>
      )}

      {/* Main Content - Responsive Layout */}
      <fieldset disabled={activeOrderLocked} className="flex flex-col md:flex-row flex-1 min-w-0 bg-white shadow-sm overflow-hidden">
        {/* Left Panel - Order Details */}
        <div className="w-full md:w-2/5 lg:w-1/2 border-b md:border-b-0 md:border-r border-gray-200 bg-white h-1/2 md:h-full overflow-hidden">
          <POSOrderPanel
            order={currentOrder}
            client={selectedClient}
            onRemoveItem={handleRemoveItem}
            onUpdateQuantity={handleUpdateQuantity}
            onEditTara={setTaraEditItem}
            onUpdateItemPrice={handleUpdateItemPrice}
            onSelectClient={handleSelectClient}
            onPay={handleOpenPaymentModal}
            saveOrder={async (...args) => {
              if (args[0]?.edit_of) {
                throw new Error('Es una venta en edición: no se guarda aparte. Cóbrela para reemplazar la original, o ciérrela para dejar la original sin cambios');
              }
              if (!(await ensureActiveOrderLock())) throw new Error('No se puede guardar sin el bloqueo exclusivo del pedido.');
              return saveOrder(...args);
            }}
            markTabAsSaved={markTabAsSaved}
            closeTab={closeTab}
            activeTabId={activeTabId}
            onCancel={handleCancelOrder}
            clients={clients}
            onRefreshData={() => refreshChanged()}
            products={products}
            onUpdateOrder={updateActiveOrder}
            isOnline={isOnline}
          />
        </div>

        {/* Right Panel - Product Catalog */}
        <div className="w-full md:w-3/5 lg:w-1/2 bg-gray-50 h-1/2 md:h-full overflow-hidden">
          <POSProductPanel
            products={products}
            searchTerm={searchTerm}
            quantity={quantity}
            selectedPriceLevel={selectedPriceLevel}
            onSearchChange={setSearchTerm}
            onQuantityChange={setQuantity}
            onPriceLevelChange={setSelectedPriceLevel}
            onAddProduct={handleAddProduct}
            onProductSelect={(product) => {
              // Check if cash register is open
              if (!cashRegister) {
                setShowNoCajaAlert(true);
                return;
              }
              // Check if client is selected
              if (!selectedClient) {
                alert('Debe seleccionar un cliente antes de agregar productos');
                return;
              }
              
              // Igual que al dar Enter: siempre se abre la pantalla de tara.
              setSelectedProduct(product);
              setShowTaraModal(true);
            }}
            onGetEffectivePrice={getEffectivePrice}
            selectedClient={selectedClient}
            resetSignal={productAddedCount}
            tabSignal={tabInputSignal}
          />
        </div>
      </fieldset>

      {/* Modals */}
      {showPaymentModal && currentOrder && !activeOrderLocked && (
        <POSPaymentModal
          order={currentOrder}
          client={selectedClient}
          beforeProcessPayment={ensureActiveOrderLock}
          products={products}
          onClose={() => setShowPaymentModal(false)}
          onConfirm={(paymentData) => {
            // El límite de crédito ya lo revisó la ventana de cobro (con contraseña de
            // administrador si se excede). Aquí no se vuelve a pedir: una segunda
            // autorización cancelada dejaba la venta sin registrar.

            // Add warehouse distribution to payment data from localStorage
            const warehouseDistribution = JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
            paymentData.warehouseDistribution = warehouseDistribution;

            return handlePayOrder(paymentData);
          }}
        />
      )}

      {showOrdersModal && (
        <POSOrdersModal
          orders={orders}
          onClose={() => setShowOrdersModal(false)}
          onSelectOrder={(order) => {
            setShowOrdersModal(false);
            // Just view the order details, don't edit
          }}
          onEditOrder={handleEditOrder}
          onOrderDeleted={() => refreshChanged(undefined, { fullOrders: true })}
          onFullEditSale={handleFullEditSale}
          cashRegisterId={cashRegister?.id}
          ordersSince={ordersSince}
        />
      )}

      {showCashModal && (
        <POSCashModal
          cashRegister={cashRegister}
          onClose={() => setShowCashModal(false)}
          onOpenRegister={openCashRegister}
          onCloseRegister={closeCashRegister}
        />
      )}

      {showTaraModal && selectedProduct && (
        <POSTaraModal
          product={selectedProduct}
          quantity={quantity}
          priceLevel={selectedPriceLevel}
          client={selectedClient}
          sinTaraPorDefecto={selectedProduct.tara !== true}
          onClose={() => {
            setShowTaraModal(false);
            setSelectedProduct(null);
          }}
          onConfirm={(product, finalQuantity, priceLevelFromModal, finalUnitPrice, taraInfo) => {
            // Se agrega al pedido y solo entonces se cierra la pantalla; si no
            // alcanza el stock, queda abierta para corregir la cantidad.
            try {
              const updatedOrder = addItemToOrder(
                currentOrder!,
                product,
                finalQuantity,
                priceLevelFromModal,
                finalUnitPrice,
                taraInfo
              );
              updateActiveOrder(updatedOrder);
              setShowTaraModal(false);
              setSelectedProduct(null);
              clearProductSearch();
            } catch (err) {
              alert(err instanceof Error ? err.message : 'Error al agregar producto');
            }
          }}
        />
      )}

      {taraEditItem && currentOrder && (() => {
        const product = products.find(p => p.id === taraEditItem.product_id);
        if (!product) return null;
        return (
          <POSTaraModal
            product={product}
            quantity={taraEditItem.quantity}
            priceLevel={taraEditItem.price_level}
            client={selectedClient}
            edit={{
              quantity: taraEditItem.quantity,
              tara: Number(taraEditItem.tara) || 0,
              cajas: Number(taraEditItem.cajas) || 0,
              unitPrice: taraEditItem.unit_price,
              priceLevel: taraEditItem.price_level
            }}
            onClose={() => setTaraEditItem(null)}
            onConfirm={(_product, finalQuantity, _level, _price, taraInfo) => {
              // Si no alcanza el stock, la pantalla queda abierta para corregir.
              try {
                updateActiveOrder(updateItemTara(currentOrder, taraEditItem.id, finalQuantity, taraInfo));
                setTaraEditItem(null);
              } catch (err) {
                alert(err instanceof Error ? err.message : 'Error al cambiar la tara');
              }
            }}
          />
        );
      })()}

      {showWarehouseModal && distributionProducts.length > 0 && (
        <POSWarehouseModal
          product={distributionProducts[currentDistributionIndex]}
          quantity={distributionProducts[currentDistributionIndex].order_item_quantity}
          currentIndex={currentDistributionIndex}
          totalProducts={distributionProducts.length}
          onClose={() => {
            setShowWarehouseModal(false);
            setDistributionProducts([]);
            setCurrentDistributionIndex(0);
            setWarehouseDistributionData({});
            localStorage.removeItem('warehouseDistribution');
          }}
          onConfirm={(product, quantity, warehouseDistribution) => {
            // Store distribution for this product
            const newDistributionData = {
              ...warehouseDistributionData,
              [product.id || product.product_id]: warehouseDistribution
            };
            setWarehouseDistributionData(newDistributionData);
            
            // Store in localStorage with proper product ID mapping
            localStorage.setItem('warehouseDistribution', JSON.stringify(newDistributionData));
            
            console.log('Stored warehouse distribution:', newDistributionData);
            
            // Move to next product or finish
            if (currentDistributionIndex < distributionProducts.length - 1) {
              setCurrentDistributionIndex(prev => prev + 1);
            } else {
              // All products distributed, close warehouse modal and open payment modal
              setShowWarehouseModal(false);
              setDistributionProducts([]);
              setCurrentDistributionIndex(0);
              handleOpenPaymentModal();
            }
          }}
          onPrevious={() => {
            if (currentDistributionIndex > 0) {
              setCurrentDistributionIndex(prev => prev - 1);
            }
          }}
          allProducts={distributionProducts}
          onAutoDistributeAll={(allDistributions) => {
            // Store all distributions at once
            setWarehouseDistributionData(allDistributions);
            localStorage.setItem('warehouseDistribution', JSON.stringify(allDistributions));
            
            console.log('🚀 Auto-distributed ALL products:', allDistributions);
            
            // Close warehouse modal and open payment modal
            setShowWarehouseModal(false);
            setDistributionProducts([]);
            setCurrentDistributionIndex(0);
            handleOpenPaymentModal();
          }}
        />
      )}

      {showCreditPaymentsModal && (
        <POSCreditPaymentsModal
          onClose={() => setShowCreditPaymentsModal(false)}
          onPaymentProcessed={() => refreshChanged()}
        />
      )}

      {showAdvancesModal && (
        <POSAdvancesModal
          onClose={() => setShowAdvancesModal(false)}
          cashRegisterId={cashRegister?.id}
          isCashRegisterOpen={!!cashRegister}
        />
      )}

      {showCashCutsModal && (
        <POSCashCutsModal
          onClose={() => setShowCashCutsModal(false)}
          isOnline={isOnline}
        />
      )}

      {showCashMovementsModal && (
        <POSCashMovementsModal
          onClose={() => setShowCashMovementsModal(false)}
          cashRegisterId={cashRegister?.id ?? null}
          cashRegisterNumero={cashRegister ? `CAJA-${cashRegister.id.toString().padStart(2, '0')}` : null}
        />
      )}

      {showRemisionesModal && (
        <POSRemisionesModal
          onClose={() => setShowRemisionesModal(false)}
        />
      )}

      {showValesModal && (
        <POSValesModal
          onClose={() => setShowValesModal(false)}
        />
      )}

      {showClientesCreditoModal && (
        <POSClientesCreditoModal
          onClose={() => setShowClientesCreditoModal(false)}
        />
      )}

      {showPrintPricesModal && (
        <POSPrintPricesModal
          onClose={() => setShowPrintPricesModal(false)}
        />
      )}

      {showCollectOrderModal && (
        <POSCollectOrderModal
          onClose={() => setShowCollectOrderModal(false)}
        />
      )}

      {/* Credit Authorization Modal */}
      {showCreditAuthModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
            <div className="bg-red-600 p-4 border-b border-red-700 rounded-t-lg">
              <div className="flex items-center justify-between">
                <h3 className="text-white font-bold">Autorización Requerida</h3>
                <button
                  onClick={handleCancelCreditAuth}
                  className="text-red-100 hover:text-white"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="p-6">
              <div className="text-center mb-6">
                <div className="h-12 w-12 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-3">
                  <span className="text-yellow-600 text-2xl">⚠️</span>
                </div>
                <h4 className="text-lg font-semibold text-gray-900 mb-2">
                  Límite de Crédito Excedido
                </h4>
                <p className="text-gray-600 text-sm mb-4">
                  El cliente {selectedClient?.name} excederá su límite de crédito con esta operación.
                  Se requiere autorización de administrador para continuar.
                </p>
                {selectedClient && (
                  <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-sm">
                    <div className="text-yellow-800">
                      <p>Límite: {money(selectedClient.credit_limit)}</p>
                      <p>Saldo actual: {money(selectedClient.balance)}</p>
                      <p>Este pedido: {money(currentOrder?.total)}</p>
                      <p className="font-bold">Nuevo saldo: {money(((selectedClient.balance || 0) + (currentOrder?.total || 0)))}</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Contraseña de Administrador
                  </label>
                  <input
                    autoComplete="off"
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                    placeholder="Ingrese contraseña..."
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleCreditAuth();
                      }
                    }}
                  />
                </div>
                <div className="flex space-x-3">
                  <button
                    onClick={handleCreditAuth}
                    disabled={!adminPassword.trim()}
                    className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
                  >
                    Autorizar Operación
                  </button>
                  <button
                    onClick={handleCancelCreditAuth}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offline Warning Modal */}
      {showOfflineWarningModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-md mx-4">
            <div className="text-center">
              <div className="mx-auto w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-orange-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-gray-900 mb-2">Sin Conexión</h3>
              <p className="text-gray-600 mb-6">
                SOLO PUEDES CERRAR CAJAS EN MODO ONLINE. Por favor, verifica tu conexión a internet e intenta de nuevo.
              </p>
              <button
                onClick={() => setShowOfflineWarningModal(false)}
                className="w-full px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors font-medium"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* No Caja Alert */}
      {showNoCajaAlert && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[9999]">
          <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-sm w-full mx-4 text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Caja no abierta</h3>
            <p className="text-gray-600 mb-6">
              Debes abrir una caja antes de procesar ventas. Abre la caja desde el menú de opciones.
            </p>
            <button
              onClick={() => setShowNoCajaAlert(false)}
              className="w-full px-4 py-3 bg-red-600 text-white rounded-xl hover:bg-red-700 transition-colors font-semibold text-lg"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}