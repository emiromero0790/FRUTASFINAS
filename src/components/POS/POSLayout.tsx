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
import { POSProduct, POSClient } from '../../types/pos';
import { queueOfflineSale, clearPendingSales } from '../../db/indexeddb';
import { v4 as uuidv4 } from 'uuid';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX } from '../../utils/timezone';
import { encodeMixedPaymentMethod } from '../../utils/cashRegisterDeletions';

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
    cashRegister,
    loading,
    addItemToOrder,
    removeItemFromOrder,
    updateItemQuantity,
    updateItemPrice,
    saveOrder,
    openCashRegister,
    closeCashRegister,
    updateProductPrices,
    getEffectivePrice,
    refetch,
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
      refetch();
    });
    return unregister;
  }, [registerSyncCallback, refetch]);

  // Also watch for sync status changes to auto-refetch when sync finishes
  const prevSyncingRef = useRef(syncStatus.isSyncing);
  useEffect(() => {
    // When isSyncing goes from true to false, refetch products
    if (prevSyncingRef.current === true && syncStatus.isSyncing === false) {
      console.log('🔄 Sincronización automática completada - refrescando productos...');
      refetch();
    }
    prevSyncingRef.current = syncStatus.isSyncing;
  }, [syncStatus.isSyncing, refetch]);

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
  const [showCashModal, setShowCashModal] = useState(false);
  const [showTaraModal, setShowTaraModal] = useState(false);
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

  // Auto-sync for real-time updates
  useAutoSync({
    onDataUpdate: refetch,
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
          
          order.items.forEach((item: any) => {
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
        
        // Check if product requires tara
        if (product.tara === true) {
          // Show tara modal for products with tara
          setSelectedProduct(product);
          setShowTaraModal(true);
        } else {
          // Add product directly without tara modal for products without tara
          const priceLevel = selectedClient?.default_price_level || selectedPriceLevel;
          const effectivePrice = getEffectivePrice(product, priceLevel);
          
          try {
            const updatedOrder = addItemToOrder(
              currentOrder!, 
              product, 
              quantity, 
              priceLevel, 
              effectivePrice
            );
            updateActiveOrder(updatedOrder);
            setQuantity(1); // Reset quantity after adding
          } catch (err) {
            alert(err instanceof Error ? err.message : 'Error al agregar producto');
          }
        }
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
  const handlePayOrder = async (paymentData: any) => {
    if (!currentOrder) return;
    if (!(await ensureActiveOrderLock())) return;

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
          return;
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
        return;
      }
      
      // ONLINE PAYMENT PROCESSING (original logic)
      // Determine if this is an existing order being paid
      const isExistingOrder = !currentOrder.id.startsWith('temp-');
      
      if (isExistingOrder) {
        // For existing orders, use processPayment
        const paymentAmount = paymentData.method === 'mixed' 
          ? paymentData.breakdown.cash + paymentData.breakdown.card + paymentData.breakdown.transfer + paymentData.breakdown.credit + (paymentData.breakdown.cheque || 0)
          : currentOrder.total;
          
        // For vale payments, calculate the amounts
        let processPaymentData: any = {
          amount: paymentAmount,
          method: paymentData.method,
          reference: paymentData.reference,
          stockOverride: paymentData.stockOverride,
          breakdown: paymentData.breakdown,
          bankAccount: paymentData.bankAccount,
          cashReceived: paymentData.cashReceived,
          change: paymentData.change,
          ticketPaymentText: paymentData.ticketPaymentText
        };

        if (paymentData.method === 'vales' && paymentData.selectedVale) {
          const valeAmount = Math.min(paymentData.selectedVale.disponible, currentOrder.total);
          const cashAmount = paymentData.cashAmount || 0;
          
          processPaymentData = {
            ...processPaymentData,
            selectedVale: paymentData.selectedVale,
            valeAmount: valeAmount,
            cashAmount: cashAmount,
            cardAmount: paymentData.cardAmount || 0,
            transferAmount: paymentData.transferAmount || 0,
            creditAmount: paymentData.creditAmount || 0, // CRITICAL: Pass credit amount
            chequeAmount: paymentData.chequeAmount || 0,
            valeComplementMethod: paymentData.valeComplementMethod
          };
        }

        // Handle anticipo payments - pass anticipo data to processPayment
        if (paymentData.method === 'anticipo' && paymentData.selectedAnticipo) {
          const anticipoAmount = Math.min(paymentData.selectedAnticipo.remaining_amount, currentOrder.total);
          processPaymentData = {
            ...processPaymentData,
            selectedAnticipo: paymentData.selectedAnticipo,
            anticipoAmount: anticipoAmount,
            anticipoCashAmount: paymentData.anticipoCashAmount,
            anticipoTransferAmount: paymentData.anticipoTransferAmount,
            anticipoComplementMethod: paymentData.anticipoComplementMethod
          };
        }
        
        const result = await processPayment(currentOrder.id, processPaymentData);
        
        setLastOrder({
          id: currentOrder.id,
          client_name: currentOrder.client_name,
          total: currentOrder.total,
          items_count: currentOrder.items.length,
          date: new Date().toISOString(),
          status: result.newStatus
        });
        
        markTabAsSaved(activeTabId);
        closeTab(activeTabId); // Close the tab after payment
        setShowPaymentModal(false);
        
        // Upload tickets for existing order credit payments
        if (paymentData.ticketContent) {
          uploadTicketToStorage(currentOrder.id, paymentData.ticketContent, 'regular');
        }
        if (paymentData.creditTickets) {
          uploadTicketToStorage(currentOrder.id, paymentData.creditTickets.clientTicket, 'credit_client');
          uploadTicketToStorage(currentOrder.id, paymentData.creditTickets.cajaTicket, 'credit_caja');
        }
        
        if (result.newStatus === 'paid') {
          alert('✅ Pago procesado exitosamente - Pedido marcado como PAGADO');
        } else {
          alert(`✅ Abono procesado exitosamente - Saldo restante: $${result.newRemainingBalance.toFixed(2)}`);
        }
      } else {
        // For new orders, save first then process payment
        // Check if payment method is vales OR if vales were selected with the unified design
        const hasValesSelected = paymentData.method === 'vales' || (paymentData.totalValesAmount && paymentData.totalValesAmount > 0);
        if (hasValesSelected) {
          // Store current order items in localStorage for vale processing
          localStorage.setItem('currentOrderItems', JSON.stringify(currentOrder.items.map(item => ({
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            total: item.total,
            client_id: currentOrder.client_id,
            client_name: currentOrder.client_name
          }))));
          
          // For vale payments, process directly without creating sale record
          // Calculate vale and cash amounts from unified design or legacy method
          const actualValeAmount = paymentData.valeAmount || paymentData.totalValesAmount || 0;
          const actualCashAmount = paymentData.cashAmount || 0;
          
          const result = await processPayment(currentOrder.id, {
            amount: currentOrder.total,
            method: 'vales', // Force vales method to use correct processing path
            reference: paymentData.reference,
            stockOverride: paymentData.stockOverride,
            selectedVale: paymentData.selectedVale,
            valeAmount: actualValeAmount,
            cashAmount: actualCashAmount,
            cardAmount: paymentData.cardAmount || 0,
            transferAmount: paymentData.transferAmount || 0,
            creditAmount: paymentData.creditAmount || 0, // CRITICAL: Pass credit amount for vale+credit payments
            chequeAmount: paymentData.chequeAmount || 0,
            valeComplementMethod: actualCashAmount > 0 ? 'cash' : (paymentData.transferAmount > 0 ? 'transfer' : (paymentData.creditAmount > 0 ? 'credit' : undefined)),
            bankAccount: paymentData.bankAccount,
            cashReceived: paymentData.cashReceived,
            change: paymentData.change,
            ticketPaymentText: paymentData.ticketPaymentText,
            warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}')
          });
          
          // Clean up localStorage after processing
          localStorage.removeItem('currentOrderItems');
          
          setLastOrder({
            id: currentOrder.id,
            client_name: currentOrder.client_name,
            total: paymentData.cashAmount || 0, // Only show cash amount if any
            items_count: currentOrder.items.length,
            date: new Date().toISOString(),
            status: 'paid'
          });
          
          markTabAsSaved(activeTabId);
          closeTab(activeTabId);
          setShowPaymentModal(false);
          
          // Upload ticket to Supabase Storage with real sale ID (only if sale was created)
          if (result.saleId && paymentData.ticketContent) {
            uploadTicketToStorage(result.saleId, paymentData.ticketContent, 'regular');
          }
          
          if (paymentData.cashAmount > 0) {
            alert(`✅ Pago con vale procesado - Solo se registró como venta: $${paymentData.cashAmount.toFixed(2)}`);
          } else {
            alert('✅ Venta pagada con vale registrada correctamente');
          }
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
          
          const complementCash = paymentData.anticipoCashAmount || 0;
          const complementCard = paymentData.anticipoCardAmount || 0;
          const complementTransfer = paymentData.anticipoTransferAmount || 0;
          const complementCheque = paymentData.anticipoChequeAmount || 0;
          const complementCredit = paymentData.anticipoCreditAmount || 0;
          
          if (complementCash > 0 || complementCard > 0 || complementTransfer > 0 || complementCheque > 0 || complementCredit > 0) {
            const parts = [];
            if (complementCash > 0) parts.push(`Efectivo: $${complementCash.toFixed(2)}`);
            if (complementCard > 0) parts.push(`Tarjeta: $${complementCard.toFixed(2)}`);
            if (complementTransfer > 0) parts.push(`Transferencia: $${complementTransfer.toFixed(2)}`);
            if (complementCheque > 0) parts.push(`Cheque: $${complementCheque.toFixed(2)}`);
            if (complementCredit > 0) parts.push(`Crédito: $${complementCredit.toFixed(2)}`);
            alert(`✅ Pago con anticipo procesado - ${parts.join(', ')}, Anticipo usado: $${anticipoAmount.toFixed(2)}`);
          } else {
            alert(`✅ Pago con anticipo procesado - Anticipo cubrió el total: $${anticipoAmount.toFixed(2)}`);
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
            alert(`✅ Abono procesado exitosamente - Saldo restante: $${result.newRemainingBalance.toFixed(2)}`);
          }
        }
      }
    } catch (err) {
      console.error('Error processing payment:', err);
      alert('Error al procesar el pago');
    }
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
      console.log('🔄 Iniciando edición completa de venta:', order.id);
      
      // Step 1: Revert stock for all products
      for (const item of order.items) {
        const { data: product, error: productError } = await supabase
          .from('products')
          .select('stock, name')
          .eq('id', item.product_id)
          .single();

        if (productError || !product) {
          console.error(`❌ Product ${item.product_id} not found`);
          continue;
        }

        // Add back the quantity to stock
        const newStock = product.stock + item.quantity;
        await supabase
          .from('products')
          .update({ stock: newStock })
          .eq('id', item.product_id);

        console.log(`✅ Stock restored for ${product.name}: ${product.stock} → ${newStock} (+${item.quantity})`);

        // Revert warehouse stock - return to BODEGA
        const { data: warehouses } = await supabase
          .from('almacenes')
          .select('*')
          .eq('nombre', 'BODEGA')
          .eq('activo', true)
          .single();

        if (warehouses) {
          const { data: existingStock } = await supabase
            .from('stock_almacenes')
            .select('stock')
            .eq('almacen_id', warehouses.id)
            .eq('product_id', item.product_id)
            .maybeSingle();

          if (existingStock) {
            await supabase
              .from('stock_almacenes')
              .update({ stock: existingStock.stock + item.quantity })
              .eq('almacen_id', warehouses.id)
              .eq('product_id', item.product_id);
          } else {
            await supabase
              .from('stock_almacenes')
              .insert({
                almacen_id: warehouses.id,
                product_id: item.product_id,
                stock: item.quantity
              });
          }
        }

        // Create inventory movement record
        await supabase
          .from('inventory_movements')
          .insert({
            product_id: item.product_id,
            product_name: product.name,
            type: 'entrada',
            quantity: item.quantity,
            date: new Date().toISOString().split('T')[0],
            reference: `EDICION-COMPLETA-${order.id.slice(-6)}`,
            user_name: user?.name || 'Sistema',
            created_by: user?.id
          });
      }

      // Step 2: If credit was used, return balance to client
      if (order.is_credit && order.client_id && order.client_id !== 'general') {
        const { data: clientData } = await supabase
          .from('clients')
          .select('balance, name')
          .eq('id', order.client_id)
          .single();

        if (clientData) {
          // Return the credit (subtract from balance since balance = used credit)
          const newBalance = Math.max(0, clientData.balance - order.total);
          await supabase
            .from('clients')
            .update({ balance: newBalance })
            .eq('id', order.client_id);

          console.log(`✅ Credit returned to ${clientData.name}: $${order.total} (balance: ${clientData.balance} → ${newBalance})`);

          // Create payment record for credit return
          await supabase
            .from('payments')
            .insert({
              client_id: order.client_id,
              monto: order.total,
              tipo: 'ajuste',
              referencia: `EDICION-VENTA-${order.id.slice(-6)}`,
              created_at: new Date().toISOString()
            });
        }
      }

      // Step 3a: Capture payment breakdown BEFORE deleting payments (moved before archive)
      const { data: editSalePayments } = await supabase
        .from('payments')
        .select('amount, payment_method')
        .eq('sale_id', order.id);
      let editCashPaid = 0, editCardPaid = 0, editTransferPaid = 0;
      const paymentTotalsForArchive: Record<string, number> = {};
      for (const p of editSalePayments || []) {
        const amt = Number((p as any).amount) || 0;
        const pm = (p as any).payment_method || 'unknown';
        paymentTotalsForArchive[pm] = (paymentTotalsForArchive[pm] || 0) + amt;
        if (pm === 'cash') editCashPaid += amt;
        else if (pm === 'card') editCardPaid += amt;
        else if (pm === 'transfer') editTransferPaid += amt;
      }
      // Derive payment method from payments table (preserving exact mixed breakdown for cash register reconciliation)
      const editPmKeys = Object.keys(paymentTotalsForArchive).filter(k => k !== 'unknown');
      const derivedPaymentMethodEdit =
        editPmKeys.length > 1
          ? encodeMixedPaymentMethod(paymentTotalsForArchive)
          : editPmKeys.length === 1
            ? editPmKeys[0]
            : null;

      // Step 3: Archive sale to deleted_sales BEFORE deleting (wrapped in try/catch so it doesn't block)
      const { data: fullSaleForArchive } = await supabase
        .from('sales')
        .select('*')
        .eq('id', order.id)
        .single();
      if (fullSaleForArchive) {
        try {
          await supabase.from('deleted_sales').insert({
            original_sale_id: fullSaleForArchive.id,
            client_id: fullSaleForArchive.client_id || null,
            client_name: fullSaleForArchive.client_name || '',
            date: fullSaleForArchive.date || null,
            total: fullSaleForArchive.total || 0,
            subtotal: fullSaleForArchive.subtotal || 0,
            discount_total: fullSaleForArchive.discount_total || 0,
            amount_paid: fullSaleForArchive.amount_paid || 0,
            remaining_balance: fullSaleForArchive.remaining_balance || 0,
            amount_for_total: fullSaleForArchive.amount_for_total || null,
            status: fullSaleForArchive.status || '',
            payment_method: derivedPaymentMethodEdit || fullSaleForArchive.payment_method || null,
            is_credit: fullSaleForArchive.is_credit || false,
            is_invoice: fullSaleForArchive.is_invoice || false,
            is_quote: fullSaleForArchive.is_quote || false,
            is_external: fullSaleForArchive.is_external || false,
            observations: fullSaleForArchive.observations || '',
            driver: fullSaleForArchive.driver || '',
            seller: fullSaleForArchive.seller || '',
            route: fullSaleForArchive.route || '',
            created_by: fullSaleForArchive.created_by || null,
            created_at: fullSaleForArchive.created_at || null,
            updated_at: fullSaleForArchive.updated_at || null,
            deleted_at: new Date().toISOString(),
            deleted_by: user?.id || null,
            deletion_type: 'edited',
            caja_id: cashRegister?.id || null
          });
          console.log('✅ Sale archived to deleted_sales (edited):', order.id);
        } catch (archiveErr) {
          console.error('⚠️ Could not archive to deleted_sales (table may not exist yet):', archiveErr);
        }
      }

      // Step 3b: Delete the original sale and its items (to reduce dashboard totals)
      // First delete sale_items
      await supabase
        .from('sale_items')
        .delete()
        .eq('sale_id', order.id);
      
      // Delete any payments associated with this sale
      await supabase
        .from('payments')
        .delete()
        .eq('sale_id', order.id);
      
      // Delete inventory movements for this sale
      await supabase
        .from('inventory_movements')
        .delete()
        .eq('reference_id', order.id)
        .eq('movement_type', 'sale');
      
      // Finally delete the sale itself
      await supabase
        .from('sales')
        .delete()
        .eq('id', order.id);
      
      console.log(`✅ Original sale ${order.id} deleted completely`);

      // Step 3c: Update expected_cash in the cash register that owns this sale.
      // total_sales/total_cash/total_card/total_transfer stay GROSS — the pre-corte display
      // computes NET amounts by subtracting deleted_sales at read time.
      // Look up by caja_id (most reliable), then fallback to user_id.
      const editSaleRegId = fullSaleForArchive?.caja_id || null;
      let cashRegEdit: any = null;
      if (editSaleRegId) {
        const { data } = await supabase
          .from('cash_registers')
          .select('id, opening_amount, total_cash')
          .eq('id', editSaleRegId)
          .eq('status', 'open')
          .maybeSingle();
        cashRegEdit = data;
      }
      if (!cashRegEdit) {
        const editCreatedBy = fullSaleForArchive?.created_by || order.created_by;
        if (editCreatedBy) {
          const { data } = await supabase
            .from('cash_registers')
            .select('id, opening_amount, total_cash')
            .eq('user_id', editCreatedBy)
            .eq('status', 'open')
            .maybeSingle();
          cashRegEdit = data;
        }
      }

      if (cashRegEdit) {
        const newExpCash = Math.max(0, (cashRegEdit.opening_amount || 0) + (cashRegEdit.total_cash || 0) - editCashPaid);
        await supabase
          .from('cash_registers')
          .update({ expected_cash: newExpCash })
          .eq('id', cashRegEdit.id);
        console.log(`✅ Cash register expected_cash updated after edit — register: ${cashRegEdit.id}, editCashPaid: ${editCashPaid}`);
      }

      // Step 4: Create new order in tab with reference to original, preserving original item price levels
      const originalRef = order.id.slice(-6).toUpperCase();
      const preservedItems = (order.items || []).map(item => {
        if (item.price_level) return item;
        const catalogProduct = products.find(p => p.id === item.product_id);
        let inferredLevel: 1 | 2 | 3 | 4 | 5 = 1;
        if (catalogProduct?.prices) {
          const matchedLevel = ([1, 2, 3, 4, 5] as const).find(
            lvl => Math.abs((catalogProduct.prices?.[`price${lvl}` as keyof typeof catalogProduct.prices] || 0) - item.unit_price) < 0.01
          );
          if (matchedLevel) inferredLevel = matchedLevel;
        }
        return { ...item, price_level: inferredLevel };
      });
      const editedOrder: POSOrder = {
        ...order,
        items: preservedItems,
        id: `temp-edit-${Date.now()}`,
        status: 'draft',
        observations: `*** VENTA MODIFICADA *** Venta original: #${originalRef} | Fecha original: ${order.date} | ${order.observations || ''}`.trim(),
        created_at: new Date().toISOString(),
        date: new Date().toISOString().split('T')[0]
      };

      // Store reference to original sale for tracking
      localStorage.setItem('editingOriginalSaleId', order.id);
      localStorage.setItem('editingOriginalSaleRef', originalRef);

      // Open the order in a new tab
      const tabId = `tab-${Date.now()}`;
      const newTab = {
        id: tabId,
        order: editedOrder,
        isActive: true,
        isLocked: false,
        hasUnsavedChanges: true
      };

      // Use openOrderInTab to open the edited order
      await openOrderInTab(editedOrder);
      
      setShowOrdersModal(false);
      
      // Refresh data
      refetch();
      
      alert('✅ Venta abierta para edición. La venta original fue eliminada, el inventario y crédito fueron revertidos.');
      
    } catch (err) {
      console.error('Error in full edit sale:', err);
      alert('Error al preparar la venta para edición: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    }
  };

  const handleSaveOrder = async () => {
    if (currentOrder) {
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
        
        const preTicketContent = `
DURAN ERP - PUNTO DE VENTA
==========================
CAJA: ${user?.name || 'POS'}
PEPINO 18-19, CENTRAL DE ABASTOS,
MORELIA, MICHOACAN CP 58118
4433336812 Y 4434270991 WHATS: 4437334131
EMAIL: administracion@duranfrutasfinas.com

PRE-TICKET (PEDIDO GUARDADO)

ID VENTA: ${savedOrder.id}
FOLIO: ${savedOrder.id.slice(-6).toUpperCase()}
FECHA: ${formatDateMX(new Date())}
HORA: ${new Date().toLocaleTimeString('es-MX')}

CLIENTE: ${savedOrder.client_name}

PRODUCTOS:
--------------------------
CANT. PRODUCTO            P. UNITARIO     TOTAL
${savedOrder.items.map((item: any) =>
  `${item.quantity.toFixed(3).padEnd(7)} ${item.product_name.length > 17 ? item.product_name.substring(0, 17) : item.product_name.padEnd(17)} $${item.unit_price.toFixed(2).padStart(8)} $${item.total.toFixed(2).padStart(8)}`
).join('\n')}
--------------------------

SUBTOTAL: $${savedOrder.items.reduce((s: number, i: any) => s + i.total, 0).toFixed(2)}
${savedOrder.discount_total > 0 ? `DESCUENTO: -$${savedOrder.discount_total.toFixed(2)}\n` : ''}TOTAL: $${savedOrder.total.toFixed(2)}

METODO DE PAGO: Pendiente (Guardado)

OBSERVACIONES: ${savedOrder.observations || 'ninguna'}

LE ATENDIO: ${user?.name || 'Usuario'}

PEDIDO GUARDADO - PENDIENTE DE COBRO
==========================
${new Date().toLocaleString('es-MX')}
SISTEMA ERP DURAN
        `;
        
        uploadTicketToStorage(savedOrder.id, preTicketContent, 'pre');
        
        markTabAsSaved(activeTabId);
        closeTab(activeTabId);
        alert('Pedido guardado');
      } catch (err) {
        console.error('Error saving order:', err);
        alert('Error al guardar el pedido');
      }
    }
  };

  const handleCancelOrder = () => {
    if (confirm('¿Cancelar pedido actual?')) {
      closeTab(activeTabId);
    }
  };

  const validateAdminPassword = (password: string) => {
    return password === 'admin123'; // En producción, validar contra la base de datos
  };

  const handleCreditAuth = async () => {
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
        const savedOrder = await saveOrder({ ...currentOrder!, status: 'pending' }, false);
        markTabAsSaved(activeTabId);
        alert('Pedido guardado con autorización de administrador');
      } catch (err) {
        console.error('Error saving order:', err);
        alert('Error al guardar el pedido');
      }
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
        try {
          const orderToSave = {
            ...currentOrder!,
            payment_method: pendingPaymentData.method,
            is_credit: pendingPaymentData.method === 'credit',
            status: pendingPaymentData.method === 'credit' ? 'pending' : 'paid'
          } as any;

          // For credit sales with admin authorization, process payment with warehouse distribution
          if (pendingPaymentData.method === 'credit') {
            // Save order first if it's a temp order
            let orderToProcess = orderToSave;
            if (currentOrder!.id.startsWith('temp-')) {
              orderToProcess = await saveOrder(orderToSave, false);
            }
            
            // Process credit payment with warehouse distribution
            const result = await processPayment(orderToProcess.id, {
              amount: orderToProcess.total,
              method: 'credit',
              reference: `CREDIT-AUTH-${Date.now().toString().slice(-6)}`,
              stockOverride: false,
              warehouseDistribution: JSON.parse(localStorage.getItem('warehouseDistribution') || '{}')
            });
            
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
          alert('Error al procesar el pago');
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
        onOpenOrders={() => setShowOrdersModal(true)}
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
        onTabClose={closeTab}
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
            onUpdateItemPrice={handleUpdateItemPrice}
            onSelectClient={handleSelectClient}
            onPay={handleOpenPaymentModal}
            saveOrder={async (...args) => {
              if (!(await ensureActiveOrderLock())) throw new Error('No se puede guardar sin el bloqueo exclusivo del pedido.');
              return saveOrder(...args);
            }}
            markTabAsSaved={markTabAsSaved}
            closeTab={closeTab}
            activeTabId={activeTabId}
            onCancel={handleCancelOrder}
            clients={clients}
            onRefreshData={refetch}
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
              
              // Check if product requires tara
              if (product.tara === true) {
                // Show tara modal for products with tara
                setSelectedProduct(product);
                setShowTaraModal(true);
              } else {
                // Add product directly without tara modal for products without tara
                const priceLevel = selectedClient?.default_price_level || selectedPriceLevel;
                const effectivePrice = getEffectivePrice(product, priceLevel);
                
                try {
                  const updatedOrder = addItemToOrder(
                    currentOrder!, 
                    product, 
                    quantity, 
                    priceLevel, 
                    effectivePrice
                  );
                  updateActiveOrder(updatedOrder);
                  setQuantity(1); // Reset quantity after adding
                } catch (err) {
                  alert(err instanceof Error ? err.message : 'Error al agregar producto');
                }
              }
            }}
            onGetEffectivePrice={getEffectivePrice}
            selectedClient={selectedClient}
          />
        </div>
      </fieldset>

      {/* Modals */}
      {showPaymentModal && currentOrder && !activeOrderLocked && (
        <POSPaymentModal
          order={currentOrder}
          client={selectedClient}
          beforeProcessPayment={ensureActiveOrderLock}
          onClose={() => setShowPaymentModal(false)}
          onConfirm={(paymentData) => {
            // Check credit limit for credit sales
            if (paymentData.method === 'credit' && selectedClient) {
              const totalAfterSale = selectedClient.balance + currentOrder.total;
              if (totalAfterSale > selectedClient.credit_limit) {
                setPendingAction('pay');
                setPendingPaymentData(paymentData);
                setShowCreditAuthModal(true);
                setShowPaymentModal(false);
                return;
              }
            }
            
            // Add warehouse distribution to payment data from localStorage
            const warehouseDistribution = JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
            paymentData.warehouseDistribution = warehouseDistribution;
            
            handlePayOrder(paymentData);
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
          onOrderDeleted={refetch}
          onFullEditSale={handleFullEditSale}
          cashRegisterId={cashRegister?.id}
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
          onClose={() => {
            setShowTaraModal(false);
            setSelectedProduct(null);
          }}
          onConfirm={(product, finalQuantity, priceLevelFromModal, finalUnitPrice) => {
            setShowTaraModal(false);
            setSelectedProduct(null);
            
            // Add item directly to order (no warehouse modal here)
            try {
              const updatedOrder = addItemToOrder(
                currentOrder!, 
                product, 
                finalQuantity, 
                priceLevelFromModal, 
                finalUnitPrice
              );
              updateActiveOrder(updatedOrder);
            } catch (err) {
              alert(err instanceof Error ? err.message : 'Error al agregar producto');
            }
          }}
        />
      )}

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
          onPaymentProcessed={refetch}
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
                      <p>Límite: ${selectedClient.credit_limit.toLocaleString('es-MX')}</p>
                      <p>Saldo actual: ${selectedClient.balance.toLocaleString('es-MX')}</p>
                      <p>Este pedido: ${currentOrder?.total.toLocaleString('es-MX')}</p>
                      <p className="font-bold">Nuevo saldo: ${((selectedClient.balance || 0) + (currentOrder?.total || 0)).toLocaleString('es-MX')}</p>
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