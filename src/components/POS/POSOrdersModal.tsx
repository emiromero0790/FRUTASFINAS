import React, { useState, useEffect, useRef } from 'react';
import { X, Search, Eye, Trash2, CreditCard, Edit, FileText, Save, List, Printer, Loader2, Calendar, Ban } from 'lucide-react';
import { POSOrder } from '../../types/pos';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { POSEditSaleModal } from './POSEditSaleModal';
import { getTicketDataForSale, ParsedTicketData } from '../../utils/ticketParser';
import { formatDateMX } from '../../utils/timezone';

type DateFilter = 'hoy' | 'semana' | 'mes' | 'todo' | 'rango';

interface POSOrdersModalProps {
  orders: POSOrder[];
  onClose: () => void;
  onSelectOrder: (order: POSOrder) => void;
  onEditOrder?: (order: POSOrder) => void;
  onOrderDeleted?: () => void;
  onFullEditSale?: (order: POSOrder) => void;
  cashRegisterId?: string;
}

type ViewMode = 'guardados' | 'todos' | 'canceladas';

export function POSOrdersModal({ orders, onClose, onSelectOrder, onEditOrder, onOrderDeleted, onFullEditSale, cashRegisterId }: POSOrdersModalProps) {
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [userFilter, setUserFilter] = useState<'all' | 'mine'>('all');
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<POSOrder | null>(null);
  const [ticketData, setTicketData] = useState<ParsedTicketData | null>(null);
  const [loadingTicket, setLoadingTicket] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('guardados');
  const [showEditSaleModal, setShowEditSaleModal] = useState(false);
  const [orderToEdit, setOrderToEdit] = useState<POSOrder | null>(null);
  
  // Date filter states for "TODOS" view
  const [dateFilter, setDateFilter] = useState<DateFilter>('todo');
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState<string>(new Date().toISOString().split('T')[0]);

  // Deleted sales state
  const [deletedSales, setDeletedSales] = useState<any[]>([]);
  const [loadingDeletedSales, setLoadingDeletedSales] = useState(false);
  const [deletedSearchTerm, setDeletedSearchTerm] = useState('');
  // Cancelled sale ticket viewer
  const [selectedCancelledSale, setSelectedCancelledSale] = useState<any | null>(null);
  const [cancelledTicketText, setCancelledTicketText] = useState<string | null>(null);
  const [cancelledPaymentRows, setCancelledPaymentRows] = useState<any[]>([]);
  const [loadingCancelledTicket, setLoadingCancelledTicket] = useState(false);
  const [selectedOrderIdx, setSelectedOrderIdx] = useState(0);
  const ordersBodyRef = useRef<HTMLTableSectionElement>(null);
  const filteredOrdersRef = useRef<POSOrder[]>([]);
  
  // Helper function to get date range based on filter
  const getDateRange = (filter: DateFilter): { start: Date; end: Date } | null => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    
    switch (filter) {
      case 'hoy':
        return { start: today, end: endOfToday };
      case 'semana': {
        const startOfWeek = new Date(today);
        startOfWeek.setDate(today.getDate() - today.getDay()); // Sunday
        return { start: startOfWeek, end: endOfToday };
      }
      case 'mes': {
        const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        return { start: startOfMonth, end: endOfToday };
      }
      case 'rango': {
        const start = new Date(startDate);
        start.setHours(0, 0, 0, 0);
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        return { start, end };
      }
      case 'todo':
      default:
        return null; // No date filter
    }
  };

  useEffect(() => {
    if (selectedOrderDetail && showDetailModal) {
      setLoadingTicket(true);
      getTicketDataForSale(selectedOrderDetail.id)
        .then(data => {
          setTicketData(data);
        })
        .catch(() => setTicketData(null))
        .finally(() => setLoadingTicket(false));
    } else {
      setTicketData(null);
    }
  }, [selectedOrderDetail, showDetailModal]);

  const loadDeletedSales = async () => {
    setLoadingDeletedSales(true);
    try {
      const { data, error } = await supabase
        .from('deleted_sales')
        .select('*')
        .in('deletion_type', ['deleted', 'edited'])
        .order('deleted_at', { ascending: false });
      if (error || !data) return;

      // Enrich records that have no payment_method by querying the payments table
      const nullPmIds = data
        .filter(s => !s.payment_method)
        .map(s => s.original_sale_id)
        .filter(Boolean);

      let enrichedMap: Record<string, string> = {};
      if (nullPmIds.length > 0) {
        // Pass 1: payments table — cash/card/transfer/etc.
        const { data: pmRows } = await supabase
          .from('payments')
          .select('sale_id, payment_method')
          .in('sale_id', nullPmIds);

        const grouped: Record<string, Set<string>> = {};
        for (const p of pmRows || []) {
          if (!p.sale_id || !p.payment_method) continue;
          if (!grouped[p.sale_id]) grouped[p.sale_id] = new Set();
          grouped[p.sale_id].add(p.payment_method);
        }
        for (const [saleId, methods] of Object.entries(grouped)) {
          enrichedMap[saleId] = methods.size > 1 ? 'mixed' : [...methods][0];
        }

        // Pass 2: payment_details — catches cheque, anticipo, vales, mixed, etc.
        const stillNull = nullPmIds.filter(id => !enrichedMap[id]);
        if (stillNull.length > 0) {
          const { data: pdRows } = await supabase
            .from('payment_details')
            .select('sale_id, payment_type, is_credit, is_transfer, complemento_method')
            .in('sale_id', stillNull);

          for (const pd of pdRows || []) {
            if (!pd.sale_id || enrichedMap[pd.sale_id]) continue;
            const cm = (pd.complemento_method || '').toLowerCase();
            if (pd.is_credit) { enrichedMap[pd.sale_id] = 'credit'; continue; }
            if (cm === 'mixto' || cm === 'mixed') { enrichedMap[pd.sale_id] = 'mixed'; continue; }
            if (pd.is_transfer) { enrichedMap[pd.sale_id] = 'transfer'; continue; }
            const pt = (pd.payment_type || '').toLowerCase();
            const ptMap: Record<string, string> = {
              cash: 'cash', efectivo: 'cash',
              card: 'card', tarjeta: 'card',
              transfer: 'transfer', transferencia: 'transfer',
              credit: 'credit', credito: 'credit',
              mixed: 'mixed', mixto: 'mixed',
              cheque: 'cheque',
              vale: 'vales', vales: 'vales',
              anticipo: 'anticipo',
            };
            if (ptMap[pt]) enrichedMap[pd.sale_id] = ptMap[pt];
          }
        }
      }

      const enriched = data.map(s => {
        if (s.payment_method) return s;
        // Saved/draft orders — cancelled before payment was collected
        if (s.status === 'saved' || s.status === 'draft') {
          return { ...s, payment_method: 'saved' };
        }
        // Credit sales have no payments table entry — detect from flags
        if (s.is_credit || (s.status === 'pending' && s.remaining_balance > 0)) {
          return { ...s, payment_method: 'credit' };
        }
        if (enrichedMap[s.original_sale_id]) {
          return { ...s, payment_method: enrichedMap[s.original_sale_id] };
        }
        return s;
      });
      setDeletedSales(enriched);
    } catch (e) {
      console.error('Error loading deleted sales:', e);
    } finally {
      setLoadingDeletedSales(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'canceladas') {
      loadDeletedSales();
    }
  }, [viewMode]);

  const handleDeleteOrder = async (orderId: string) => {
    if (!confirm('¿Está seguro de eliminar este pedido? Se revertirá el inventario de todos los productos vendidos. Esta acción no se puede deshacer.')) {
      return;
    }

    try {
      // STEP 0: Get sale data to check if it's a credit sale and get client info
      const { data: saleData, error: saleDataError } = await supabase
        .from('sales')
        .select('client_id, status, remaining_balance, total, created_by')
        .eq('id', orderId)
        .single();

      if (saleDataError) throw saleDataError;

      // If it's a credit sale with pending balance, revert the client's balance
      if (saleData && saleData.client_id && saleData.status === 'pending' && saleData.remaining_balance > 0) {
        // Get current client balance
        const { data: clientData, error: clientError } = await supabase
          .from('clients')
          .select('balance, name')
          .eq('id', saleData.client_id)
          .single();

        if (!clientError && clientData) {
          // Reduce client balance by the remaining amount of the sale
          const newBalance = Math.max(0, (clientData.balance || 0) - saleData.remaining_balance);
          
          const { error: updateBalanceError } = await supabase
            .from('clients')
            .update({ balance: newBalance })
            .eq('id', saleData.client_id);

          if (updateBalanceError) {
            console.error('❌ Error updating client balance:', updateBalanceError);
          } else {
            console.log(`✅ Client balance restored for ${clientData.name}: $${clientData.balance} → $${newBalance} (-$${saleData.remaining_balance})`);
          }
        }
      }

      // STEP 0.5: Archive full sale to deleted_sales BEFORE deletion
      const { data: fullSaleData } = await supabase
        .from('sales')
        .select('*')
        .eq('id', orderId)
        .single();
      if (fullSaleData) {
        // Fetch payments to get actual payment_method (sales.payment_method is often NULL in POS)
        const { data: salePaymentsForArchive } = await supabase
          .from('payments')
          .select('amount, payment_method')
          .eq('sale_id', orderId);
        const pmTotals: Record<string, number> = {};
        for (const p of salePaymentsForArchive || []) {
          const m = (p as any).payment_method || 'unknown';
          pmTotals[m] = (pmTotals[m] || 0) + Number((p as any).amount || 0);
        }
        const pmKeys = Object.keys(pmTotals).filter(k => k !== 'unknown');
        // Prefer the payment_method already stored on the sale (set at POS time).
        // Only fall back to deriving from payments table when the sale field is empty.
        const derivedPM =
          fullSaleData.payment_method
            ? fullSaleData.payment_method
            : pmKeys.length > 1
              ? 'mixed'
              : pmKeys.length === 1
                ? pmKeys[0]
                : null;

        const { error: archiveError } = await supabase.from('deleted_sales').insert({
          original_sale_id: fullSaleData.id,
          client_id: fullSaleData.client_id || null,
          client_name: fullSaleData.client_name || '',
          date: fullSaleData.date || null,
          total: fullSaleData.total || 0,
          subtotal: fullSaleData.subtotal || 0,
          discount_total: fullSaleData.discount_total || 0,
          amount_paid: fullSaleData.amount_paid || 0,
          remaining_balance: fullSaleData.remaining_balance || 0,
          amount_for_total: fullSaleData.amount_for_total || null,
          status: fullSaleData.status || '',
          payment_method: derivedPM,
          is_credit: fullSaleData.is_credit || false,
          is_invoice: fullSaleData.is_invoice || false,
          is_quote: fullSaleData.is_quote || false,
          is_external: fullSaleData.is_external || false,
          observations: fullSaleData.observations || '',
          driver: fullSaleData.driver || '',
          seller: fullSaleData.seller || '',
          route: fullSaleData.route || '',
          created_by: fullSaleData.created_by || null,
          created_at: fullSaleData.created_at || null,
          updated_at: fullSaleData.updated_at || null,
          deleted_at: new Date().toISOString(),
          deleted_by: user?.id || null,
          deletion_type: 'deleted',
          caja_id: cashRegisterId || null
        });
        if (archiveError) {
          console.error('⚠️ Error archiving sale to deleted_sales:', archiveError);
        } else {
          console.log('✅ Sale archived to deleted_sales:', orderId);
        }
      }

      // STEP 0.7: Capture payment breakdown BEFORE deleting payments
      const { data: salePayments } = await supabase
        .from('payments')
        .select('amount, payment_method')
        .eq('sale_id', orderId);
      let cashPaid = 0, cardPaid = 0, transferPaid = 0;
      for (const p of salePayments || []) {
        const amt = Number((p as any).amount) || 0;
        if ((p as any).payment_method === 'cash') cashPaid += amt;
        else if ((p as any).payment_method === 'card') cardPaid += amt;
        else if ((p as any).payment_method === 'transfer') transferPaid += amt;
      }

      // STEP 1: Get sale items BEFORE deleting to revert inventory
      const { data: saleItems, error: fetchItemsError } = await supabase
        .from('sale_items')
        .select('*')
        .eq('sale_id', orderId);

      if (fetchItemsError) throw fetchItemsError;

      // STEP 2: Revert inventory for ALL products (both general stock and warehouse stock)
      if (saleItems && saleItems.length > 0) {
        for (const item of saleItems) {
          // 2.1 Get current stock and update atomically
          const { data: product, error: productError } = await supabase
            .from('products')
            .select('stock, name')
            .eq('id', item.product_id)
            .single();

          if (productError || !product) {
            console.error(`❌ CRITICAL: Product ${item.product_id} not found`);
            throw new Error(`Error crítico: Producto no encontrado. No se puede revertir inventario. Operación cancelada.`);
          }

          // Update general stock (add back the quantity)
          const newStock = product.stock + item.quantity;
          const { error: updateStockError } = await supabase
            .from('products')
            .update({ stock: newStock })
            .eq('id', item.product_id);

          if (updateStockError) {
            console.error(`❌ CRITICAL: Failed to revert stock for ${item.product_name}:`, updateStockError);
            throw new Error(`Error crítico al revertir inventario de ${product.name}. Operación cancelada.`);
          }

          console.log(`✅ General stock restored for ${product.name}: ${product.stock} → ${newStock} (+${item.quantity})`);

          // 2.2 Revert warehouse stock - return to main warehouses (BODEGA first, then FRIJOL)
          // Get main warehouses
          const { data: warehouses } = await supabase
            .from('almacenes')
            .select('*')
            .in('nombre', ['BODEGA', 'FRIJOL'])
            .eq('activo', true);

          if (warehouses && warehouses.length > 0) {
            // Try to return to BODEGA first
            const bodegaWarehouse = warehouses.find(w => w.nombre === 'BODEGA');
            const targetWarehouse = bodegaWarehouse || warehouses[0];

            // Check if there's existing stock record for this product in target warehouse
            const { data: existingStock } = await supabase
              .from('stock_almacenes')
              .select('stock')
              .eq('almacen_id', targetWarehouse.id)
              .eq('product_id', item.product_id)
              .maybeSingle();

            if (existingStock) {
              // Update existing warehouse stock
              const newWarehouseStock = existingStock.stock + item.quantity;
              await supabase
                .from('stock_almacenes')
                .update({ stock: newWarehouseStock })
                .eq('almacen_id', targetWarehouse.id)
                .eq('product_id', item.product_id);

              console.log(`✅ Warehouse stock restored for ${product.name} in ${targetWarehouse.nombre}: ${existingStock.stock} → ${newWarehouseStock} (+${item.quantity})`);
            } else {
              // Create new warehouse stock record
              await supabase
                .from('stock_almacenes')
                .insert({
                  almacen_id: targetWarehouse.id,
                  product_id: item.product_id,
                  stock: item.quantity
                });

              console.log(`✅ Warehouse stock created for ${product.name} in ${targetWarehouse.nombre}: ${item.quantity}`);
            }
          }

          // 2.3 Create inventory movement record for the reversion
          await supabase
            .from('inventory_movements')
            .insert({
              product_id: item.product_id,
              product_name: product.name,
              type: 'entrada',
              quantity: item.quantity,
              date: new Date().toISOString().split('T')[0],
              reference: `REVERSION-VENTA-${orderId.slice(-6)}`,
              user_name: user?.name || 'Sistema',
              created_by: user?.id
            });
        }
      }

      // STEP 3: Delete sale items (foreign key constraint)
      const { error: itemsError } = await supabase
        .from('sale_items')
        .delete()
        .eq('sale_id', orderId);

      if (itemsError) throw itemsError;

      // STEP 4: Delete payments if any
      const { error: paymentsError } = await supabase
        .from('payments')
        .delete()
        .eq('sale_id', orderId);

      if (paymentsError) throw paymentsError;

      // STEP 5: Delete the sale
      const { error: saleError } = await supabase
        .from('sales')
        .delete()
        .eq('id', orderId);

      if (saleError) throw saleError;

      // STEP 6: Update expected_cash in the cash register that owns this sale.
      // total_sales/total_cash/total_card/total_transfer stay GROSS — the pre-corte display
      // computes NET amounts by subtracting deleted_sales at read time.
      // Look up by caja_id (most reliable), then fallback to user_id.
      const saleRegId = fullSaleData?.caja_id || null;
      let cashRegForUpdate: any = null;
      if (saleRegId) {
        const { data } = await supabase
          .from('cash_registers')
          .select('id, opened_at, opening_amount, total_cash')
          .eq('id', saleRegId)
          .eq('status', 'open')
          .maybeSingle();
        cashRegForUpdate = data;
      }
      if (!cashRegForUpdate && saleData?.created_by) {
        const { data } = await supabase
          .from('cash_registers')
          .select('id, opened_at, opening_amount, total_cash')
          .eq('user_id', saleData.created_by)
          .eq('status', 'open')
          .maybeSingle();
        cashRegForUpdate = data;
      }

      if (cashRegForUpdate) {
        // Recalculate expected_cash: opening + (current total_cash − cash deleted now) + abonos − gastos
        const newExpCash = Math.max(0, (cashRegForUpdate.opening_amount || 0) + (cashRegForUpdate.total_cash || 0) - cashPaid);
        await supabase
          .from('cash_registers')
          .update({ expected_cash: newExpCash })
          .eq('id', cashRegForUpdate.id);
        console.log(`✅ Cash register expected_cash updated after delete — register: ${cashRegForUpdate.id}, cashPaid: ${cashPaid}`);
      }

      // Trigger refresh in parent component
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      // Dispatch event to refresh orders
      window.dispatchEvent(new CustomEvent('posDataUpdate'));
      
      // Notify parent component to refresh orders
      if (onOrderDeleted) {
        onOrderDeleted();
      }
      
      alert('Pedido eliminado exitosamente. El inventario ha sido revertido.');
      
    } catch (err) {
      console.error('Error deleting order:', err);
      alert('Error al eliminar el pedido: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    }
  };

  let filteredOrders = orders.filter(order => {
    const matchesSearch = order.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         order.id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || order.status === statusFilter;
    
    // Apply view mode filter
    if (viewMode === 'guardados') {
      // Only show saved/draft orders
      if (order.status !== 'saved' && order.status !== 'draft') {
        return false;
      }
    }
    // 'todos' mode - apply date filter
    if (viewMode === 'todos') {
      const dateRange = getDateRange(dateFilter);
      if (dateRange) {
        const rawDate = order.date || order.created_at;
        // Date-only strings (YYYY-MM-DD) must be parsed as local to avoid UTC midnight shift
        const orderDate = rawDate && rawDate.length === 10
          ? new Date(rawDate + 'T00:00:00')
          : new Date(rawDate);
        if (orderDate < dateRange.start || orderDate > dateRange.end) {
          return false;
        }
      }
    }
    
    return matchesSearch && matchesStatus;
  });

  // Apply user filter
  if (userFilter === 'mine') {
    filteredOrders = filteredOrders.filter(order => order.created_by === user?.id);
  }
  filteredOrdersRef.current = filteredOrders;
  
  // Count orders by type for the tabs
  const savedOrdersCount = orders.filter(o => o.status === 'saved' || o.status === 'draft').length;
  const allOrdersCount = orders.length;

  // Reset idx on filter change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSelectedOrderIdx(0); }, [filteredOrders.length, searchTerm, viewMode, statusFilter]);

  // Auto-scroll
  useEffect(() => {
    if (!ordersBodyRef.current) return;
    const row = ordersBodyRef.current.querySelector(`[data-order-idx="${selectedOrderIdx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedOrderIdx]);

  // Keyboard nav — capture phase so it fires before other handlers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showDetailModal || showEditSaleModal || viewMode === 'canceladas') return;
      const list = filteredOrdersRef.current;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedOrderIdx(prev => Math.min(prev + 1, list.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedOrderIdx(prev => Math.max(prev - 1, 0)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showDetailModal, showEditSaleModal, viewMode]);

  const handleViewDetails = (order: POSOrder) => {
    setSelectedOrderDetail(order);
    setShowDetailModal(true);
  };

  const generateFallbackTicket = (order: POSOrder): string => {
    const date = order.created_at ? new Date(order.created_at) : new Date(order.date);
    const folio = order.id.slice(-6).toUpperCase();

    const paymentMethodMap: Record<string, string> = {
      cash: 'EFECTIVO',
      card: 'TARJETA',
      transfer: 'TRANSFERENCIA',
      mixed: 'MIXTO',
      credit: 'CREDITO',
      vales: 'VALE DE DEVOLUCION',
      anticipo: 'ANTICIPO',
      cheque: 'CHEQUE',
      pending: 'CREDITO'
    };

    const firstPayment = (order as any).payments?.[0];
    const paymentMethodText = firstPayment
      ? (paymentMethodMap[firstPayment.payment_method] || firstPayment.payment_method.toUpperCase())
      : (order.status === 'pending' ? 'CREDITO' : 'EFECTIVO');

    const paymentLines = (order as any).payments?.map((p: any) => {
      const label = paymentMethodMap[p.payment_method] || p.payment_method.toUpperCase();
      return `${label}: $${Number(p.amount).toFixed(2)}`;
    }).join('\n') || '';

    const productLines = order.items.map(item => {
      const qty = Math.round(item.quantity).toString().padEnd(7);
      const name = (item.product_name || '').substring(0, 17).padEnd(17);
      const price = `$${Number(item.unit_price).toFixed(2)}`.padStart(9);
      const total = `$${Number(item.total).toFixed(2)}`.padStart(9);
      return `${qty} ${name} ${price} ${total}`;
    }).join('\n');

    const content = `DURAN ERP - PUNTO DE VENTA
==========================
CAJA: ${user?.name || 'POS'}
PEPINO 18-19, CENTRAL DE ABASTOS,
MORELIA, MICHOACAN CP 58118
4433336812 Y 4434270991 WHATS: 4437334131
EMAIL: administracion@duranfrutasfinas.com

TICKET DE PAGO (REIMPRESION)

ID VENTA: ${order.id}
FOLIO: ${folio}
FECHA: ${formatDateMX(date)}
HORA: ${date.toLocaleTimeString('es-MX')}

CLIENTE: ${order.client_name}

PRODUCTOS:
--------------------------
CANT.   PRODUCTO          P. UNITARIO   TOTAL
${productLines}
--------------------------

TOTAL: $${Number(order.total).toFixed(2)}

METODO DE PAGO: ${paymentMethodText}
${paymentLines}

*** REIMPRESION - NO ES EL TICKET ORIGINAL ***
GRACIAS POR SU COMPRA
==========================
${date.toLocaleString('es-MX')}
SISTEMA ERP DURAN
`;

    return content.trim() + '\n\x0C';
  };

  const handleReprintTicket = async (order: POSOrder) => {
    try {
      // Try to find ticket in Supabase Storage bucket "Tickets"
      // Check for regular ticket first, then credit tickets
      const possibleFileNames = [
        `Ticket_${order.id}.txt`,
        `Ticket_Credito_Cliente_${order.id}.txt`,
        `Ticket_Credito_Caja_${order.id}.txt`,
        `PreTicket_${order.id}.txt`
      ];

      let ticketFound = false;

      for (const fileName of possibleFileNames) {
        // Try to download the ticket from storage
        const { data: fileData, error: downloadError } = await supabase.storage
          .from('Tickets')
          .download(fileName);

        if (!downloadError && fileData) {
          // Ticket found in storage - download it
          const ticketContent = await fileData.text();
          
          // Create download link
          const blob = new Blob([ticketContent], { type: 'text/plain;charset=utf-8' });
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          const reprintName = fileName.endsWith('_ffd.txt') ? `Reimpresion_${fileName}` : `Reimpresion_${fileName.replace('.txt', '_ffd.txt')}`;
          a.download = reprintName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.URL.revokeObjectURL(url);

          console.log('✅ Ticket reimpreso desde Storage:', fileName);
          ticketFound = true;
          break; // Stop after first ticket found
        }
      }

      if (!ticketFound) {
        // No original ticket found — generate fallback from available sale data
        console.log('⚠️ Ticket no encontrado en Storage para orden:', order.id, '— generando desde datos de venta');
        const fallbackContent = generateFallbackTicket(order);
        const folio = order.id.slice(-6).toUpperCase();
        const blob = new Blob([fallbackContent], { type: 'text/plain;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Reimpresion_Ticket_${folio}_ffd.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        console.log('✅ Ticket de respaldo generado para folio:', folio);

        // Also upload to Storage so future reprints work
        try {
          const uploadBlob = new Blob([fallbackContent], { type: 'text/plain;charset=utf-8' });
          const { error: uploadError } = await supabase.storage
            .from('Tickets')
            .upload(`Ticket_${order.id}.txt`, uploadBlob, { contentType: 'text/plain;charset=utf-8', upsert: true });
          if (uploadError) {
            console.error('⚠️ No se pudo subir el ticket de respaldo:', uploadError);
          } else {
            console.log('✅ Ticket de respaldo subido a Storage:', `Ticket_${order.id}.txt`);
          }
        } catch (uploadErr) {
          console.error('⚠️ Error al subir ticket de respaldo:', uploadErr);
        }
      }
    } catch (error) {
      console.error('Error al reimprimir ticket:', error);
      alert('Error al reimprimir el ticket. Por favor intente de nuevo.');
    }
  };

  const handleViewCancelledTicket = async (sale: any) => {
    setSelectedCancelledSale(sale);
    setCancelledTicketText(null);
    setCancelledPaymentRows([]);
    setLoadingCancelledTicket(true);
    try {
      const saleId = sale.original_sale_id || '';

      // Always fetch live payment rows — these are the authoritative breakdown
      const { data: pmRows } = await supabase
        .from('payments')
        .select('payment_method, amount')
        .eq('sale_id', saleId);
      setCancelledPaymentRows(pmRows || []);

      // Try to find ticket file in Storage
      const possibleFileNames = [
        `Ticket_${saleId}.txt`,
        `Ticket_Credito_Cliente_${saleId}.txt`,
        `Ticket_Credito_Caja_${saleId}.txt`,
        `PreTicket_${saleId}.txt`,
      ];
      // Maps ticket text labels → internal payment_method codes
      const ticketPmMap: Record<string, string> = {
        efectivo: 'cash', tarjeta: 'card', transferencia: 'transfer',
        credito: 'credit', mixto: 'mixed', vale: 'vales', vales: 'vales',
        anticipo: 'anticipo', cheque: 'cheque',
      };

      let found = false;
      for (const fileName of possibleFileNames) {
        const { data: fileData, error } = await supabase.storage.from('Tickets').download(fileName);
        if (!error && fileData) {
          const ticketText = await fileData.text();
          setCancelledTicketText(ticketText);
          found = true;

          // Parse the payment method from the ticket and update the list badge
          const ticketLines = ticketText.split('\n').map((l: string) => l.trim());
          const pmLine = ticketLines.find((l: string) =>
            /^(METODO DE PAGO|FORMA DE PAGO|PAGO):/i.test(l)
          );
          if (pmLine) {
            const rawMethod = pmLine.replace(/^[^:]+:\s*/i, '').trim().toLowerCase();
            const internalCode = ticketPmMap[rawMethod] || rawMethod;
            if (internalCode && internalCode !== sale.payment_method) {
              setDeletedSales(prev => prev.map(s =>
                s.original_sale_id === saleId
                  ? { ...s, payment_method: internalCode }
                  : s
              ));
            }
          }
          break;
        }
      }
      if (!found) {
        // Build fallback text from deleted_sales + payments rows
        const folio = saleId.slice(-6).toUpperCase();
        const pmMap: Record<string, string> = {
          cash: 'EFECTIVO', card: 'TARJETA', transfer: 'TRANSFERENCIA',
          credit: 'CREDITO', mixed: 'MIXTO', vales: 'VALE',
          anticipo: 'ANTICIPO', cheque: 'CHEQUE'
        };
        const uniqueMethods = [...new Set((pmRows || []).map((p: any) => (p.payment_method || '').toLowerCase()))];
        const methodLabel = uniqueMethods.length > 1
          ? 'MIXTO'
          : uniqueMethods.length === 1
            ? (pmMap[uniqueMethods[0]] || uniqueMethods[0].toUpperCase())
            : (pmMap[sale.payment_method] || sale.payment_method || '—');

        const fallback = [
          `DURAN ERP - PUNTO DE VENTA`,
          `==========================`,
          `TICKET CANCELADO (SIN ARCHIVO ORIGINAL)`,
          ``,
          `FOLIO: ${folio}`,
          `FECHA VENTA: ${sale.date ? formatDateMX(sale.date) : '—'}`,
          `CANCELADO: ${sale.deleted_at ? new Date(sale.deleted_at).toLocaleString('es-MX') : '—'}`,
          `CLIENTE: ${sale.client_name || 'Cliente General'}`,
          `TOTAL: $${Number(sale.total || 0).toFixed(2)}`,
          ``,
          `METODO DE PAGO: ${methodLabel}`,
          `*** VENTA CANCELADA ***`,
        ].join('\n');
        setCancelledTicketText(fallback);
      }
    } catch (e) {
      console.error('Error al cargar ticket cancelado:', e);
      setCancelledTicketText('Error al cargar el ticket.');
    } finally {
      setLoadingCancelledTicket(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid': return 'text-green-400';
      case 'pending': return 'text-yellow-400';
      case 'draft': return 'text-blue-400';
      case 'cancelled': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'paid': return 'Pagado';
      case 'pending': return 'Sin Cobrar';
      case 'draft': return 'Borrador';
      case 'cancelled': return 'Cancelado';
      default: return status;
    }
  };
return ( 
  <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50 p-2 sm:p-4">
    <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-2xl lg:max-w-6xl max-h-[95vh] overflow-hidden flex flex-col">
      {/* Header sin degradado, fondo blanco */}
      <div className="bg-white p-2 sm:p-4 border-b border-gray-200 rounded-t-lg flex-shrink-0">
        <div className="flex items-center justify-between mb-2 sm:mb-4">
          <h2 className="text-gray-900 font-bold text-sm sm:text-lg lg:text-xl">Mis Pedidos</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 flex-shrink-0">
            <X size={16} className="sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
          </button>
        </div>
        
        {/* View Mode Tabs */}
        <div className="flex space-x-2 mb-3">
          <button
            onClick={() => setViewMode('guardados')}
            className={`flex items-center px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
              viewMode === 'guardados'
                ? 'bg-orange-500 text-white shadow-md'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Save size={16} className="mr-2" />
            Guardados
            <span className={`ml-2 px-2 py-0.5 rounded-full text-xs ${
              viewMode === 'guardados' ? 'bg-orange-600' : 'bg-gray-300 text-gray-700'
            }`}>
              {savedOrdersCount}
            </span>
          </button>
          <button
            onClick={() => setViewMode('todos')}
            className={`flex items-center px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
              viewMode === 'todos'
                ? 'bg-blue-500 text-white shadow-md'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <List size={16} className="mr-2" />
            Todos
            <span className={`ml-2 px-2 py-0.5 rounded-full text-xs ${
              viewMode === 'todos' ? 'bg-blue-600' : 'bg-gray-300 text-gray-700'
            }`}>
              {allOrdersCount}
            </span>
          </button>
          <button
            onClick={() => setViewMode('canceladas')}
            className={`flex items-center px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
              viewMode === 'canceladas'
                ? 'bg-red-600 text-white shadow-md'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Ban size={16} className="mr-2" />
            Canceladas
          </button>
        </div>

        {/* Search Bar - unified for all tabs */}
        <div className="relative mb-3">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={`w-full bg-gray-100 text-gray-900 pl-10 pr-4 py-2 rounded-lg text-sm border outline-none transition-colors ${
              viewMode === 'canceladas'
                ? 'border-red-200 focus:border-red-400 focus:ring-1 focus:ring-red-400'
                : 'border-gray-200 focus:border-blue-400 focus:ring-1 focus:ring-blue-400'
            }`}
            placeholder={viewMode === 'canceladas' ? 'Buscar cancelada por cliente o folio...' : 'Buscar pedido por cliente o folio...'}
          />
        </div>

        {/* Date Filters - Only visible in "TODOS" mode */}
        {viewMode === 'todos' && (
          <div className="mb-3">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="text-gray-500 text-sm flex items-center">
                <Calendar size={14} className="mr-1" />
                Filtrar:
              </span>
              {(['hoy', 'semana', 'mes', 'todo'] as DateFilter[]).map((filter) => (
                <button
                  key={filter}
                  onClick={() => setDateFilter(filter)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    dateFilter === filter
                      ? 'bg-gray-700 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-gray-300'
                  }`}
                >
                  {filter === 'hoy' ? 'Hoy' : filter === 'semana' ? 'Semana' : filter === 'mes' ? 'Mes' : 'Todo'}
                </button>
              ))}
              <button
                onClick={() => setDateFilter('rango')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center ${
                  dateFilter === 'rango'
                    ? 'bg-blue-500 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-gray-300'
                }`}
              >
                <Calendar size={12} className="mr-1" />
                Rango
              </button>
            </div>
            
            {/* Date Range Picker - Only visible when "Rango" is selected */}
            {dateFilter === 'rango' && (
              <div className="flex flex-wrap items-center gap-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="flex items-center gap-2">
                  <span className="text-gray-600 text-xs font-medium">Inicio</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-2 py-1.5 rounded border border-gray-300 text-sm bg-white focus:border-blue-400 focus:ring-1 focus:ring-blue-400 outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-600 text-xs font-medium">Fin</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-2 py-1.5 rounded border border-gray-300 text-sm bg-white focus:border-blue-400 focus:ring-1 focus:ring-blue-400 outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Additional Filters */}
        <div className={`grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4 ${viewMode === 'canceladas' ? 'hidden' : ''}`}>
          <div>
            <label className="block text-gray-600 text-xs sm:text-sm mb-1">Estatus</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full bg-gray-100 text-gray-900 px-2 sm:px-3 py-1 sm:py-2 rounded text-xs sm:text-sm"
            >
              <option value="">Todos</option>
              <option value="pending">Sin Cobrar</option>
              <option value="paid">Pagado</option>
            </select>
          </div>

          <div>
            <label className="block text-gray-600 text-xs sm:text-sm mb-1">Usuario</label>
            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value as 'all' | 'mine')}
              className="w-full bg-gray-100 text-gray-900 px-2 sm:px-3 py-1 sm:py-2 rounded text-xs sm:text-sm"
            >
              <option value="all">Todos los usuarios</option>
              <option value="mine">Solo mis pedidos</option>
            </select>
          </div>
          <div className="flex items-end">
            <div className="text-gray-600 text-xs sm:text-sm">
              Mostrando {filteredOrders.length} de {orders.length} pedidos
            </div>
          </div>
        </div>
      </div>

      {/* Orders Table */}
<div className="flex-1 overflow-y-auto">
  <div className="min-h-[200px] overflow-x-auto custom-scrollbar">

  {/* ── VENTAS CANCELADAS VIEW ── */}
  {viewMode === 'canceladas' ? (() => {
    const pmLabel = (pm: string | null) => {
      const map: Record<string, string> = {
        cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia',
        credit: 'Crédito', mixed: 'Mixto', vales: 'Vale',
        anticipo: 'Anticipo', cheque: 'Cheque', saved: 'Guardado', draft: 'Guardado'
      };
      return pm ? (map[pm] || pm) : null;
    };
    const pmColor = (pm: string | null) => {
      const map: Record<string, string> = {
        cash: 'bg-green-100 text-green-800', card: 'bg-blue-100 text-blue-800',
        transfer: 'bg-purple-100 text-purple-800', credit: 'bg-yellow-100 text-yellow-800',
        mixed: 'bg-indigo-100 text-indigo-800', vales: 'bg-teal-100 text-teal-800',
        anticipo: 'bg-cyan-100 text-cyan-800', cheque: 'bg-pink-100 text-pink-800',
        saved: 'bg-gray-100 text-gray-600', draft: 'bg-gray-100 text-gray-600'
      };
      return pm ? (map[pm] || 'bg-gray-100 text-gray-700') : '';
    };
    const filtered = deletedSales.filter(s =>
      !searchTerm ||
      (s.client_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.original_sale_id || '').toLowerCase().includes(searchTerm.toLowerCase())
    );
    const totalCancelled = deletedSales.length;
    const totalAmount    = deletedSales.reduce((sum, s) => sum + Number(s.total || 0), 0);

    return (
    <div className="p-4 space-y-4">
      {/* Summary bar */}
      <div className="flex gap-3">
        <div className="flex-1 flex items-center gap-3 bg-white border border-red-200 rounded-xl px-4 py-3 shadow-sm">
          <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center shrink-0">
            <Ban size={16} className="text-red-600" />
          </div>
          <div>
            <div className="text-red-700 font-bold text-xl leading-none">{totalCancelled}</div>
            <div className="text-red-400 text-xs mt-0.5">Canceladas</div>
          </div>
        </div>
        <div className="flex-1 flex items-center gap-3 bg-white border border-red-200 rounded-xl px-4 py-3 shadow-sm">
          <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center shrink-0">
            <span className="text-red-600 font-bold text-sm">$</span>
          </div>
          <div>
            <div className="text-red-700 font-bold text-base leading-none font-mono">
              ${totalAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-red-400 text-xs mt-0.5">Importe total</div>
          </div>
        </div>
      </div>

      {loadingDeletedSales ? (
        <div className="flex justify-center py-10">
          <Loader2 size={24} className="animate-spin text-red-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-14 text-center">
          <Ban size={36} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500 font-medium">No hay ventas canceladas</p>
          <p className="text-gray-400 text-sm mt-1">Las ventas eliminadas aparecerán aquí</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((sale) => (
            <div
              key={sale.id}
              className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex"
            >
              {/* Red left accent */}
              <div className="w-1 shrink-0 bg-red-500" />
              <div className="flex-1 flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-gray-800">
                      #{(sale.original_sale_id || '').slice(-6).toUpperCase()}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
                      Cancelada
                    </span>
                    {pmLabel(sale.payment_method) && (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${pmColor(sale.payment_method)}`}>
                        {pmLabel(sale.payment_method)}
                      </span>
                    )}
                  </div>
                  <div className="text-gray-800 text-sm font-medium mt-1 truncate">
                    {sale.client_name || 'Cliente General'}
                  </div>
                  <div className="flex gap-3 mt-1 flex-wrap">
                    <span className="text-gray-400 text-xs">
                      Venta: {sale.date ? formatDateMX(sale.date) : '—'}
                    </span>
                    <span className="text-red-400 text-xs flex items-center gap-1">
                      <Ban size={10} />
                      {sale.deleted_at ? new Date(sale.deleted_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div className="font-mono font-bold text-base text-red-600">
                      ${(Number(sale.total) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); handleViewCancelledTicket(sale); }}
                    className="p-1.5 rounded-lg bg-gray-100 hover:bg-blue-100 text-gray-500 hover:text-blue-600 transition-colors"
                    title="Ver ticket"
                  >
                    <Eye size={15} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    );
  })() : (

        <table className="w-full text-xs sm:text-sm min-w-[600px]">
          <thead className="bg-gray-100 sticky top-0 border-b border-gray-200">
            <tr>
              <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Folio</th>
              <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Fecha</th>
              <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Importe</th>
              <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Cliente</th>
              <th className="text-center p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Estatus</th>
              <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Vendedor</th>
              <th className="text-center p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody ref={ordersBodyRef}>
            {filteredOrders.map((order, index) => (
              <tr
                key={order.id}
                data-order-idx={index}
                className={`border-b border-gray-200 cursor-pointer transition-colors ${
                  index === selectedOrderIdx ? 'bg-blue-100 border-blue-300' : index % 2 === 0 ? 'bg-white hover:bg-gray-50' : 'bg-gray-50 hover:bg-gray-100'
                }`}
                onClick={() => onSelectOrder(order)}
              >
                <td className="p-1 sm:p-2 lg:p-3 font-mono text-blue-600">
                  {order.id.slice(-6).toUpperCase()}
                </td>
                <td className="p-1 sm:p-2 lg:p-3 text-gray-700">
                  <div>{formatDateMX(order.date)}</div>
                  {order.created_at && (
                    <div className="text-xs text-gray-400">
                      {new Date(order.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })}
                    </div>
                  )}
                </td>
                <td className="p-1 sm:p-2 lg:p-3 text-right font-mono text-green-600 font-bold">
                  ${order.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </td>
                <td className="p-1 sm:p-2 lg:p-3 text-gray-900">
                  <div className="font-medium">
                    <span className="sm:hidden">{order.client_name.length > 10 ? `${order.client_name.substring(0, 10)}...` : order.client_name}</span>
                    <span className="hidden sm:inline">{order.client_name}</span>
                  </div>
                  {order.is_credit && (
                    <div className="text-[10px] sm:text-xs text-orange-500 flex items-center">
                      <CreditCard size={10} className="sm:w-3 sm:h-3 mr-0.5 sm:mr-1" />
                      Crédito
                    </div>
                  )}
                </td>
                <td className="p-1 sm:p-2 lg:p-3 text-center">
                  <span className={`px-1 sm:px-2 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-medium ${getStatusColor(order.status)}`}>
                    {order.status === 'saved' ? 'Guardado' : getStatusText(order.status)}
                  </span>
                  {order.is_credit && order.status === 'pending' && (
                    <div className="text-[10px] sm:text-xs text-red-500 mt-0.5 sm:mt-1 flex items-center justify-center">
                      <CreditCard size={8} className="sm:w-2.5 sm:h-2.5 mr-0.5" />
                      Sin Pagar
                    </div>
                  )}
                  {order.status === 'saved' && (
                    <div className="text-[10px] sm:text-xs text-blue-500 mt-0.5 sm:mt-1 flex items-center justify-center">
                      <FileText size={8} className="sm:w-2.5 sm:h-2.5 mr-0.5" />
                      Guardado
                    </div>
                  )}
                </td>
                <td className="p-1 sm:p-2 lg:p-3 text-gray-700">
                  {order.created_by_name || 'Usuario'}
                </td>
                <td className="p-1 sm:p-2 lg:p-3">
                  <div className="flex items-center justify-center space-x-1 sm:space-x-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if ((order.status === 'paid' || order.status === 'pending') && onFullEditSale) {
                          // Only users with editar_ventas_pagadas permission can edit paid/pending sales
                          if (!user?.editar_ventas_pagadas) {
                            alert('No tienes permiso para editar ventas pagadas o pendientes.');
                            return;
                          }
                          if (confirm('¿Desea editar esta venta? Se eliminará la venta original, se revertirá el inventario y crédito, y podrá modificar productos libremente.')) {
                            onFullEditSale(order);
                            onClose();
                          }
                          return;
                        }
                        if (onEditOrder) {
                          onEditOrder(order);
                        } else {
                          onSelectOrder(order);
                        }
                      }}
                      className={`p-0.5 sm:p-1 ${
                        order.status === 'paid' || order.status === 'pending'
                          ? 'text-orange-500 hover:text-orange-700' 
                          : 'text-blue-600 hover:text-blue-800'
                      }`}
                      title={order.status === 'paid' || order.status === 'pending' 
                        ? "Editar venta (elimina original y abre para edición)" 
                        : "Editar pedido"}
                    >
                      <Edit size={12} className="sm:w-4 sm:h-4" />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewDetails(order);
                      }}
                      className="p-0.5 sm:p-1 text-green-600 hover:text-green-800"
                      title="Ver detalles"
                    >
                      <Eye size={12} className="sm:w-4 sm:h-4" />
                    </button>

                    {(order.status === 'paid' || order.status === 'pending') && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReprintTicket(order);
                        }}
                        className="p-0.5 sm:p-1 text-blue-600 hover:text-blue-800"
                        title="Reimprimir ticket"
                      >
                        <Printer size={12} className="sm:w-4 sm:h-4" />
                      </button>
                    )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteOrder(order.id);
                          }}
                          className="p-0.5 sm:p-1 text-red-600 hover:text-red-800"
                          title="Eliminar pedido"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22m-5-4h-8a2 2 0 00-2 2v2h12V5a2 2 0 00-2-2z" />
                          </svg>
                        </button>

                    {order.status === 'draft' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (order.status === 'paid' || order.status === 'pending') {
                            if (order.status === 'paid') {
                              alert('NO PUEDES EDITAR ESTE PEDIDO PORQUE YA HA SIDO PAGADO');
                            } else if (order.status === 'pending') {
                              alert('NO PUEDES EDITAR ESTE PEDIDO PORQUE FUE DADO A CRÉDITO');
                            }
                          }
                        }}
                        className="p-0.5 sm:p-1 text-red-600 hover:text-red-500"
                        title="A Crédito"
                      >
                        A Crédito
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}

            {filteredOrders.length === 0 && (
              <tr>
                <td colSpan={7} className="p-4 sm:p-8 text-center text-gray-500">
                  No se encontraron pedidos
                </td>
              </tr>
            )}
          </tbody>
        </table>
  )}
        </div>
      </div>

      {/* Summary con degradado naranja a rojo */}
      <div
        className="p-2 sm:p-4 border-t border-gray-200 rounded-b-lg text-white flex-shrink-0"
        style={{
          background: 'linear-gradient(90deg, #ff7f50, #d32f2f)', // naranja a rojo
        }}
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 text-xs sm:text-sm font-semibold">
          <div className="text-center">
            <div className="text-[10px] sm:text-xs lg:text-sm">Total Pedidos</div>
            <div className="text-sm sm:text-base lg:text-lg font-bold">{filteredOrders.length}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] sm:text-xs lg:text-sm">Sin Cobrar</div>
            <div className="text-yellow-300 text-sm sm:text-base lg:text-lg font-bold">
              {filteredOrders.filter(o => o.status === 'pending').length}
            </div>
          </div>
          <div className="text-center lg:block hidden">
            <div className="text-[10px] sm:text-xs lg:text-sm">Pagados</div>
            <div className="text-green-200 text-sm sm:text-base lg:text-lg font-bold">
              {filteredOrders.filter(o => o.status === 'paid').length}
            </div>
          </div>
          <div className="text-center font-mono col-span-2 lg:col-span-1">
            <div className="text-[10px] sm:text-xs lg:text-sm">Importe Total</div>
            <div className="text-sm sm:text-base lg:text-lg font-bold">
              ${filteredOrders.reduce((sum, o) => sum + o.total, 0).toLocaleString('es-MX')}
            </div>
          </div>
          
          {/* Mostrar "Pagados" en móviles/tabletas como overlay o información adicional */}
          <div className="lg:hidden col-span-2 text-center text-[10px] sm:text-xs opacity-75 mt-1">
            Pagados: {filteredOrders.filter(o => o.status === 'paid').length}
          </div>
        </div>
      </div>
    </div>

    {/* Order Detail Modal */}
    {showDetailModal && selectedOrderDetail && (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
        <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
          <div className=" bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-4 rounded-t-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-white font-bold text-xl">
                Detalle del Pedido - #{selectedOrderDetail.id.slice(-6).toUpperCase()}
              </h2>
              <button
                onClick={() => {
                  setShowDetailModal(false);
                  setSelectedOrderDetail(null);
                }}
                className="text-red-100 hover:text-white"
              >
                <X size={24} />
              </button>
            </div>
          </div>

          <div className="p-6">
            {/* Order Information */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div className="bg-gray-50 p-4 rounded-lg">
                <h3 className="font-semibold text-gray-900 mb-3">Información del Pedido</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Folio:</span>
                    <span className="font-mono">#{selectedOrderDetail.id.slice(-6).toUpperCase()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Cliente:</span>
                    <span className="font-medium">{selectedOrderDetail.client_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Fecha:</span>
                    <span>{formatDateMX(selectedOrderDetail.date)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Hora:</span>
                    <span>{new Date(selectedOrderDetail.created_at).toLocaleTimeString('es-MX')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Estado:</span>
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                      selectedOrderDetail.status === 'paid' ? 'bg-green-100 text-green-800' :
                      selectedOrderDetail.status === 'pending' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-blue-100 text-blue-800'
                    }`}>
                      {selectedOrderDetail.status === 'paid' ? 'Pagado' : 
                       selectedOrderDetail.status === 'pending' ? 'Pendiente' : 'Guardado'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-green-50 p-4 rounded-lg">
                <h3 className="font-semibold text-gray-900 mb-3">Resumen Financiero</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">Subtotal:</span>
                    <span className="font-mono">${selectedOrderDetail.subtotal.toFixed(2)}</span>
                  </div>
                  {selectedOrderDetail.discount_total > 0 && (
                    <div className="flex justify-between">
                      <span className="text-gray-600">Descuento:</span>
                      <span className="font-mono text-red-600">-${selectedOrderDetail.discount_total.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-2">
                    <span className="font-semibold text-gray-900">Total:</span>
                    <span className="font-bold text-green-600 text-lg">${selectedOrderDetail.total.toFixed(2)}</span>
                  </div>
                  {selectedOrderDetail.payments && selectedOrderDetail.payments.length > 0 && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Pagado:</span>
                        <span className="font-mono text-blue-600">
                          ${selectedOrderDetail.payments.reduce((sum, p) => sum + p.amount, 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Saldo:</span>
                        <span className="font-mono text-red-600">
                          ${(selectedOrderDetail.total - selectedOrderDetail.payments.reduce((sum, p) => sum + p.amount, 0)).toFixed(2)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Products Detail */}
            <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-6">
              <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
                <h3 className="font-semibold text-gray-900">Productos del Pedido</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="text-left p-3 text-gray-700 font-semibold">Producto</th>
                      <th className="text-center p-3 text-gray-700 font-semibold">Cantidad</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Precio Unit.</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Importe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrderDetail.items.map((item, index) => (
                      <tr key={index} className={`border-b border-gray-200 ${
                        index % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                      }`}>
                        <td className="p-3">
                          <div className="font-medium text-gray-900">{item.product_name}</div>
                          <div className="text-xs text-gray-500">Código: {item.product_code}</div>
                        </td>
                        <td className="p-3 text-center font-semibold text-blue-600">
                          {item.quantity}
                        </td>
                        <td className="p-3 text-right font-mono text-green-600">
                          ${item.unit_price.toFixed(2)}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-gray-900">
                          ${item.total.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-gray-100">
                    <tr>
                      <td colSpan={3} className="p-3 text-right font-semibold text-gray-900">
                        TOTAL:
                      </td>
                      <td className="p-3 text-right font-bold text-green-600 text-lg">
                        ${selectedOrderDetail.total.toFixed(2)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Ticket Information */}
            <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-6">
              <div className="bg-blue-50 px-4 py-3 border-b border-blue-200">
                <h3 className="font-semibold text-blue-900">Información del Ticket</h3>
              </div>
              <div className="p-4">
                {loadingTicket ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                    <span className="ml-2 text-gray-600">Cargando datos del ticket...</span>
                  </div>
                ) : ticketData ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      {ticketData.subtotal && ticketData.subtotal > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Monto Original:</span>
                          <span className="font-bold text-green-700 text-lg">${ticketData.subtotal.toFixed(2)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-gray-600">Método de Pago:</span>
                        <span className="font-semibold text-blue-600">{ticketData.paymentMethod}</span>
                      </div>
                      {ticketData.bankInfo && (
                        <>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Banco:</span>
                            <span className="font-medium">{ticketData.bankInfo.banco}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Cuenta:</span>
                            <span className="font-mono">{ticketData.bankInfo.cuenta}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Tipo:</span>
                            <span className="font-medium">{ticketData.bankInfo.tipo}</span>
                          </div>
                          {ticketData.bankInfo.bancoEmisor && (
                            <div className="flex justify-between">
                              <span className="text-gray-600">Banco Emisor:</span>
                              <span className="font-medium">{ticketData.bankInfo.bancoEmisor}</span>
                            </div>
                          )}
                        </>
                      )}
                      {ticketData.cashReceived && ticketData.cashReceived > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Efectivo Recibido:</span>
                          <span className="font-mono">${ticketData.cashReceived.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.change && ticketData.change > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Cambio:</span>
                          <span className="font-mono text-orange-600">${ticketData.change.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.cardAmount && ticketData.cardAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Tarjeta:</span>
                          <span className="font-mono">${ticketData.cardAmount.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.transferAmount && ticketData.transferAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Transferencia:</span>
                          <span className="font-mono">${ticketData.transferAmount.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.anticipoAmount && ticketData.anticipoAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Anticipo:</span>
                          <span className="font-mono text-green-600">${ticketData.anticipoAmount.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.valeAmount && ticketData.valeAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Vale:</span>
                          <span className="font-mono text-purple-600">${ticketData.valeAmount.toFixed(2)}</span>
                        </div>
                      )}
                      {ticketData.creditAmount && ticketData.creditAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">A Crédito:</span>
                          <span className="font-mono text-red-600">${ticketData.creditAmount.toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <span className="text-gray-600">Observaciones:</span>
                        <span className="font-medium text-right max-w-[200px]">{ticketData.observations || 'Sin observaciones'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Chofer:</span>
                        <span className="font-medium">{ticketData.driver || 'Sin chofer'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Vendedor:</span>
                        <span className="font-medium">{ticketData.seller || 'Sin vendedor'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Ruta:</span>
                        <span className="font-medium">{ticketData.route || 'Sin ruta'}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Método de Pago:</span>
                      <span className="font-semibold text-blue-600">
                        {selectedOrderDetail.payment_method === 'mixed' ? 'MIXTO'
                          : selectedOrderDetail.payment_method === 'cash' ? 'EFECTIVO'
                          : selectedOrderDetail.payment_method === 'card' ? 'TARJETA'
                          : selectedOrderDetail.payment_method === 'transfer' ? 'TRANSFERENCIA'
                          : selectedOrderDetail.payment_method === 'credit' ? 'CRÉDITO'
                          : (selectedOrderDetail.payment_method || 'N/A').toUpperCase()}
                      </span>
                    </div>
                    {selectedOrderDetail.payments && selectedOrderDetail.payments.length > 0 && (() => {
                      const pmMap: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', credit: 'Crédito' };
                      const totals: Record<string, number> = {};
                      for (const p of selectedOrderDetail.payments) {
                        const m = p.payment_method || 'otros';
                        totals[m] = (totals[m] || 0) + p.amount;
                      }
                      return Object.entries(totals).map(([method, amount]) => (
                        <div key={method} className="flex justify-between">
                          <span className="text-gray-600">{pmMap[method] || method}:</span>
                          <span className="font-mono">${amount.toFixed(2)}</span>
                        </div>
                      ));
                    })()}
                    <p className="text-xs text-gray-400 pt-2">Ticket original no disponible (venta anterior al almacenamiento)</p>
                  </div>
                )}
              </div>
            </div>

            {/* Payment History */}
            {selectedOrderDetail.payments && selectedOrderDetail.payments.length > 0 && (
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-6">
                <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
                  <h3 className="font-semibold text-gray-900">Historial de Pagos</h3>
                </div>
                <div className="p-4">
                  <div className="space-y-3">
                    {selectedOrderDetail.payments.map((payment, index) => {
                      const pmLabels: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', credit: 'Crédito', mixed: 'Mixto' };
                      const pmLabel = pmLabels[payment.payment_method] || (payment.payment_method || 'Pago').charAt(0).toUpperCase() + (payment.payment_method || 'pago').slice(1);
                      return (
                        <div key={index} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                          <div>
                            <div className="font-medium text-gray-900">Pago #{payment.reference}</div>
                            <div className="text-sm text-gray-500">{pmLabel}</div>
                          </div>
                          <div className="text-right">
                            <div className="font-bold text-green-600">${payment.amount.toFixed(2)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end space-x-4">
              <button
                onClick={() => {
                  setShowDetailModal(false);
                  setSelectedOrderDetail(null);
                }}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
              >
                Cerrar
              </button>
              {selectedOrderDetail.status !== 'paid' && onEditOrder && (
                <button
                  onClick={() => {
                    setShowDetailModal(false);
                    setSelectedOrderDetail(null);
                    if (selectedOrderDetail.status === 'saved') {
                      onEditOrder(selectedOrderDetail);
                    } else {
                      alert('Solo se pueden editar pedidos guardados');
                    }
                  }}
                  className={`px-4 py-2 rounded-lg transition-colors ${
                    selectedOrderDetail.status === 'saved'
                      ? 'bg-blue-600 text-white hover:bg-blue-700'
                      : 'bg-gray-400 text-gray-700 cursor-not-allowed'
                  }`}
                  disabled={selectedOrderDetail.status !== 'saved'}
                >
                  {selectedOrderDetail.status === 'saved' ? 'Editar Pedido' : 'No Editable'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    )}

    {/* Edit Sale Modal for paid/pending orders */}
    {showEditSaleModal && orderToEdit && (
      <POSEditSaleModal
        order={orderToEdit}
        onClose={() => {
          setShowEditSaleModal(false);
          setOrderToEdit(null);
        }}
        onSaleUpdated={() => {
          if (onOrderDeleted) {
            onOrderDeleted();
          }
        }}
        cashRegisterId={cashRegisterId}
      />
    )}

    {/* Cancelled sale ticket viewer modal */}
    {selectedCancelledSale && (() => {
      // ── Parse raw ticket text into structured data ──
      const parseTicket = (raw: string) => {
        const lines = raw.split('\n').map(l => l.trim());
        const get = (prefix: string) => {
          const l = lines.find(l => l.toUpperCase().startsWith(prefix.toUpperCase()));
          return l ? l.slice(prefix.length).trim() : '';
        };
        // Products: lines after "CANT.   PRODUCTO" header until empty/separator
        const prodHeaderIdx = lines.findIndex(l => /^CANT\.?\s+PRODUCTO/i.test(l));
        const products: { qty: string; name: string; unitPrice: string; total: string }[] = [];
        if (prodHeaderIdx !== -1) {
          for (let i = prodHeaderIdx + 1; i < lines.length; i++) {
            const l = lines[i];
            if (!l || /^[-=*]+$/.test(l) || /^(SUBTOTAL|TOTAL|DESCUENTO|METODO|FORMA|EFECTIVO|TARJETA|CAMBIO|GRACIAS|SISTEMA)/i.test(l)) break;
            // Format: "1.000   NECTARIN BLANCO G $  390.00 $  390.00"
            const m = l.match(/^(\S+)\s+(.+?)\s+\$?\s*([\d,.]+)\s+\$?\s*([\d,.]+)\s*$/);
            if (m) products.push({ qty: m[1], name: m[2].trim(), unitPrice: m[3], total: m[4] });
          }
        }
        // Capture everything from the METODO DE PAGO / PAGO line to the end of the payment block.
        // This grabs DESGLOSE DE PAGO, VALES APLICADOS, VAL-XXXXX, TOTAL VALES, TARJETA, etc.
        const paymentLines: string[] = [];
        const paymentStartIdx = lines.findIndex(l =>
          /^(METODO DE PAGO|FORMA DE PAGO|DESGLOSE DE PAGO|PAGO:)/i.test(l)
        );
        if (paymentStartIdx !== -1) {
          // Skip the "METODO DE PAGO: X" line itself (already in `metodo`); start after it
          for (let i = paymentStartIdx + 1; i < lines.length; i++) {
            const l = lines[i];
            // Stop at non-payment sections
            if (/^(OBSERVACIONES|CHOFER|VENDEDOR|RUTA|LE ATENDIO|AVATAR|GRACIAS|SISTEMA|NO ES EL CORTE|REIMPRESION|\*\*\* REIMP|\*\*\* VENTA CANCEL|\*\*\* VENTA A CRED|CONSERVE|PAGARE|EXPEDIDO|DEBO Y|FECHA DE VENCIM)/i.test(l)) break;
            // Skip pure separator lines
            if (/^[-=*]{3,}$/.test(l)) continue;
            // Skip blank lines at the very start
            if (!l && paymentLines.length === 0) continue;
            paymentLines.push(l);
          }
        }
        // Strip leading $ sign from amount strings so we don't double-print it
        const getAmt = (prefix: string) => get(prefix).replace(/^\$\s*/, '');
        return {
          caja: get('CAJA:'),
          tipo: lines.find(l => /COMPROBANTE|RECIBO|TICKET DE PAGO|PREVENTA|CREDITO/i.test(l) && !l.includes('ID')) || '',
          idVenta: get('ID VENTA:'),
          folio: get('FOLIO:'),
          fecha: get('FECHA:'),
          hora: get('HORA:'),
          cliente: get('CLIENTE:'),
          subtotal: getAmt('SUBTOTAL:'),
          descuento: getAmt('DESCUENTO:'),
          total: getAmt('TOTAL:'),
          metodo: get('METODO DE PAGO:') || get('FORMA DE PAGO:') || get('PAGO:'),
          observaciones: get('OBSERVACIONES:'),
          chofer: get('CHOFER:'),
          vendedor: get('VENDEDOR:'),
          ruta: get('RUTA:'),
          products,
          paymentLines,
          isFallback: raw.includes('SIN ARCHIVO ORIGINAL'),
        };
      };

      const t = cancelledTicketText ? parseTicket(cancelledTicketText) : null;
      const folio = (selectedCancelledSale.original_sale_id || '').slice(-6).toUpperCase();

      return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[92vh]">

          {/* Modal header */}
          <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-red-600 to-red-500 rounded-t-2xl">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                <Ban size={16} className="text-white" />
              </div>
              <div>
                <h3 className="font-bold text-white text-base leading-tight">Venta Cancelada</h3>
                <p className="text-red-100 text-xs">Folio #{folio}</p>
              </div>
            </div>
            <button
              onClick={() => { setSelectedCancelledSale(null); setCancelledTicketText(null); }}
              className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto">
            {loadingCancelledTicket ? (
              <div className="flex justify-center items-center py-20">
                <Loader2 size={28} className="animate-spin text-red-400" />
                <span className="ml-3 text-gray-500">Cargando ticket...</span>
              </div>
            ) : !cancelledTicketText ? (
              <p className="text-center text-gray-400 py-16">No se pudo cargar el ticket.</p>
            ) : t ? (
              <div className="p-5 space-y-4">

                {/* Store header */}
                <div className="text-center pb-3 border-b border-dashed border-gray-200">
                  <p className="font-bold text-gray-800 text-base">DURAN ERP</p>
                  <p className="text-xs text-gray-500">Pepino 18-19, Central de Abastos, Morelia, Mich.</p>
                  {t.caja && <p className="text-xs text-gray-400 mt-1">Caja: <span className="font-medium text-gray-600">{t.caja}</span></p>}
                </div>

                {/* Cancelled banner */}
                <div className="flex items-center justify-center gap-2 bg-red-50 border border-red-200 rounded-xl py-2.5">
                  <Ban size={14} className="text-red-500" />
                  <span className="text-red-600 font-semibold text-sm">VENTA CANCELADA</span>
                </div>

                {/* Sale info grid */}
                <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                  {[
                    { label: 'Folio', value: t.folio || `#${folio}` },
                    { label: 'Fecha', value: t.fecha },
                    { label: 'Hora', value: t.hora },
                    { label: 'Cliente', value: t.cliente || selectedCancelledSale.client_name },
                    t.vendedor ? { label: 'Vendedor', value: t.vendedor } : null,
                    t.chofer   ? { label: 'Chofer',   value: t.chofer }   : null,
                    t.ruta     ? { label: 'Ruta',     value: t.ruta }     : null,
                  ].filter(Boolean).map((row: any) => (
                    <div key={row.label} className="flex justify-between items-start gap-2">
                      <span className="text-xs text-gray-400 shrink-0 w-20">{row.label}</span>
                      <span className="text-xs font-medium text-gray-700 text-right">{row.value || '—'}</span>
                    </div>
                  ))}
                </div>

                {/* Products */}
                {t.products.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Productos</p>
                    <div className="rounded-xl border border-gray-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-gray-100">
                          <tr>
                            <th className="text-left px-3 py-2 text-gray-500 font-semibold">Cant.</th>
                            <th className="text-left px-3 py-2 text-gray-500 font-semibold">Producto</th>
                            <th className="text-right px-3 py-2 text-gray-500 font-semibold">P.U.</th>
                            <th className="text-right px-3 py-2 text-gray-500 font-semibold">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {t.products.map((p, i) => (
                            <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                              <td className="px-3 py-2 font-mono text-gray-600">{p.qty}</td>
                              <td className="px-3 py-2 text-gray-700">{p.name}</td>
                              <td className="px-3 py-2 text-right font-mono text-gray-600">${p.unitPrice}</td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-gray-800">${p.total}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Totals */}
                <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                  {t.subtotal && (
                    <div className="flex justify-between text-sm text-gray-600">
                      <span>Subtotal</span><span className="font-mono">${t.subtotal}</span>
                    </div>
                  )}
                  {t.descuento && (
                    <div className="flex justify-between text-sm text-green-600">
                      <span>Descuento</span><span className="font-mono">-${t.descuento}</span>
                    </div>
                  )}
                  {t.total && (
                    <div className="flex justify-between text-base font-bold text-gray-800 border-t border-gray-200 pt-2 mt-1">
                      <span>Total</span><span className="font-mono">${t.total}</span>
                    </div>
                  )}
                </div>

                {/* Payment method — always use live payments table rows */}
                {(() => {
                  const pmMap: Record<string, string> = {
                    cash: 'EFECTIVO', card: 'TARJETA', transfer: 'TRANSFERENCIA',
                    credit: 'CRÉDITO', mixed: 'MIXTO', vales: 'VALE',
                    anticipo: 'ANTICIPO', cheque: 'CHEQUE'
                  };
                  const rows = cancelledPaymentRows;
                  const uniqueMethods = [...new Set(rows.map((p: any) => (p.payment_method || '').toLowerCase()))];
                  const methodLabel = rows.length > 0
                    ? (uniqueMethods.length > 1 ? 'MIXTO' : (pmMap[uniqueMethods[0]] || uniqueMethods[0].toUpperCase()))
                    : (t.metodo || null);
                  const hasData = methodLabel || rows.length > 0 || (t && t.paymentLines.length > 0);
                  if (!hasData) return null;
                  return (
                    <div className="bg-blue-50 rounded-xl p-4">
                      <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-2">Método de pago</p>
                      {methodLabel && <p className="text-sm font-semibold text-blue-800 mb-2">{methodLabel}</p>}
                      {rows.length > 0 ? (
                        <div className="space-y-1">
                          {rows.map((p: any, i: number) => (
                            <div key={i} className="flex justify-between text-xs text-blue-700">
                              <span>{pmMap[(p.payment_method || '').toLowerCase()] || (p.payment_method || '').toUpperCase()}</span>
                              <span className="font-mono font-semibold">${Number(p.amount || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                            </div>
                          ))}
                        </div>
                      ) : t.paymentLines.length > 0 ? (
                        t.paymentLines.map((l: string, i: number) => (
                          <p key={i} className="text-xs text-blue-600 mt-1">{l}</p>
                        ))
                      ) : null}
                    </div>
                  );
                })()}

                {/* Observations */}
                {t.observaciones && (
                  <div className="bg-yellow-50 rounded-xl p-3">
                    <p className="text-xs font-semibold text-yellow-700 mb-1">Observaciones</p>
                    <p className="text-xs text-yellow-800">{t.observaciones}</p>
                  </div>
                )}

                {/* Cancellation info */}
                {selectedCancelledSale.deleted_at && (
                  <div className="flex items-center gap-2 text-xs text-red-400 border-t border-dashed border-gray-200 pt-3">
                    <Ban size={12} />
                    <span>Cancelada el {new Date(selectedCancelledSale.deleted_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                )}

                {t.isFallback && (
                  <p className="text-center text-xs text-gray-400 italic">Sin archivo original — datos reconstruidos desde la base de datos</p>
                )}
              </div>
            ) : null}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-gray-200 flex items-center justify-between gap-3">
            <div className="flex gap-2">
              {/* Download raw ticket file */}
              {cancelledTicketText && (
                <button
                  onClick={() => {
                    const folio = (selectedCancelledSale?.original_sale_id || '').slice(-6).toUpperCase();
                    const blob = new Blob([cancelledTicketText], { type: 'text/plain;charset=utf-8' });
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `Ticket_Cancelado_${folio}.txt`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    window.URL.revokeObjectURL(url);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-sm font-medium transition-colors border border-blue-200"
                  title="Descargar archivo de ticket .txt"
                >
                  <FileText size={14} />
                  Descargar .txt
                </button>
              )}
              {/* Print styled view */}
              {cancelledTicketText && (
                <button
                  onClick={() => {
                    const folio = (selectedCancelledSale?.original_sale_id || '').slice(-6).toUpperCase();
                    const printWin = window.open('', '_blank', 'width=400,height=700');
                    if (!printWin) return;
                    printWin.document.write(`<html><head><title>Ticket Cancelado #${folio}</title>
                      <style>body{font-family:monospace;font-size:12px;white-space:pre-wrap;padding:16px;} </style>
                      </head><body>${cancelledTicketText.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</body></html>`);
                    printWin.document.close();
                    printWin.focus();
                    printWin.print();
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 bg-gray-50 hover:bg-gray-100 text-gray-700 rounded-xl text-sm font-medium transition-colors border border-gray-200"
                  title="Imprimir ticket"
                >
                  <Printer size={14} />
                  Imprimir
                </button>
              )}
            </div>
            <button
              onClick={() => { setSelectedCancelledSale(null); setCancelledTicketText(null); setCancelledPaymentRows([]); }}
              className="px-5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-sm font-medium transition-colors"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
      );
    })()}
  </div>
);
}