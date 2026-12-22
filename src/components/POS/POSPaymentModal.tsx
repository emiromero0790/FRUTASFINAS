import React, { useState, useEffect } from 'react';

import { X, CreditCard, DollarSign, Smartphone, Calculator, AlertTriangle, Lock, FileText, Package } from 'lucide-react';

import { POSOrder, POSClient, PaymentBreakdown } from '../../types/pos';

import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { PermissionModal } from '../Common/PermissionModal';
import { useOnlineStatus } from '../../context/OnlineStatusContext';
import { getOfflineClients, OfflineClient } from '../../db/indexeddb';
import { formatDateMX, getMexicoCityDateString } from '../../utils/timezone';
import { amountInWords as toAmountInWords } from '../../utils/amountInWords';
import { ticketItemsText, wrapText, TICKET_WIDTH, compactTicket, centerText } from '../../utils/ticketItems';
import { mergeByProduct } from '../../utils/orderLines';
import { shouldChargeOnEnter, paymentCoversAmount } from '../../utils/enterToCharge';
import { money } from '../../utils/money';
import { findStockIssues, stockLookup } from '../../utils/stockCheck';



interface Vale {
  id: string;
  folio_vale: string;
  cliente: string;
  importe: number;
  disponible: number;
  estatus: 'HABILITADO' | 'USADO' | 'VENCIDO';
}

interface Anticipo {
  id: string;
  ticket_number: string;
  client_name: string;
  amount: number;
  remaining_amount: number;
  date: string;
}

interface CuentaBancaria {
  id: string;
  banco: string;
  numero_cuenta: string;
  tipo: string;
  activa: boolean;
}

const DEFAULT_BANK_ACCOUNTS: CuentaBancaria[] = [
  { id: '1', banco: 'BBVA', numero_cuenta: '0123456789012345', tipo: 'Cuenta de cheques', activa: true },
  { id: '2', banco: 'Banorte', numero_cuenta: '9876543210987654', tipo: 'Cuenta de cheques', activa: true },
  { id: '3', banco: 'Santander', numero_cuenta: '1111222233334444', tipo: 'Cuenta empresarial', activa: true },
];



interface POSPaymentModalProps {

  order: POSOrder;

  client: POSClient | null;

  onClose: () => void;

  /** Devuelve true cuando la venta quedó cobrada. */
  onConfirm: (paymentData: any) => boolean | void | Promise<boolean | void>;

  onProcessPayment?: (orderId: string, paymentData: any) => Promise<any>;
  beforeProcessPayment?: () => Promise<boolean>;

  /** Existencias que ya tiene la caja; se usan si no se puede leer la base al cobrar. */
  products?: Array<{ id: string; stock: number }>;

}



/** Ticket listo para descargarse (la caja imprime los archivos *_ffd.txt). */
interface TicketDownload {
  content: string;
  fileName: string;
  /** Espera antes de descargarlo, para que la impresora no junte dos tickets. */
  delayMs?: number;
}

function downloadTicketFile({ content, fileName }: TicketDownload) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

/** Imprime los tickets juntados durante el cobro. Se llama solo cuando la venta
 *  ya quedó guardada: si el cobro falla o se detiene, no sale ningún ticket. */
function printTicketDownloads(downloads: TicketDownload[]) {
  for (const download of downloads) {
    if (download.delayMs) setTimeout(() => downloadTicketFile(download), download.delayMs);
    else downloadTicketFile(download);
  }
}

export function POSPaymentModal({order, client, onClose, onConfirm, onProcessPayment, beforeProcessPayment, products = [] }: POSPaymentModalProps) {
  const { user, hasPermission } = useAuth();

  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'transfer' | 'credit' | 'mixed' | 'vales' | 'anticipo'>('cash');
  // A Cliente General no se le vende a crédito: no se muestra el recuadro CRÉDITO.
  // Se decide por el cliente de la nota: si es un cliente real cuyos datos aún no
  // cargan, el recuadro sigue apareciendo.
  const isGeneralClientSale = !order.client_id || order.client_id === 'general'
    || client?.id === 'general' || client?.name === 'Cliente General';

  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown>({

    cash: 0,

    card: 0,

    transfer: 0,

    credit: 0

  });
  
  // Unified payment amounts for the new all-in-one design
  const [unifiedPayments, setUnifiedPayments] = useState({
    efectivo: 0,
    tarjeta: 0,
    transferencia: 0,
    credito: 0,
    cheque: 0
  });
  
  // Cheque details
  const [chequeDetails, setChequeDetails] = useState({
    banco_emisor: '',
    numero_cheque: '',
    cuenta_receptora_id: ''
  });
  
  // Discount in modal
  const [modalDiscount, setModalDiscount] = useState(order.discount_total || 0);

  const [cashReceived, setCashReceived] = useState(0);
  const [paymentAmount, setPaymentAmount] = useState(0);

  const [isPartialPayment, setIsPartialPayment] = useState(false);

  const [printTicket, setPrintTicket] = useState(true);

  const [printA4, setPrintA4] = useState(false);


  const [showCreditAuthModal, setShowCreditAuthModal] = useState(false);
  const [creditAuthReason, setCreditAuthReason] = useState<'exceeded' | 'cliente_general'>('exceeded');

  const [adminPassword, setAdminPassword] = useState('');

  const [clientVales, setClientVales] = useState<Vale[]>([]);
  const [selectedVales, setSelectedVales] = useState<Vale[]>([]);
  // Los vales de "Cliente General" no tienen dueño: solo se muestran al escribir su folio.
  const [valeFolioSearch, setValeFolioSearch] = useState('');
  const [loadingVales, setLoadingVales] = useState(false);
  
  const [clientAnticipos, setClientAnticipos] = useState<Anticipo[]>([]);
  const [selectedAnticipos, setSelectedAnticipos] = useState<Anticipo[]>([]);
  const [loadingAnticipos, setLoadingAnticipos] = useState(false);
  const [valeCashReceived, setValeCashReceived] = useState<number>(0);
  const [anticipoCashReceived, setAnticipoCashReceived] = useState<number>(0);
  const [valeComplementMethod, setValeComplementMethod] = useState<'cash' | 'transfer' | 'mixed'>('cash');
  const [anticipoComplementMethod, setAnticipoComplementMethod] = useState<'cash' | 'transfer' | 'mixed'>('cash');
  const [valeTransferAmount, setValeTransferAmount] = useState<number>(0);
  const [anticipoTransferAmount, setAnticipoTransferAmount] = useState<number>(0);

  const totalValesAmount = selectedVales.reduce((sum, v) => sum + v.disponible, 0);
  const totalAnticiposAmount = selectedAnticipos.reduce((sum, a) => sum + a.remaining_amount, 0);
  
  const selectedVale = selectedVales.length > 0 ? { ...selectedVales[0], disponible: totalValesAmount } : null;
  const selectedAnticipo = selectedAnticipos.length > 0 ? { ...selectedAnticipos[0], remaining_amount: totalAnticiposAmount } : null;
  const [showStockValidation, setShowStockValidation] = useState(false);
  const [stockIssues, setStockIssues] = useState<Array<{product_name: string, required: number, available: number}>>([]);
  const [pendingPaymentData, setPendingPaymentData] = useState<any>(null);
  const [stockOverride, setStockOverride] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [permissionMessage, setPermissionMessage] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const confirmingRef = React.useRef(false);

  // Auto-distribute all products state
  const [autoDistribution, setAutoDistribution] = useState<{[productId: string]: {warehouse_id: string; warehouse_name: string; quantity: number}[]}>({});
  const [autoDistributeLoading, setAutoDistributeLoading] = useState(false);
  const [autoDistributeComplete, setAutoDistributeComplete] = useState(false);
  const [autoDistributeErrors, setAutoDistributeErrors] = useState<string[]>([]);

  // Bank accounts for transfers
  const [bankAccounts, setBankAccounts] = useState<CuentaBancaria[]>(DEFAULT_BANK_ACCOUNTS);
  const [selectedBankAccount, setSelectedBankAccount] = useState<CuentaBancaria | null>(null);
  const [bancoEmisor, setBancoEmisor] = useState('');
  const [loadingBankAccounts, setLoadingBankAccounts] = useState(false);

  // Offline credit sales
  const { isOnline } = useOnlineStatus();
  const [offlineClients, setOfflineClients] = useState<OfflineClient[]>([]);

  // Load offline clients when offline
  useEffect(() => {
    const loadOfflineClients = async () => {
      if (!isOnline) {
        const clients = await getOfflineClients();
        setOfflineClients(clients);
        console.log(`📴 ${clients.length} clientes cargados desde IndexedDB para modo offline`);
      }
    };
    loadOfflineClients();
  }, [isOnline]);

  // Get client data from offline storage if needed
  const getOfflineClientData = (): OfflineClient | null => {
    if (!client) return null;
    return offlineClients.find(c => c.id === client.id) || null;
  };

  // Fetch bank accounts from database
  React.useEffect(() => {
    const fetchBankAccounts = async () => {
      setLoadingBankAccounts(true);
      try {
        const { data, error } = await supabase
          .from('bank_accounts')
          .select('*')
          .eq('activa', true)
          .order('banco', { ascending: true });

        if (error) {
          console.log('Using default bank accounts:', error.message);
          setBankAccounts(DEFAULT_BANK_ACCOUNTS);
        } else if (data && data.length > 0) {
          setBankAccounts(data.map(item => ({
            id: item.id,
            banco: item.banco,
            numero_cuenta: item.numero_cuenta,
            tipo: item.tipo,
            activa: item.activa
          })));
        } else {
          setBankAccounts(DEFAULT_BANK_ACCOUNTS);
        }
      } catch (err) {
        console.log('Using default bank accounts');
        setBankAccounts(DEFAULT_BANK_ACCOUNTS);
      } finally {
        setLoadingBankAccounts(false);
      }
    };

    fetchBankAccounts();
  }, []);

  // Calculate remaining balance for paid orders - fetch from database
  const [orderData, setOrderData] = useState<any>(() => ({
    total: order.total,
    amount_paid: order.amount_paid || 0,
    remaining_balance: order.total - (order.amount_paid || 0)
  }));
  const [loadingOrderData, setLoadingOrderData] = useState(true);

  // Fetch current order data from database to get accurate payment info
  React.useEffect(() => {
    const fetchOrderData = async () => {
      if (order.id.startsWith('temp-')) {
        // New order - use order data directly
        setOrderData({
          total: order.total,
          amount_paid: 0,
          remaining_balance: order.total
        });
        setLoadingOrderData(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('sales')
          .select('total, amount_paid, remaining_balance')
          .eq('id', order.id)
          .single();

        if (error) throw error;
        setOrderData(data);
      } catch (err) {
        console.error('Error fetching order data:', err);
        // Fallback to order data
        setOrderData({
          total: order.total,
          amount_paid: order.amount_paid || 0,
          remaining_balance: order.total - (order.amount_paid || 0)
        });
      } finally {
        setLoadingOrderData(false);
      }
    };

    fetchOrderData();
  }, [order.id, order.total]);

  // Calculate payment amounts based on database data
  const amountPaid = orderData?.amount_paid || 0;
  const orderTotal = order.total; // Always use current order total from POSOrderPanel
  const remainingBalance = orderData?.remaining_balance || (orderTotal - amountPaid);
  const isAlreadyPaid = amountPaid > 0;
  
  // Use remaining balance as the amount to pay
  const amountToPay = Math.max(0, orderTotal - amountPaid);


  // Initialize payment amounts with remaining balance
  React.useEffect(() => {
    if (!loadingOrderData && amountToPay > 0) {
      setCashReceived(amountToPay);
      setPaymentAmount(amountToPay);
      setPaymentBreakdown(prev => ({
        ...prev,
        cash: amountToPay
      }));
    }
  }, [amountToPay, loadingOrderData]);

  // Fetch client vales when client changes (including Cliente General)
  React.useEffect(() => {
    const loadVales = async () => {
      const clientNameToSearch = client?.name || 'Cliente General';
      setLoadingVales(true);
      try {
        const { data, error } = await supabase
          .from('vales_devolucion')
          .select('*')
          .eq('cliente', clientNameToSearch)
          .gt('disponible', 0)
          .order('created_at', { ascending: false });

        if (error) {
          console.error('Error fetching client vales:', error);
          setClientVales([]);
          return;
        }
        setClientVales(data || []);
      } catch (err) {
        console.error('Error fetching client vales:', err);
        setClientVales([]);
      } finally {
        setLoadingVales(false);
      }
    };
    loadVales();
  }, [client]);

  // Fetch client anticipos when client changes - must be before any conditional return
  React.useEffect(() => {
    if (!client || client.id === null || client.name === 'Cliente General') {
      setClientAnticipos([]);
      return;
    }

    const loadAnticipos = async () => {
      setLoadingAnticipos(true);
      try {
        // Fetch ALL anticipos (same as POSAdvancesModal)
        const { data: cashMovements, error } = await supabase
          .from('cash_movements')
          .select('*')
          .eq('cargo', 'Anticipo de Cliente')
          .order('created_at', { ascending: false });

        if (error) throw error;

        // Parse usages - EXACTLY same as POSAdvancesModal
        const parseUsages = (description: string): { amount: number }[] => {
          const usages: { amount: number }[] = [];
          const usagePattern = /\|USO:([^:]+):([^:]+):([^|]+)/g;
          let match;
          while ((match = usagePattern.exec(description)) !== null) {
            usages.push({ amount: parseFloat(match[3]) || 0 });
          }
          return usages;
        };
        
        // Parse liquidations - support both old |LIQUIDADO and new |LIQ formats
        const parseLiquidations = (description: string): number => {
          let totalLiquidated = 0;
          
          // Old format: |LIQUIDADO:date:amount
          const oldLiqMatch = description.match(/\|LIQUIDADO:([^:]+):([^|]+)/);
          if (oldLiqMatch) {
            totalLiquidated += parseFloat(oldLiqMatch[2]) || 0;
          }
          
          // New format: |LIQ:date:amount (can be multiple)
          const liqPattern = /\|LIQ:([^:]+):([^|]+)/g;
          let liqMatch;
          while ((liqMatch = liqPattern.exec(description)) !== null) {
            totalLiquidated += parseFloat(liqMatch[2]) || 0;
          }
          
          return totalLiquidated;
        };

        // Process - EXACTLY same as POSAdvancesModal
        const allAnticipos = (cashMovements || []).map((mov: any) => {
          const description = mov.descripcion || '';
          const usages = parseUsages(description);
          const totalUsed = usages.reduce((sum, u) => sum + u.amount, 0);
          const totalLiquidated = parseLiquidations(description);
          // Use |TOTAL:xxx from description if available (monto in DB is only cash portion)
          const totalMatch = description.match(/\|TOTAL:([\d.]+)/);
          const originalAmount = totalMatch ? parseFloat(totalMatch[1]) : Math.abs(mov.monto);
          const remainingAmount = Math.max(0, originalAmount - totalUsed - totalLiquidated);
          const clientName = description.split(' - ')[0] || 'Cliente General';
          
          return {
            id: mov.id,
            ticket_number: `ANT-${mov.id?.toString().slice(-6)?.toUpperCase() || '000000'}`,
            client_name: clientName,
            amount: originalAmount,
            remaining_amount: remainingAmount,
            date: mov.created_at
          };
        });

        // Filter by EXACT client name and remaining > 0
        const clientAnticiposList = allAnticipos.filter(
          (a: any) => a.client_name.toUpperCase().trim() === client.name.toUpperCase().trim() && a.remaining_amount > 0
        );

        console.log('📊 Final anticipos for', client.name, ':', clientAnticiposList.map((a: any) => ({ ticket: a.ticket_number, original: a.amount, remaining: a.remaining_amount })));
        setClientAnticipos(clientAnticiposList);
      } catch (err) {
        console.error('Error fetching client anticipos:', err);
        setClientAnticipos([]);
      } finally {
        setLoadingAnticipos(false);
      }
    };

    loadAnticipos();
  }, [client]);

  // Calculate payment amounts based on database data
  if (loadingOrderData) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
        <div className="bg-white rounded-xl p-6">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Cargando información del pedido...</p>
        </div>
      </div>
    );
  }


  const change = cashReceived - paymentAmount;

  const totalPayment = paymentMethod === 'mixed'
    ? paymentBreakdown.cash + paymentBreakdown.card + paymentBreakdown.transfer + paymentBreakdown.credit
    : paymentAmount;

  // Calculate actual total after modal discount (subtract new discount, add back original if any)
  const actualAmountToPay = Math.max(0, amountToPay - modalDiscount + (order.discount_total || 0));
  
  // Use unified payments for validation (includes all payment types including vales, anticipos, cheque)
  const totalUnifiedPaymentsForValidation = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + totalValesAmount + totalAnticiposAmount;
  const paymentComplete = paymentCoversAmount(totalUnifiedPaymentsForValidation, actualAmountToPay);

  

  // Check if credit exceeds limit

  const creditExceeded = client && (paymentMethod === 'credit' || paymentBreakdown.credit > 0) &&

    (client.balance + paymentAmount) > client.credit_limit;



  // Show payment history if order has payments

  const hasPayments = order.payments && order.payments.length > 0;

  const totalPaid = order.payments?.reduce((sum, p) => sum + p.amount, 0) || 0;



  const validateAdminPassword = (password: string) => {

    return password === 'admin123'; // En producción, validar contra la base de datos

  };



  // Fetch client vales when payment method changes to vales

  const fetchClientVales = async () => {

    if (!client || client.id === null || client.name === 'Cliente General') {
      setClientVales([]);
      return;
    }

    

    setLoadingVales(true);

    try {

      const { data, error } = await supabase

        .from('vales_devolucion')

        .select('*')

        .eq('cliente', client.name)

        .eq('estatus', 'HABILITADO')

        .gt('disponible', 0)

        .order('fecha_expedicion', { ascending: false });



      if (error) throw error;



      const formattedVales: Vale[] = data.map(item => ({

        id: item.id,

        folio_vale: item.folio_vale,

        cliente: item.cliente,

        importe: item.importe,

        disponible: item.disponible,

        estatus: item.estatus

      }));

      

      setClientVales(formattedVales);

    } catch (err) {

      console.error('Error fetching client vales:', err);

      setClientVales([]);

    } finally {

      setLoadingVales(false);

    }

  };

  const handlePaymentBreakdownChange = (method: keyof PaymentBreakdown, amount: number) => {

    setPaymentBreakdown(prev => ({

      ...prev,

      [method]: amount

    }));

  };



  const handleQuickCash = (amount: number) => {

    setCashReceived(amount);

    setPaymentBreakdown(prev => ({

      ...prev,

      cash: Math.min(amount, order.total)

    }));

  };

  // Auto-distribute all products from BODEGA (or FRIJOL if not enough stock)
  const handleAutoDistributeAll = async () => {
    setAutoDistributeLoading(true);
    setAutoDistributeErrors([]);
    setAutoDistributeComplete(false);
    
    try {
      // Fetch warehouses (BODEGA and FRIJOL only)
      const { data: warehousesData, error: whError } = await supabase
        .from('almacenes')
        .select('*')
        .in('nombre', ['BODEGA', 'FRIJOL'])
        .eq('activo', true);

      if (whError) throw whError;

      const bodegaWarehouse = warehousesData?.find(w => w.nombre === 'BODEGA');
      const frijolWarehouse = warehousesData?.find(w => w.nombre === 'FRIJOL');

      if (!bodegaWarehouse && !frijolWarehouse) {
        setAutoDistributeErrors(['No se encontraron almacenes BODEGA o FRIJOL activos']);
        setAutoDistributeLoading(false);
        return;
      }

      const newDistribution: {[productId: string]: {warehouse_id: string; warehouse_name: string; quantity: number}[]} = {};
      const errors: string[] = [];

      // Process each product in the order (sumando sus renglones)
      for (const item of mergeByProduct(order.items)) {
        // Fetch stock for this product in BODEGA and FRIJOL
        const { data: stockData, error: stockError } = await supabase
          .from('stock_almacenes')
          .select('almacen_id, stock, almacenes!stock_almacenes_almacen_id_fkey(id, nombre)')
          .eq('product_id', item.product_id);

        if (stockError) {
          errors.push(`Error al consultar stock de ${item.product_name}`);
          continue;
        }

        const bodegaStock = stockData?.find(s => s.almacen_id === bodegaWarehouse?.id)?.stock || 0;
        const frijolStock = stockData?.find(s => s.almacen_id === frijolWarehouse?.id)?.stock || 0;
        const requiredQty = item.quantity;

        let productDistribution: {warehouse_id: string; warehouse_name: string; quantity: number}[] = [];

        if (bodegaWarehouse && bodegaStock >= requiredQty) {
          // BODEGA can fulfill entire order
          productDistribution = [{
            warehouse_id: bodegaWarehouse.id,
            warehouse_name: 'BODEGA',
            quantity: requiredQty
          }];
        } else if (frijolWarehouse && frijolStock >= requiredQty) {
          // FRIJOL can fulfill entire order
          productDistribution = [{
            warehouse_id: frijolWarehouse.id,
            warehouse_name: 'FRIJOL',
            quantity: requiredQty
          }];
        } else {
          // Need to split between warehouses
          const fromBodega = bodegaWarehouse ? Math.min(bodegaStock, requiredQty) : 0;
          const fromFrijol = frijolWarehouse ? Math.min(frijolStock, requiredQty - fromBodega) : 0;
          
          if (fromBodega > 0) {
            productDistribution.push({
              warehouse_id: bodegaWarehouse!.id,
              warehouse_name: 'BODEGA',
              quantity: fromBodega
            });
          }
          if (fromFrijol > 0) {
            productDistribution.push({
              warehouse_id: frijolWarehouse!.id,
              warehouse_name: 'FRIJOL',
              quantity: fromFrijol
            });
          }
          
          const totalDistributed = fromBodega + fromFrijol;
          if (totalDistributed < requiredQty) {
            errors.push(`${item.product_name}: Stock insuficiente (necesita ${requiredQty}, disponible ${totalDistributed})`);
          }
        }

        newDistribution[item.product_id] = productDistribution;
      }

      setAutoDistribution(newDistribution);
      setAutoDistributeErrors(errors);
      setAutoDistributeComplete(true);

      // Save to localStorage for POSLayout to use
      const warehouseDistributionData = Object.entries(newDistribution).map(([productId, distribution]) => ({
        product_id: productId,
        distribution: distribution
      }));
      localStorage.setItem('warehouseDistribution', JSON.stringify(warehouseDistributionData));

      console.log('✅ Auto-distribution complete:', newDistribution);
      
    } catch (err) {
      console.error('Error in auto-distribute all:', err);
      setAutoDistributeErrors(['Error al auto-distribuir: ' + (err instanceof Error ? err.message : 'Error desconocido')]);
    } finally {
      setAutoDistributeLoading(false);
    }
  };

  // Enter en un monto (o en la casilla de crédito) cobra la venta sin mouse,
  // solo si lo capturado ya cubre lo que falta por pagar.
  const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (shouldChargeOnEnter({
      key: e.key,
      isComposing: e.nativeEvent.isComposing,
      repeat: e.repeat,
      paymentComplete,
      isProcessingPayment,
      otherModalOpen: showCreditAuthModal || showStockValidation || showPermissionModal
    })) {
      handleConfirm();
    }
  };

  // --- MODIFICACIÓN: Lógica de confirmación ahora verifica primero la autorización ---

  const handleConfirm = () => {

    // Evita doble envío: el estado de React tarda un render en actualizarse.
    if (isProcessingPayment || confirmingRef.current) return;
    confirmingRef.current = true;
    setTimeout(() => { confirmingRef.current = false; }, 800);
    setIsProcessingPayment(true);
    
    // Sync unified payments with paymentBreakdown for the new all-in-one design
    const syncedBreakdown = {
      cash: unifiedPayments.efectivo,
      card: unifiedPayments.tarjeta,
      transfer: unifiedPayments.transferencia,
      credit: unifiedPayments.credito
    };
    
    // Update paymentBreakdown to match unified payments
    setPaymentBreakdown(syncedBreakdown);
    
    // Reject negative payment amounts (P0-14)
    if (
      unifiedPayments.efectivo < 0 ||
      unifiedPayments.tarjeta < 0 ||
      unifiedPayments.transferencia < 0 ||
      unifiedPayments.credito < 0 ||
      unifiedPayments.cheque < 0
    ) {
      alert('No se permiten montos negativos en los métodos de pago');
      setIsProcessingPayment(false);
      return;
    }

    // Reject card/transfer/cheque exceeding remaining balance after vales, anticipos and credit (P0-14)
    const valesAppliedCheck = Math.min(totalValesAmount, actualAmountToPay);
    const anticiposAppliedCheck = Math.min(totalAnticiposAmount, Math.max(0, actualAmountToPay - valesAppliedCheck));
    const maxNonCashAllowed = Math.max(0, actualAmountToPay - valesAppliedCheck - anticiposAppliedCheck - unifiedPayments.credito);
    const electronicPayments = unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.cheque;
    if (electronicPayments > maxNonCashAllowed + 0.01) {
      alert(`El pago con tarjeta, transferencia o cheque (${money(electronicPayments)}) no puede superar el saldo por pagar (${money(maxNonCashAllowed)}). Solo el efectivo puede generar cambio.`);
      setIsProcessingPayment(false);
      return;
    }

    // Calculate total unified payment (including vales and anticipos)
    const totalUnifiedPayment = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + valesAppliedCheck + anticiposAppliedCheck;
    const unifiedPaymentComplete = totalUnifiedPayment >= actualAmountToPay - 0.01;
    
    // Use unified payment validation for all payment methods
    if (!unifiedPaymentComplete) {
      alert(`El total de pagos (${money(totalUnifiedPayment)}) debe ser igual o mayor al importe del pedido (${money(actualAmountToPay)})`);
      setIsProcessingPayment(false);
      return;
    }

    // Check credit permission
    if ((paymentMethod === 'credit' || unifiedPayments.credito > 0) && !hasPermission('permiso_ventas_credito')) {
      setPermissionMessage('No tienes el permiso para realizar ventas a crédito. El administrador debe asignártelo desde el ERS.');
      setShowPermissionModal(true);
      setIsProcessingPayment(false);
      return;
    }

    // Check credit limit for credit sales (use unified credito)
    const creditAmount = unifiedPayments.credito > 0 ? unifiedPayments.credito : (paymentMethod === 'credit' ? amountToPay : 0);
    
    // Use offline client data if offline, otherwise use online client data
    let clientBalance = client?.balance || 0;
    let clientCreditLimit = client?.credit_limit || 0;
    
    if (!isOnline && client) {
      const offlineClient = getOfflineClientData();
      if (offlineClient) {
        clientBalance = offlineClient.balance;
        clientCreditLimit = offlineClient.credit_limit;
        console.log('📴 Usando datos de cliente offline:', { balance: clientBalance, limit: clientCreditLimit });
      }
    }
    
    const creditExceededCondition = client && creditAmount > 0 && (clientBalance + creditAmount) > clientCreditLimit;

    if (creditExceededCondition) {
      setCreditAuthReason('exceeded');
      setShowCreditAuthModal(true);
      setIsProcessingPayment(false);
      return;
    }
    
    // Validate credit sale with Cliente General requires admin authorization
    const isClienteGeneral = !client || client.name === 'Cliente General';
    if (isClienteGeneral && creditAmount > 0) {
      setCreditAuthReason('cliente_general');
      setShowCreditAuthModal(true);
      setIsProcessingPayment(false);
      return;
    }

    // Validate bank account for transfer payments (use unified transferencia)
    const hasTransferPayment = unifiedPayments.transferencia > 0 || paymentMethod === 'transfer';
    if (hasTransferPayment && !selectedBankAccount) {
      alert('Debe seleccionar una cuenta bancaria para pagos por transferencia');
      setIsProcessingPayment(false);
      return;
    }
    
    // Validate cheque has account selected
    if (unifiedPayments.cheque > 0 && !chequeDetails.cuenta_receptora_id) {
      alert('Debe seleccionar la cuenta receptora para el cheque');
      setIsProcessingPayment(false);
      return;
    }

    // Validate stock before processing payment
    validateStockBeforePayment();
  };

  /** Existencia real en la base, justo al cobrar, solo de los productos del
   *  pedido. null si no hay internet o tarda: entonces se usa la de la caja. */
  const fetchCurrentStock = async (productIds: string[]): Promise<Map<string, number> | null> => {
    if (productIds.length === 0 || !navigator.onLine) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, stock')
        .in('id', productIds)
        .abortSignal(controller.signal);
      if (error) throw error;
      return new Map((data || []).map((row: { id: string; stock: number | string }) => [row.id, Number(row.stock) || 0]));
    } catch (err) {
      console.warn('No se pudo leer la existencia actual; se usa la de la caja:', err);
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const validateStockBeforePayment = async () => {
    try {
      // Check stock for each product in the order (sumando sus renglones)
      const items = mergeByProduct(order.items);
      const ids = Array.from(new Set(items.map(item => item.product_id).filter((id): id is string => !!id)));
      const current = await fetchCurrentStock(ids);
      // Al editar una venta, lo de la venta original regresa al inventario al cobrar.
      const issues = findStockIssues(items, stockLookup(current, products), order.edit_of?.returns || {});
      
      if (issues.length > 0) {
        setStockIssues(issues);
        setPendingPaymentData({
          method: paymentMethod,
          breakdown: paymentMethod === 'mixed' ? paymentBreakdown : undefined,
          cashReceived: paymentMethod === 'cash' ? cashReceived : undefined,
          change: paymentMethod === 'cash' ? change : 0,
          selectedVale: paymentMethod === 'vales' ? selectedVale : undefined,
          printTicket,
          printA4
        });
        setShowStockValidation(true);
        setIsProcessingPayment(false);
        return;
      }
      
      // If no stock issues, proceed with payment
      proceedWithPayment();
    } catch (err) {
      console.error('Error validating stock:', err);
      setIsProcessingPayment(false);
      // If validation fails, proceed anyway
      proceedWithPayment();
    }
  };

  const proceedWithPayment = () => {

    // Use unified payments credit amount as source of truth (same as handlePayment)
    const creditAmount = unifiedPayments.credito > 0
      ? unifiedPayments.credito
      : (paymentMethod === 'credit' ? order.total : paymentMethod === 'mixed' ? paymentBreakdown.credit : 0);

    const creditExceededCondition = client && creditAmount > 0 && (client.balance + creditAmount) > client.credit_limit;

    if (creditExceededCondition) {
      setCreditAuthReason('exceeded');
      setShowCreditAuthModal(true);
      setIsProcessingPayment(false);
      return;
    }

    

    // Si no requiere autorización, procesa el pago directamente

    processPayment();

  };



  const handleStockValidationConfirm = (proceed: boolean) => {
    setShowStockValidation(false);
    if (proceed) {
      // Check stock override permission
      if (!hasPermission('permiso_venta_sin_existencia')) {
        setPermissionMessage('No tienes el permiso para realizar ventas sin existencia. El administrador debe asignártelo desde el ERS.');
        setShowPermissionModal(true);
        setPendingPaymentData(null);
        setIsProcessingPayment(false);
        return;
      }
      
      setStockOverride(true);
      // If user confirms to proceed despite stock issues, process the payment
      if (pendingPaymentData) {
        processPayment(true);
      }
    } else {
      setPendingPaymentData(null);
      setIsProcessingPayment(false);
    }
  };

  const processPayment = async (overrideStock = false) => {
    try {
      // Un cobro con vale y anticipo a la vez no se registra bien: se usa solo uno.
      if (selectedVales.length > 0 && selectedAnticipos.length > 0) {
        alert('No se puede usar un vale y un anticipo en el mismo cobro. Use solo uno y complete con otra forma de pago.');
        setIsProcessingPayment(false);
        return;
      }
      if (beforeProcessPayment && !(await beforeProcessPayment())) {
        setIsProcessingPayment(false);
        return;
      }
      // Se arman los tickets, pero se imprimen hasta que la venta quede guardada
      // (después de onConfirm). Así un cobro que no se registra no deja tickets.
      let ticketContent = '';
      let creditTickets: { clientTicket: string; cajaTicket: string } = { clientTicket: '', cajaTicket: '' };
      const ticketDownloads: TicketDownload[] = [];

      if (paymentMethod === 'credit' || unifiedPayments.credito > 0) {
        // Con saldo a crédito: copia para el cliente y copia para caja con el pagaré.
        creditTickets = generateCreditTickets(ticketDownloads);
        // La copia del cliente también se guarda como ticket normal para reimprimir.
        ticketContent = creditTickets.clientTicket;
      } else {
        // For other payment methods, generate single ticket
        ticketContent = generateAndDownloadTicket(ticketDownloads);
      }
      
      // Los saldos de vales y anticipos se descuentan solo cuando la venta ya quedó
      // cobrada (después de onConfirm). Si el cobro falla, no se tocan.
      const consumeValesAndAnticipos = async () => {
        // Handle vale payment - update ALL selected vales balances (regardless of payment method)
        if (selectedVales.length > 0) {
          // Only deduct what was actually used from the vale (the vale's available balance, capped by amount to pay)
          let remainingToDeduct = Math.min(totalValesAmount, amountToPay);
        
          for (const vale of selectedVales) {
            if (remainingToDeduct <= 0) break;
          
            const valeAmountToDeduct = Math.min(vale.disponible, remainingToDeduct);
            // Se lee el saldo actual: pudo cambiar mientras la ventana estaba abierta
            // (por ejemplo, al cancelar la venta original de una edición que usó este vale).
            const { data: freshVale, error: freshError } = await supabase
              .from('vales_devolucion').select('disponible').eq('id', vale.id).single();
            if (freshError) throw new Error(`No se pudo leer el vale ${vale.folio_vale}`);
            const newValeBalance = parseFloat((Number(freshVale.disponible || 0) - valeAmountToDeduct).toFixed(2));
            const newValeStatus = newValeBalance <= 0 ? 'USADO' : 'HABILITADO';
          
            console.log('🎫 Updating vale balance:', {
              valeId: vale.id,
              folio: vale.folio_vale,
              originalBalance: vale.disponible,
              amountToDeduct: valeAmountToDeduct,
              newBalance: newValeBalance,
              newStatus: newValeStatus
            });
          
            const { error: valeError } = await supabase
              .from('vales_devolucion')
              .update({
                disponible: Math.max(0, newValeBalance),
                estatus: newValeStatus
              })
              .eq('id', vale.id);

            if (valeError) {
              console.error('❌ Error updating vale:', valeError);
              throw new Error('Error al actualizar el vale de devolución');
            }
          
            remainingToDeduct -= valeAmountToDeduct;
          }
        
          console.log('✅ All vales balances updated successfully');
        }
      
        // Handle anticipo payment - update ALL selected anticipos (regardless of payment method)
        if (selectedAnticipos.length > 0) {
          // Only deduct what was actually used from the anticipo
          let remainingToDeduct = Math.min(totalAnticiposAmount, amountToPay);
        
          for (const anticipo of selectedAnticipos) {
            if (remainingToDeduct <= 0) break;
          
            const anticipoAmountToDeduct = Math.min(anticipo.remaining_amount, remainingToDeduct);
            const newAnticipoBalance = anticipo.remaining_amount - anticipoAmountToDeduct;
          
            console.log('💰 Updating anticipo balance:', {
              anticipoId: anticipo.id,
              ticket: anticipo.ticket_number,
              originalBalance: anticipo.remaining_amount,
              amountToDeduct: anticipoAmountToDeduct,
              newBalance: newAnticipoBalance
            });
          
            const { data: currentAnticipo } = await supabase
              .from('cash_movements')
              .select('descripcion, monto')
              .eq('id', anticipo.id)
              .single();
          
            // DO NOT modify the original 'monto' - it must remain for ERP income calculations
            // Only update the description to track usage history
            const usageDate = getMexicoCityDateString();
            const usageInfo = `|USO:${(order.sale_id || order.id).slice(-6)}:${usageDate}:${anticipoAmountToDeduct.toFixed(2)}`;
            const newDescription = (currentAnticipo?.descripcion || '') + usageInfo;
          
            const { error: anticipoError } = await supabase
              .from('cash_movements')
              .update({
                // monto stays unchanged - anticipo income is counted when created
                // Usage is tracked in descripcion, available balance is calculated from usages
                descripcion: newDescription
              })
              .eq('id', anticipo.id);

            if (anticipoError) {
              console.error('❌ Error updating anticipo:', anticipoError);
              throw new Error('Error al actualizar el anticipo');
            }
          
            remainingToDeduct -= anticipoAmountToDeduct;
          }
        
          console.log('✅ All anticipos balances updated successfully');
        }
      };
      
      // Calculate vale/anticipo complement amounts based on selected method
      const valeRemainder = paymentMethod === 'vales' && selectedVale && selectedVale.disponible < amountToPay 
        ? amountToPay - selectedVale.disponible 
        : 0;
      const anticipoRemainder = paymentMethod === 'anticipo' && selectedAnticipo && selectedAnticipo.remaining_amount < amountToPay 
        ? amountToPay - selectedAnticipo.remaining_amount 
        : 0;
      
      // Determine cash and transfer amounts for vales based on complement method
      // NOTE: With the unified design, we use unifiedPayments values directly instead of the legacy complement method
      let valeCashAmountLegacy = 0;
      let valeTransferAmountFinal = 0;
      
      // Only use legacy complement method if using the old vale-only payment method (not unified design)
      const isUsingUnifiedDesignForVales = selectedVales.length > 0 && 
        (unifiedPayments.efectivo > 0 || unifiedPayments.tarjeta > 0 || unifiedPayments.transferencia > 0 || unifiedPayments.cheque > 0);
      
      if (paymentMethod === 'vales' && valeRemainder > 0 && !isUsingUnifiedDesignForVales) {
        if (valeComplementMethod === 'cash') {
          valeCashAmountLegacy = valeRemainder;
          valeTransferAmountFinal = 0;
        } else if (valeComplementMethod === 'transfer') {
          valeCashAmountLegacy = 0;
          valeTransferAmountFinal = valeRemainder;
        } else if (valeComplementMethod === 'mixed') {
          valeCashAmountLegacy = Math.min(valeCashReceived, valeRemainder);
          valeTransferAmountFinal = Math.min(valeTransferAmount, valeRemainder - valeCashAmountLegacy);
        }
      }
      
      // Determine cash and transfer amounts for anticipos based on complement method
      // NOTE: With the unified design, we use unifiedPayments values directly instead of the legacy complement method
      let anticipoCashAmountLegacy = 0;
      let anticipoTransferAmountFinal = 0;
      
      // Only use legacy complement method if using the old anticipo-only payment method (not unified design)
      // IMPORTANT: Include credito in the check - credit payments should use unified design, not legacy
      const isUsingUnifiedDesign = selectedAnticipos.length > 0 && 
        (unifiedPayments.efectivo > 0 || unifiedPayments.tarjeta > 0 || unifiedPayments.transferencia > 0 || unifiedPayments.cheque > 0 || unifiedPayments.credito > 0);
      
      if (paymentMethod === 'anticipo' && anticipoRemainder > 0 && !isUsingUnifiedDesign) {
        if (anticipoComplementMethod === 'cash') {
          anticipoCashAmountLegacy = anticipoRemainder;
          anticipoTransferAmountFinal = 0;
        } else if (anticipoComplementMethod === 'transfer') {
          anticipoCashAmountLegacy = 0;
          anticipoTransferAmountFinal = anticipoRemainder;
        } else if (anticipoComplementMethod === 'mixed') {
          anticipoCashAmountLegacy = Math.min(anticipoCashReceived, anticipoRemainder);
          anticipoTransferAmountFinal = Math.min(anticipoTransferAmount, anticipoRemainder - anticipoCashAmountLegacy);
        }
      }
      
      // Build ticket payment text for storage - now uses unified payments
      const buildTicketPaymentText = () => {
        let text = '';
        
        // For vales and anticipo, use the original logic
        if (paymentMethod === 'anticipo' && selectedAnticipo) {
          const anticipoUsed = Math.min(selectedAnticipo.remaining_amount, amountToPay);
          const remainder = Math.max(0, amountToPay - selectedAnticipo.remaining_amount);
          text = `METODO DE PAGO: ANTICIPO (VALE)\nANTICIPO (VALE): ${selectedAnticipo.ticket_number}\nMONTO ANTICIPO: ${money(selectedAnticipo.remaining_amount)}\nAPLICADO: ${money(anticipoUsed)}\n`;
          if (remainder > 0) {
            text += `--------------------------\nDIFERENCIA A PAGAR: ${money(remainder)}\n`;
            if (anticipoComplementMethod === 'cash') {
              text += `METODO COMPLEMENTO: EFECTIVO\nEFECTIVO RECIBIDO: ${money(anticipoCashReceived)}\n`;
              const anticipoChange = anticipoCashReceived - remainder;
              if (anticipoChange > 0) text += `CAMBIO: ${money(anticipoChange)}\n`;
            } else if (anticipoComplementMethod === 'transfer') {
              text += `METODO COMPLEMENTO: TRANSFERENCIA\nTRANSFERENCIA: ${money(remainder)}\n`;
              if (bancoEmisor) text += `BANCO EMISOR: ${bancoEmisor}\n`;
            } else if (anticipoComplementMethod === 'mixed') {
              text += `METODO COMPLEMENTO: MIXTO\n`;
              if (anticipoCashReceived > 0) text += `EFECTIVO: ${money(anticipoCashReceived)}\n`;
              if (anticipoTransferAmount > 0) {
                text += `TRANSFERENCIA: ${money(anticipoTransferAmount)}\n`;
                if (bancoEmisor) text += `BANCO EMISOR: ${bancoEmisor}\n`;
              }
            }
          }
          text += `\n*** PAGO CON ANTICIPO (VALE) ***\nFOLIO ANTICIPO: ${selectedAnticipo.ticket_number}\nSALDO ANTES: ${money(selectedAnticipo.remaining_amount)}\nAPLICADO: ${money(anticipoUsed)}\nSALDO DESPUES: ${money(Math.max(0, selectedAnticipo.remaining_amount - amountToPay))}\n*** ANTICIPO YA REGISTRADO COMO INGRESO ***\n`;
        } else if (paymentMethod === 'vales' && selectedVale) {
          const valeRemainder = Math.max(0, amountToPay - selectedVale.disponible);
          text = `METODO DE PAGO: VALES\nVALE: ${selectedVale.folio_vale}\nIMPORTE VALE: ${money(selectedVale.disponible)}\nVALE USADO: ${money(Math.min(selectedVale.disponible, amountToPay))}\n`;
          if (valeRemainder > 0) {
            text += `--------------------------\nDIFERENCIA A PAGAR: ${money(valeRemainder)}\n`;
            if (valeComplementMethod === 'cash') {
              text += `METODO COMPLEMENTO: EFECTIVO\nEFECTIVO RECIBIDO: ${money(valeCashReceived)}\n`;
              const valeChange = valeCashReceived - valeRemainder;
              if (valeChange > 0) text += `CAMBIO: ${money(valeChange)}\n`;
            } else if (valeComplementMethod === 'transfer') {
              text += `METODO COMPLEMENTO: TRANSFERENCIA\nTRANSFERENCIA: ${money(valeRemainder)}\n`;
              if (bancoEmisor) text += `BANCO EMISOR: ${bancoEmisor}\n`;
            } else if (valeComplementMethod === 'mixed') {
              text += `METODO COMPLEMENTO: MIXTO\n`;
              if (valeCashReceived > 0) text += `EFECTIVO: ${money(valeCashReceived)}\n`;
              if (valeTransferAmount > 0) {
                text += `TRANSFERENCIA: ${money(valeTransferAmount)}\n`;
                if (bancoEmisor) text += `BANCO EMISOR: ${bancoEmisor}\n`;
              }
            }
          }
          text += `\n*** PAGO CON VALE DE DEVOLUCION ***\nVALE: ${selectedVale.folio_vale}\nVALE ANTES: ${money(selectedVale.disponible)}\nVALE DESPUES: ${money(Math.max(0, selectedVale.disponible - Math.min(selectedVale.disponible, amountToPay)))}\n*** NO SUMA A VENTAS TOTALES ***\n`;
        } else {
          // Use unified payments for all other methods - builds complete breakdown
          // Include vales and anticipos in the total calculation
          const valesUsed = selectedVales.length > 0 ? Math.min(totalValesAmount, amountToPay) : 0;
          const anticiposUsed = selectedAnticipos.length > 0 ? Math.min(totalAnticiposAmount, amountToPay - valesUsed) : 0;
          const totalUnified = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + valesUsed + anticiposUsed;
          const calculatedChange = Math.max(0, totalUnified - amountToPay);
          
          // Count active payment methods including vales/anticipos
          const activeMethodsCount = [
            unifiedPayments.efectivo, 
            unifiedPayments.tarjeta, 
            unifiedPayments.transferencia, 
            unifiedPayments.credito, 
            unifiedPayments.cheque,
            valesUsed,
            anticiposUsed
          ].filter(v => v > 0).length;
          const hasMultipleMethods = activeMethodsCount > 1;
          
          // Determine payment method label
          if (hasMultipleMethods) {
            text = 'METODO DE PAGO: MIXTO\n';
          } else if (valesUsed > 0) {
            text = 'METODO DE PAGO: VALES\n';
          } else if (anticiposUsed > 0) {
            text = 'METODO DE PAGO: ANTICIPO\n';
          } else if (unifiedPayments.cheque > 0) {
            text = 'METODO DE PAGO: CHEQUE\n';
          } else if (unifiedPayments.credito > 0) {
            text = 'METODO DE PAGO: CREDITO\n';
          } else if (unifiedPayments.transferencia > 0) {
            text = 'METODO DE PAGO: TRANSFERENCIA\n';
          } else if (unifiedPayments.tarjeta > 0) {
            text = 'METODO DE PAGO: TARJETA\n';
          } else {
            text = 'METODO DE PAGO: EFECTIVO\n';
          }
          
          text += '--------------------------\n';
          text += 'DESGLOSE DE PAGO:\n';
          
          // VALES section - show all selected vales
          if (selectedVales.length > 0 && valesUsed > 0) {
            text += `\nVALES APLICADOS:\n`;
            let remainingValeAmount = amountToPay;
            for (const vale of selectedVales) {
              const valeApplied = Math.min(vale.disponible, remainingValeAmount);
              if (valeApplied > 0) {
                text += `  ${vale.folio_vale}: ${money(valeApplied)}\n`;
                remainingValeAmount -= valeApplied;
              }
            }
            text += `TOTAL VALES: ${money(valesUsed)} (no afecta caja)\n`;
          }
          
          // ANTICIPOS section - show all selected anticipos
          if (selectedAnticipos.length > 0 && anticiposUsed > 0) {
            text += `\nANTICIPOS APLICADOS:\n`;
            let remainingAnticipoAmount = amountToPay - valesUsed;
            for (const anticipo of selectedAnticipos) {
              const anticipoApplied = Math.min(anticipo.remaining_amount, remainingAnticipoAmount);
              if (anticipoApplied > 0) {
                text += `  ${anticipo.ticket_number}: ${money(anticipoApplied)}\n`;
                remainingAnticipoAmount -= anticipoApplied;
              }
            }
            text += `TOTAL ANTICIPOS: ${money(anticiposUsed)} (ya ingresado)\n`;
          }
          
          if (unifiedPayments.efectivo > 0) {
            text += `EFECTIVO RECIBIDO: ${money(unifiedPayments.efectivo)}\n`;
          }
          if (unifiedPayments.tarjeta > 0) {
            text += `TARJETA: ${money(unifiedPayments.tarjeta)}\n`;
          }
          if (unifiedPayments.transferencia > 0) {
            text += `TRANSFERENCIA: ${money(unifiedPayments.transferencia)}\n`;
            if (selectedBankAccount) {
              const last4 = selectedBankAccount.numero_cuenta.slice(-4);
              text += `  CUENTA: ${selectedBankAccount.banco} ****${last4}\n`;
            }
            if (bancoEmisor) text += `  BANCO EMISOR: ${bancoEmisor}\n`;
          }
          if (unifiedPayments.credito > 0) {
            text += `CREDITO: ${money(unifiedPayments.credito)} (deuda cliente)\n`;
          }
          if (unifiedPayments.cheque > 0) {
            text += `CHEQUE: ${money(unifiedPayments.cheque)}\n`;
            if (chequeDetails.banco_emisor) text += `  BANCO EMISOR: ${chequeDetails.banco_emisor}\n`;
            if (chequeDetails.numero_cheque) text += `  NO. CHEQUE: ${chequeDetails.numero_cheque}\n`;
          }
          
          text += '--------------------------\n';
          text += `TOTAL PAGADO: ${money(totalUnified)}\n`;
          if (calculatedChange > 0) {
            text += `CAMBIO: ${money(calculatedChange)}\n`;
          }
          
          // Add summary
          text += '\n*** RESUMEN ***\n';
          // Show net cash (received minus change) — this is what actually enters the register
          text += `EFECTIVO EN CAJA: ${money(netCashAmount)}\n`;
          text += `OTROS METODOS: ${money(unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.cheque)}\n`;
          if (valesUsed > 0) {
            text += `VALES: ${money(valesUsed)} (no suma a ventas)\n`;
          }
          if (anticiposUsed > 0) {
            text += `ANTICIPOS: ${money(anticiposUsed)} (ya ingresado)\n`;
          }
          if (unifiedPayments.credito > 0) {
            text += `A CREDITO: ${money(unifiedPayments.credito)}\n`;
          }
        }
        return text;
      };

      console.log('🔍 DEBUG anticipo values before sending:', {
        anticipoComplementMethod,
        anticipoCashReceived,
        anticipoTransferAmount,
        anticipoCashAmountLegacy,
        anticipoTransferAmountFinal,
        anticipoRemainder
      });
      
      // Determine actual payment method based on unified amounts
      // IMPORTANT: If there are selected anticipos, force method to 'anticipo' regardless of other payments
      const hasAnticiposSelected = selectedAnticipos.length > 0 && totalAnticiposAmount > 0;
      const hasValesSelected = selectedVales.length > 0 && totalValesAmount > 0;
      const hasMultipleMethods = [unifiedPayments.efectivo, unifiedPayments.tarjeta, unifiedPayments.transferencia, unifiedPayments.credito, unifiedPayments.cheque].filter(v => v > 0).length > 1;
      
      const actualMethod = hasAnticiposSelected
        ? 'anticipo'  // Force anticipo if anticipos are selected
        : hasValesSelected
          ? 'vales'   // Force vales if vales are selected
          : paymentMethod === 'vales' || paymentMethod === 'anticipo' 
            ? paymentMethod 
            : hasMultipleMethods 
              ? 'mixed' 
              : unifiedPayments.cheque > 0
                ? 'cheque'
                : unifiedPayments.credito > 0 
                  ? 'credit' 
                  : unifiedPayments.transferencia > 0 
                    ? 'transfer' 
                    : unifiedPayments.tarjeta > 0 
                      ? 'card' 
                      : 'cash';
      
      // Calculate change based on unified payments INCLUDING vales and anticipos
      // When using vales/anticipos, the total payment is: cash + card + transfer + cheque + credit + vales + anticipos
      const valesApplied = selectedVales.length > 0 ? Math.min(totalValesAmount, amountToPay) : 0;
      const anticiposApplied = selectedAnticipos.length > 0 ? Math.min(totalAnticiposAmount, Math.max(0, amountToPay - valesApplied)) : 0;
      const totalUnifiedPayment = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + valesApplied + anticiposApplied;
      const unifiedChange = Math.max(0, totalUnifiedPayment - amountToPay);
      
      // Calculate NET cash (cash received minus change) - this is what actually stays in the register
      // Change only comes from cash, so subtract it from cash amount
      const netCashAmount = Math.max(0, unifiedPayments.efectivo - unifiedChange);
      
      console.log('🔍 DEBUG Cash calculation:', {
        cashReceived: unifiedPayments.efectivo,
        valesApplied,
        anticiposApplied,
        totalPayment: totalUnifiedPayment,
        amountToPay,
        change: unifiedChange,
        netCash: netCashAmount
      });
      
      // Build unified breakdown with NET cash amount (not received amount)
      const unifiedBreakdown = {
        cash: netCashAmount,  // Use NET cash, not received amount
        card: unifiedPayments.tarjeta,
        transfer: unifiedPayments.transferencia,
        credit: unifiedPayments.credito,
        cheque: unifiedPayments.cheque
      };
      
      console.log('🔍 DEBUG POSPaymentModal - Building paymentData:', {
        actualMethod,
        unifiedBreakdown,
        unifiedPayments,
        hasMultipleMethods,
        anticipoCreditAmount: selectedAnticipo && unifiedPayments.credito > 0 ? unifiedPayments.credito : 'NOT SET',
        selectedAnticipo: selectedAnticipo ? 'EXISTS' : 'NULL',
        totalAnticiposAmount,
        amountToPay,
        remainder: amountToPay - totalAnticiposAmount
      });
      
      let paymentData = {
        method: actualMethod,
        breakdown: unifiedBreakdown,
        cashReceived: paymentMethod === 'vales' ? valeCashReceived : (paymentMethod === 'anticipo' ? anticipoCashReceived : unifiedPayments.efectivo),
        change: paymentMethod === 'vales' ? Math.max(0, valeCashReceived - Math.max(0, amountToPay - (selectedVale?.disponible || 0))) : (paymentMethod === 'anticipo' ? Math.max(0, anticipoCashReceived - Math.max(0, amountToPay - (selectedAnticipo?.remaining_amount || 0))) : unifiedChange),
        selectedVale: selectedVales.length > 0 ? selectedVale : undefined,
        valeAmount: selectedVales.length > 0 && selectedVale ? Math.min(totalValesAmount, amountToPay) : undefined,
        totalValesAmount: totalValesAmount > 0 ? totalValesAmount : undefined,
        selectedVales: selectedVales.length > 0 ? selectedVales : undefined,
        cashAmount: netCashAmount,  // Use NET cash (received - change)
        transferAmount: unifiedPayments.transferencia,
        cardAmount: unifiedPayments.tarjeta,
        creditAmount: unifiedPayments.credito,
        chequeAmount: unifiedPayments.cheque,
        valeComplementMethod: selectedVales.length > 0 && totalValesAmount < amountToPay ? 'mixed' : undefined,
        selectedAnticipo: selectedAnticipo ? selectedAnticipo : undefined,
        anticipoAmount: selectedAnticipo ? Math.min(selectedAnticipo.remaining_amount, amountToPay) : undefined,
        anticipoCashAmount: selectedAnticipo && netCashAmount > 0 ? netCashAmount : (anticipoCashAmountLegacy > 0 ? anticipoCashAmountLegacy : undefined),
        anticipoCardAmount: selectedAnticipo && unifiedPayments.tarjeta > 0 ? unifiedPayments.tarjeta : undefined,
        anticipoTransferAmount: selectedAnticipo && unifiedPayments.transferencia > 0 ? unifiedPayments.transferencia : (anticipoTransferAmountFinal > 0 ? anticipoTransferAmountFinal : undefined),
        anticipoChequeAmount: selectedAnticipo && unifiedPayments.cheque > 0 ? unifiedPayments.cheque : undefined,
        anticipoCreditAmount: selectedAnticipo && unifiedPayments.credito > 0 ? unifiedPayments.credito : undefined,
        anticipoComplementMethod: selectedAnticipo && totalAnticiposAmount < amountToPay ? 'mixed' : undefined,
        totalAnticiposAmount: totalAnticiposAmount > 0 ? totalAnticiposAmount : undefined,
        stockOverride: overrideStock || stockOverride,
        printTicket,
        printA4,
        bankAccount: selectedBankAccount ? {
          id: selectedBankAccount.id,
          banco: selectedBankAccount.banco,
          last4: selectedBankAccount.numero_cuenta.slice(-4),
          tipo: selectedBankAccount.tipo,
          bancoEmisor: bancoEmisor || undefined
        } : (unifiedPayments.transferencia > 0 || valeTransferAmountFinal > 0 || anticipoTransferAmountFinal > 0) && bancoEmisor ? {
          id: '',
          banco: bancoEmisor,
          last4: '',
          bancoEmisor: bancoEmisor
        } : undefined,
        warehouseDistribution: autoDistributeComplete ? autoDistribution : undefined,
        ticketPaymentText: buildTicketPaymentText(),
        ticketContent: ticketContent || undefined,
        creditTickets: creditTickets.clientTicket ? creditTickets : undefined
      };

      // Se espera a que la venta quede registrada; la ventana sigue en "Procesando"
      // mientras tanto y no se puede confirmar otra vez.
      const charged = await onConfirm(paymentData);
      if (charged === true) {
        printTicketDownloads(ticketDownloads);
        try {
          await consumeValesAndAnticipos();
        } catch (consumeError) {
          alert('La venta quedó cobrada, pero no se pudo descontar el saldo del vale o anticipo: '
            + (consumeError instanceof Error ? consumeError.message : 'error desconocido')
            + '. Avise al administrador para ajustarlo.');
        }
      }
      onClose();
      setIsProcessingPayment(false);
    } catch (err) {
      console.error('Error processing payment:', err);
      setIsProcessingPayment(false);
      alert('Error al procesar el pago: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    }
  };

  const generateAndDownloadTicket = (downloads: TicketDownload[]): string => {
    if (!order) return '';

    // Get order details with proper validation
    const observations = order.observations && order.observations.trim() ? order.observations : 'ninguna';
    const driver = order.driver && order.driver.trim() ? order.driver : 'Sin chofer';
    const seller = order.seller && order.seller.trim() ? order.seller : 'Sin vendedor';
    const route = order.route && order.route.trim() ? order.route : 'Sin ruta';

    const getPaymentMethodText = () => {
      // Check if we have vales/anticipos combined with other payments
      const valesUsedAmount = selectedVales.length > 0 ? Math.min(totalValesAmount, amountToPay) : 0;
      const anticiposUsedAmount = selectedAnticipos.length > 0 ? Math.min(totalAnticiposAmount, amountToPay - valesUsedAmount) : 0;
      const hasValesOrAnticipos = valesUsedAmount > 0 || anticiposUsedAmount > 0;
      const hasOtherPayments = unifiedPayments.efectivo > 0 || unifiedPayments.tarjeta > 0 || unifiedPayments.transferencia > 0 || unifiedPayments.cheque > 0;
      
      if (hasValesOrAnticipos && hasOtherPayments) {
        return 'MIXTO';
      }

      // Detect effective method from unified payments (paymentMethod state doesn't track 'cheque')
      const activeMethods = [
        unifiedPayments.efectivo > 0,
        unifiedPayments.tarjeta > 0,
        unifiedPayments.transferencia > 0,
        unifiedPayments.credito > 0,
        unifiedPayments.cheque > 0
      ].filter(Boolean).length;
      if (unifiedPayments.cheque > 0 && activeMethods === 1) return 'CHEQUE';
      if (activeMethods > 1) return 'MIXTO';
      
      switch (paymentMethod) {
        case 'cash': return 'EFECTIVO';
        case 'card': return 'TARJETA';
        case 'transfer': return 'TRANSFERENCIA';
        case 'credit': return 'CREDITO';
        case 'mixed': return 'MIXTO';
        case 'vales': return 'VALES';
        case 'anticipo': return 'ANTICIPO (VALE)';
        default: return 'EFECTIVO';
      }
    };

    const getPaymentDetails = () => {
      // Build complete payment breakdown including vales and anticipos
      const valesUsedAmount = selectedVales.length > 0 ? Math.min(totalValesAmount, amountToPay) : 0;
      const anticiposUsedAmount = selectedAnticipos.length > 0 ? Math.min(totalAnticiposAmount, amountToPay - valesUsedAmount) : 0;
      const hasValesOrAnticipos = valesUsedAmount > 0 || anticiposUsedAmount > 0;
      const hasOtherPayments = unifiedPayments.efectivo > 0 || unifiedPayments.tarjeta > 0 || unifiedPayments.transferencia > 0 || unifiedPayments.cheque > 0;
      
      // If we have vales/anticipos combined with other payments, build complete breakdown
      if (hasValesOrAnticipos && hasOtherPayments) {
        let details = '--------------------------\nDESGLOSE DE PAGO:\n';
        
        // Show selected vales
        if (selectedVales.length > 0 && valesUsedAmount > 0) {
          details += '\nVALES APLICADOS:\n';
          let remaining = amountToPay;
          for (const vale of selectedVales) {
            const applied = Math.min(vale.disponible, remaining);
            if (applied > 0) {
              details += `  ${vale.folio_vale}: ${money(applied)}\n`;
              remaining -= applied;
            }
          }
          details += `TOTAL VALES: ${money(valesUsedAmount)}\n`;
        }
        
        // Show selected anticipos
        if (selectedAnticipos.length > 0 && anticiposUsedAmount > 0) {
          details += '\nANTICIPOS APLICADOS:\n';
          let remaining = amountToPay - valesUsedAmount;
          for (const anticipo of selectedAnticipos) {
            const applied = Math.min(anticipo.remaining_amount, remaining);
            if (applied > 0) {
              details += `  ${anticipo.ticket_number}: ${money(applied)}\n`;
              remaining -= applied;
            }
          }
          details += `TOTAL ANTICIPOS: ${money(anticiposUsedAmount)}\n`;
        }
        
        // Show other payment methods
        if (unifiedPayments.efectivo > 0) details += `EFECTIVO: ${money(unifiedPayments.efectivo)}\n`;
        if (unifiedPayments.tarjeta > 0) details += `TARJETA: ${money(unifiedPayments.tarjeta)}\n`;
        if (unifiedPayments.transferencia > 0) {
          details += `TRANSFERENCIA: ${money(unifiedPayments.transferencia)}\n`;
          if (selectedBankAccount) {
            const last4 = selectedBankAccount.numero_cuenta.slice(-4);
            details += `  CUENTA: ${selectedBankAccount.banco} ****${last4}\n`;
          }
          if (bancoEmisor) details += `  BANCO EMISOR: ${bancoEmisor}\n`;
        }
        if (unifiedPayments.cheque > 0) {
          details += `CHEQUE: ${money(unifiedPayments.cheque)}\n`;
          if (chequeDetails.banco_emisor) details += `  BANCO: ${chequeDetails.banco_emisor}\n`;
          if (chequeDetails.numero_cheque) details += `  NO. CHEQUE: ${chequeDetails.numero_cheque}\n`;
        }
        
        const totalPaid = valesUsedAmount + anticiposUsedAmount + unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.cheque;
        details += `--------------------------\nTOTAL PAGADO: ${money(totalPaid)}\n`;
        
        return details;
      }
      
      if (paymentMethod === 'mixed') {
        const valesAmt2 = selectedVales.length > 0 ? Math.min(totalValesAmount, amountToPay) : 0;
        const anticiposAmt2 = selectedAnticipos.length > 0 ? Math.min(totalAnticiposAmount, amountToPay - valesAmt2) : 0;
        const totalUnified2 = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + valesAmt2 + anticiposAmt2;
        const change2 = Math.max(0, totalUnified2 - amountToPay);
        const netCash2 = Math.max(0, unifiedPayments.efectivo - change2);
        let details = '';
        if (unifiedPayments.efectivo > 0) {
          details += `EFECTIVO RECIBIDO: ${money(unifiedPayments.efectivo)}\n`;
          if (change2 > 0) details += `CAMBIO: ${money(change2)}\n`;
          details += `EFECTIVO EN CAJA: ${money(netCash2)}\n`;
        }
        if (unifiedPayments.tarjeta > 0) details += `TARJETA: ${money(unifiedPayments.tarjeta)}\n`;
        if (unifiedPayments.transferencia > 0) {
          details += `TRANSFERENCIA: ${money(unifiedPayments.transferencia)}\n`;
          if (selectedBankAccount) {
            const last4 = selectedBankAccount.numero_cuenta.slice(-4);
            details += `CUENTA: ${selectedBankAccount.banco} ****${last4}\n`;
          }
          if (bancoEmisor) {
            details += `BANCO EMISOR: ${bancoEmisor}\n`;
          }
        }
        if (unifiedPayments.credito > 0) details += `CREDITO: ${money(unifiedPayments.credito)}\n`;
        if (unifiedPayments.cheque > 0) details += `CHEQUE: ${money(unifiedPayments.cheque)}\n`;
        return details;
      } else if (paymentMethod === 'cash') {
        return `EFECTIVO RECIBIDO: ${money(cashReceived)}\nCAMBIO: ${money(change)}\n`;
      } else if (paymentMethod === 'transfer' && selectedBankAccount) {
        const last4 = selectedBankAccount.numero_cuenta.slice(-4);
        let transferDetails = `DEPOSITAR A:\nBANCO: ${selectedBankAccount.banco}\nCUENTA: ****${last4}\nTIPO: ${selectedBankAccount.tipo}\n`;
        if (bancoEmisor) {
          transferDetails += `BANCO EMISOR: ${bancoEmisor}\n`;
        }
        return transferDetails;
      } else if (paymentMethod === 'vales' && selectedVale) {
        const valeRemainder = Math.max(0, amountToPay - selectedVale.disponible);
        let details = `VALE: ${selectedVale.folio_vale}\nIMPORTE VALE: ${money(selectedVale.disponible)}\n`;
        details += `VALE USADO: ${money(Math.min(selectedVale.disponible, amountToPay))}\n`;
        
        if (valeRemainder > 0) {
          details += `--------------------------\n`;
          details += `DIFERENCIA A PAGAR: ${money(valeRemainder)}\n`;
          if (valeComplementMethod === 'cash') {
            details += `METODO COMPLEMENTO: EFECTIVO\n`;
            details += `EFECTIVO RECIBIDO: ${money(valeCashReceived)}\n`;
            const valeChange = valeCashReceived - valeRemainder;
            if (valeChange > 0) {
              details += `CAMBIO: ${money(valeChange)}\n`;
            }
          } else if (valeComplementMethod === 'transfer') {
            details += `METODO COMPLEMENTO: TRANSFERENCIA\n`;
            details += `TRANSFERENCIA: ${money(valeRemainder)}\n`;
            if (bancoEmisor) {
              details += `BANCO EMISOR: ${bancoEmisor}\n`;
            }
          } else if (valeComplementMethod === 'mixed') {
            details += `METODO COMPLEMENTO: MIXTO\n`;
            if (valeCashReceived > 0) {
              details += `EFECTIVO: ${money(valeCashReceived)}\n`;
            }
            if (valeTransferAmount > 0) {
              details += `TRANSFERENCIA: ${money(valeTransferAmount)}\n`;
              if (bancoEmisor) {
                details += `BANCO EMISOR: ${bancoEmisor}\n`;
              }
            }
            const totalPaid = valeCashReceived + valeTransferAmount;
            const mixedChange = totalPaid - valeRemainder;
            if (mixedChange > 0) {
              details += `CAMBIO: ${money(mixedChange)}\n`;
            }
          }
        }
        return details;
      } else if (paymentMethod === 'anticipo' && selectedAnticipo) {
        const anticipoUsed = Math.min(selectedAnticipo.remaining_amount, amountToPay);
        const anticipoRemainder = Math.max(0, amountToPay - selectedAnticipo.remaining_amount);
        let details = `ANTICIPO (VALE): ${selectedAnticipo.ticket_number}\nMONTO ANTICIPO: ${money(selectedAnticipo.remaining_amount)}\nAPLICADO: ${money(anticipoUsed)}\n`;
        
        if (anticipoRemainder > 0) {
          details += `--------------------------\n`;
          details += `DIFERENCIA A PAGAR: ${money(anticipoRemainder)}\n`;
          if (anticipoComplementMethod === 'cash') {
            details += `METODO COMPLEMENTO: EFECTIVO\n`;
            details += `EFECTIVO RECIBIDO: ${money(anticipoCashReceived)}\n`;
            const anticipoChange = anticipoCashReceived - anticipoRemainder;
            if (anticipoChange > 0) {
              details += `CAMBIO: ${money(anticipoChange)}\n`;
            }
          } else if (anticipoComplementMethod === 'transfer') {
            details += `METODO COMPLEMENTO: TRANSFERENCIA\n`;
            details += `TRANSFERENCIA: ${money(anticipoRemainder)}\n`;
            if (bancoEmisor) {
              details += `BANCO EMISOR: ${bancoEmisor}\n`;
            }
          } else if (anticipoComplementMethod === 'mixed') {
            details += `METODO COMPLEMENTO: MIXTO\n`;
            if (anticipoCashReceived > 0) {
              details += `EFECTIVO: ${money(anticipoCashReceived)}\n`;
            }
            if (anticipoTransferAmount > 0) {
              details += `TRANSFERENCIA: ${money(anticipoTransferAmount)}\n`;
              if (bancoEmisor) {
                details += `BANCO EMISOR: ${bancoEmisor}\n`;
              }
            }
            const totalPaid = anticipoCashReceived + anticipoTransferAmount;
            const mixedChange = totalPaid - anticipoRemainder;
            if (mixedChange > 0) {
              details += `CAMBIO: ${money(mixedChange)}\n`;
            }
          }
        }
        return details;
      }
      return '';
    };

    // Ticket compacto (compactTicket quita renglones vacíos y ajusta las líneas).
    const ticketContent = compactTicket(`
${centerText('DURAN ERP - PUNTO DE VENTA')}
CAJA: ${user?.name || 'POS'}
PEPINO 18-19, CENTRAL DE ABASTOS,
MORELIA, MICHOACAN CP 58118
4433336812 Y 4434270991 WHATS: 4437334131
EMAIL: administracion@duranfrutasfinas.com
------------------------
FOLIO: ${(order.sale_id || order.id).slice(-6).toUpperCase()}
FECHA: ${formatDateMX(new Date())}
HORA: ${new Date().toLocaleTimeString('es-MX')}
CLIENTE: ${order.client_name}
------------------------
${ticketItemsText(order.items)}
------------------------
SUBTOTAL: ${money(order.items.reduce((s, i) => s + i.total, 0))}
${order.discount_total > 0 ? `DESCUENTO: -${money(order.discount_total)}\n` : ''}TOTAL: ${money(amountToPay)}
PAGO: ${getPaymentMethodText()}
${getPaymentDetails()}${isAlreadyPaid ? `SALDO ANT: ${money(amountPaid)}\nPAGO ACT: ${money(amountToPay)}\n` : ''}${paymentMethod === 'vales' && selectedVale ? `VALE: ${selectedVale.folio_vale}\nVALE ANTES: ${money(selectedVale.disponible)}\nVALE DESPUES: ${money(Math.max(0, selectedVale.disponible - Math.min(selectedVale.disponible, amountToPay)))}\n` : ''}${paymentMethod === 'anticipo' && selectedAnticipo ? `ANTICIPO: ${selectedAnticipo.ticket_number}\nSALDO ANT: ${money(selectedAnticipo.remaining_amount)}\nAPLICADO: ${money(Math.min(selectedAnticipo.remaining_amount, amountToPay))}\nSALDO DESP: ${money(Math.max(0, selectedAnticipo.remaining_amount - amountToPay))}\n` : ''}OBS: ${observations || 'ninguna'}
CHOFER: ${driver || '-'}
VENDEDOR: ${seller || '-'}
RUTA: ${route || '-'}
ATIENDE: ${user?.name || 'Usuario'}${user?.avatar ? ` (${user.avatar})` : ''}
------------------------
${centerText('GRACIAS POR SU COMPRA')}
    `);

    // El ticket se imprime (descarga) solo con "Imprimir Ticket" marcado y cuando
    // la venta ya quedó guardada.
    if (printTicket) {
      downloads.push({
        content: ticketContent.trim() + '\n\x0C',
        fileName: `Ticket_${(order.sale_id || order.id).slice(-6).toUpperCase()}_ffd.txt`
      });
    }

    // Return ticket content for upload with real sale ID in POSLayout
    return ticketContent;
  };

  const generateCreditTickets = (downloads: TicketDownload[]): { clientTicket: string; cajaTicket: string } => {
    if (!order) return { clientTicket: '', cajaTicket: '' };

    const observations = order.observations && order.observations.trim() ? order.observations : 'ninguna';
    const driver = order.driver && order.driver.trim() ? order.driver : 'Sin chofer';
    const seller = order.seller && order.seller.trim() ? order.seller : 'Sin vendedor';
    const route = order.route && order.route.trim() ? order.route : 'Sin ruta';

    // Calculate due date (one month from today)
    const dueDate = new Date();
    dueDate.setMonth(dueDate.getMonth() + 1);
    const dueDateStr = dueDate.toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });

    // Parte a crédito: el pagaré es solo por lo que el cliente queda debiendo.
    const creditPortion = unifiedPayments.credito > 0
      ? Math.min(unifiedPayments.credito, actualAmountToPay)
      : actualAmountToPay;
    const initialPayment = Math.max(0, actualAmountToPay - creditPortion);
    const amountInWords = toAmountInWords(creditPortion);

    // Encabezado compacto, sin renglones vacíos. Cada dato va en su propio
    // renglón (CAJA:, FOLIO:, FECHA:, CHOFER:...) porque la reimpresión y la
    // vista de ventas canceladas los leen así.
    const center = (text: string) => text.padStart(Math.floor((TICKET_WIDTH + text.length) / 2));
    const separator = '-'.repeat(TICKET_WIDTH);
    const header = (copyLabel: string) => [
      center('DURAN ERP - PUNTO DE VENTA'),
      `CAJA: ${user?.name || 'POS'}`,
      'PEPINO 18-19, CENTRAL DE ABASTOS,',
      'MORELIA, MICHOACAN CP 58118',
      '4433336812 Y 4434270991 WHATS: 4437334131',
      'EMAIL: administracion@duranfrutasfinas.com',
      '='.repeat(TICKET_WIDTH),
      center('COMPROBANTE DE VENTA A CREDITO'),
      center(`*** ${copyLabel} ***`),
      `ID VENTA: ${order.sale_id || order.id}`,
      `FOLIO: ${(order.sale_id || order.id).slice(-6).toUpperCase()}`,
      `FECHA: ${formatDateMX(new Date())}`,
      `HORA: ${new Date().toLocaleTimeString('es-MX')}`,
      `CLIENTE: ${order.client_name}`,
      separator,
      ticketItemsText(order.items),
      separator,
      `SUBTOTAL: ${money(order.items.reduce((s, i) => s + i.total, 0))}`,
      ...(order.discount_total > 0 ? [`DESCUENTO: -${money(order.discount_total)}`] : []),
      `TOTAL: ${money(actualAmountToPay)}`,
      ...(initialPayment > 0.004
        ? ['METODO DE PAGO: MIXTO CON CREDITO', `PAGO INICIAL: ${money(initialPayment)}`, `SALDO A CREDITO: ${money(creditPortion)}`]
        : ['METODO DE PAGO: CREDITO', `SALDO A CREDITO: ${money(creditPortion)}`]),
      ...(isAlreadyPaid ? [`PAGADO ANTES: ${money(amountPaid)}`] : []),
      separator,
      `OBSERVACIONES: ${observations || 'ninguna'}`,
      `CHOFER: ${driver || 'Sin chofer'}`,
      `VENDEDOR: ${seller || 'Sin vendedor'}`,
      `RUTA: ${route || 'Sin ruta'}`,
      `LE ATENDIO: ${user?.name || 'Usuario'}`,
      ...(user?.avatar ? [`AVATAR: ${user.avatar}`] : [])
    ].join('\n');

    // Copia del cliente: se la lleva el cliente, sin pagaré.
    const clientTicketContent = [
      header('COPIA CLIENTE'),
      '='.repeat(TICKET_WIDTH),
      center('CONSERVE ESTE COMPROBANTE'),
      center('SISTEMA ERP DURAN')
    ].join('\n');

    // Copia de caja: el cliente firma el pagaré y se queda en el negocio.
    // El pagaré va en renglones completos y con poco espacio para que el
    // ticket salga más corto; el texto legal es el mismo.
    const pagareText = wrapText(
      `DEBO Y PAGARE INCONDICIONALMENTE EN EL LUGAR DE EXPEDICION ESTE PAGARE A LA ORDEN DE CESAR DURAN NIETO, ` +
      `LA CANTIDAD DE ${money(creditPortion)} (${amountInWords}). ` +
      `VALOR RECIBIDO A MI ENTERA SATISFACCION. ESTE PAGARE CAUSARA INTERESES A RAZON DEL ____% MENSUAL ` +
      `DESDE LA FECHA DE VENCIMIENTO HASTA SU TOTAL LIQUIDACION, PAGADERO CONJUNTAMENTE CON EL PRINCIPAL.`
    ).join('\n');
    const signer = [order.client_name, client?.address, client?.email]
      .filter(value => value && String(value).trim())
      .join('\n');
    const cajaTicketContent = `${header('COPIA CAJA')}
${'='.repeat(TICKET_WIDTH)}
${center('PAGARE')}
${wrapText('EXPEDIDO EN: PEPINO 18-19, CENTRAL DE ABASTOS, MORELIA, MORELIA, MICHOACAN CP 58118.').join('\n')}
${pagareText}
FECHA DE VENCIMIENTO: ${dueDateStr.toUpperCase()}


________________________________
FIRMA
${signer}
${'='.repeat(TICKET_WIDTH)}
${center('ARCHIVO INTERNO CAJA - CONTROL DE CREDITOS')}
${center('SISTEMA ERP DURAN')}
    `;

    if (printTicket) {
      // Copia del cliente y, 2 segundos después, copia de caja. Se imprimen cuando
      // la venta ya quedó guardada.
      const folio = (order.sale_id || order.id).slice(-6).toUpperCase();
      downloads.push({
        content: clientTicketContent.trim() + '\n\x0C',
        fileName: `Ticket_Credito_Cliente_${folio}_ffd.txt`
      });
      downloads.push({
        content: cajaTicketContent.trim() + '\n\x0C',
        fileName: `Ticket_Credito_Caja_${folio}_ffd.txt`,
        delayMs: 2000
      });
    }

    // Return ticket contents for upload with real sale ID in POSLayout
    return { clientTicket: clientTicketContent, cajaTicket: cajaTicketContent };
  };

  const handleCreditAuth = () => {
    if (validateAdminPassword(adminPassword)) {
      setShowCreditAuthModal(false);
      setAdminPassword('');
      processPayment();
    } else {
      alert('Contraseña incorrecta');
    }
  };



  return (

    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">

      <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl max-w-md sm:max-w-2xl lg:max-w-4xl w-full mx-2 sm:mx-4 max-h-[90vh] overflow-y-auto border border-gray-200">



        {/* Header */}

        <div className="bg-gradient-to-r from-orange-500 to-red-500 p-3 sm:p-4 rounded-t-xl sm:rounded-t-2xl">

          <div className="flex items-center justify-between">

            <h2 className="text-white font-bold text-lg sm:text-xl">Procesar Pago</h2>

            <button onClick={onClose} className="text-white hover:opacity-80 transition">

              <X size={20} className="sm:w-6 sm:h-6" />

            </button>

          </div>

        </div>



        <div className="p-3 sm:p-4 lg:p-6 space-y-3 sm:space-y-4 lg:space-y-6">

          {/* Order Summary - Compact */}
          <div className="bg-white border border-gray-200 rounded-lg p-2 sm:p-3 shadow-sm">
            {isAlreadyPaid && (
              <div className="bg-blue-50 border border-blue-200 rounded px-2 py-1 mb-2 text-xs text-blue-800">
                Pedido con pagos previos - Solo saldo pendiente
              </div>
            )}
            
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 mb-2">
              <span><strong>Cliente:</strong> {order.client_name}</span>
              <span><strong>Artículos:</strong> {order.items.length}</span>
              {isAlreadyPaid && (
                <>
                  <span><strong>Original:</strong> {money(orderTotal)}</span>
                  <span className="text-blue-600"><strong>Pagado:</strong> -{money(amountPaid)}</span>
                </>
              )}
              <span><strong>{isAlreadyPaid ? 'Pendiente:' : 'Subtotal:'}</strong> {money(isAlreadyPaid ? remainingBalance : order.subtotal)}</span>
            </div>
            
            <div className="flex justify-between items-center">
              <span className="text-orange-600 font-bold text-sm">
                {isAlreadyPaid ? 'POR PAGAR:' : 'TOTAL:'}
              </span>
              <div className="flex items-center gap-2">
                {/* Show original price with strikethrough when there's a modal discount */}
                {modalDiscount > 0 && modalDiscount !== (order.discount_total || 0) && (
                  <span className="text-gray-400 font-mono text-sm line-through decoration-red-500 decoration-2">
                    {money(amountToPay)}
                  </span>
                )}
                <span className="text-red-600 font-bold text-xl font-mono">
                  {money(Math.max(0, amountToPay - modalDiscount + (order.discount_total || 0)))}
                </span>
              </div>
            </div>
          </div>



          {/* Credit limit warning (now handled by the modal trigger logic) */}

          {creditExceeded && (

            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">

              <div className="flex items-center">

                <AlertTriangle className="h-5 w-5 text-red-600 mr-2" />

                <div>

                  <p className="text-red-800 font-medium">Límite de crédito excedido</p>

                  <p className="text-red-600 text-sm">

                    Límite: {money(client?.credit_limit)} | 

                    Usado: {money(client?.balance)} | 

                    Este pedido: {money(order.total)}

                  </p>

                </div>

              </div>

            </div>

          )}


            


            {/* Distribution Summary */}
            {autoDistributeComplete && Object.keys(autoDistribution).length > 0 && (
              <div className="bg-white rounded-lg border border-green-200 p-3 mt-3">
                <h5 className="text-green-800 font-semibold text-sm mb-2 flex items-center">
                  <Package size={14} className="mr-1" />
                  Resumen de Distribución
                </h5>
                <div className="space-y-2 max-h-32 overflow-y-auto">
                  {mergeByProduct(order.items).map(item => {
                    const dist = autoDistribution[item.product_id] || [];
                    return (
                      <div key={item.product_id} className="text-xs border-b border-gray-100 pb-1 last:border-0">
                        <div className="font-medium text-gray-800">{item.product_name}</div>
                        <div className="flex flex-wrap gap-2 mt-1">
                          {dist.length > 0 ? (
                            dist.map((d, idx) => (
                              <span 
                                key={idx} 
                                className={`px-2 py-0.5 rounded-full text-xs ${
                                  d.warehouse_name === 'BODEGA' 
                                    ? 'bg-green-100 text-green-800' 
                                    : 'bg-yellow-100 text-yellow-800'
                                }`}
                              >
                                {d.warehouse_name}: {d.quantity}
                              </span>
                            ))
                          ) : (
                            <span className="text-red-600">Sin distribución</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Errors */}
            {autoDistributeErrors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-2 mt-3">
                <div className="flex items-start">
                  <AlertTriangle className="h-4 w-4 text-red-600 mr-2 mt-0.5 flex-shrink-0" />
                  <div className="text-red-700 text-xs">
                    {autoDistributeErrors.map((error, idx) => (
                      <p key={idx}>{error}</p>
                    ))}
                  </div>
                </div>
              </div>
            )}

          {/* Pagos Unificados - Todas las opciones visibles a la vez */}
          {(
            <div className="bg-gray-50 rounded-xl p-3 sm:p-4 border border-gray-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* EFECTIVO */}
                <div className="flex items-center gap-2 bg-white rounded-lg p-2 border border-green-200">
                  <div className="w-7 h-7 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                    <DollarSign size={14} className="text-green-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-gray-700 text-xs">EFECTIVO</span>
                      <span className="text-[10px] text-green-600 font-medium">Afecta caja</span>
                    </div>
                    <input
                      autoComplete="off"
                      type="number"
                      step="0.01"
                      min="0"
                      autoFocus
                      value={unifiedPayments.efectivo || ''}
                      onKeyDown={handleAmountKeyDown}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setUnifiedPayments(prev => ({ ...prev, efectivo: val }));
                        setCashReceived(val);
                        const hasMultiple = [val, unifiedPayments.tarjeta, unifiedPayments.transferencia, unifiedPayments.credito].filter(v => v > 0).length > 1;
                        if (hasMultiple) setPaymentMethod('mixed');
                        else if (val > 0) setPaymentMethod('cash');
                      }}
                      className="w-full border border-gray-300 rounded px-2 py-1.5 text-right font-mono text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
                      placeholder="0.00"
                    />
                  </div>
                </div>

                {/* TARJETA */}
                <div className="flex items-center gap-2 bg-white rounded-lg p-2 border border-blue-200">
                  <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0">
                    <CreditCard size={14} className="text-blue-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-gray-700 text-xs">TARJETA</span>
                      <span className="text-[10px] text-blue-600 font-medium">No caja</span>
                    </div>
                    <input
                      autoComplete="off"
                      type="number"
                      step="0.01"
                      min="0"
                      value={unifiedPayments.tarjeta || ''}
                      onKeyDown={handleAmountKeyDown}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setUnifiedPayments(prev => ({ ...prev, tarjeta: val }));
                        const hasMultiple = [unifiedPayments.efectivo, val, unifiedPayments.transferencia, unifiedPayments.credito].filter(v => v > 0).length > 1;
                        if (hasMultiple) setPaymentMethod('mixed');
                        else if (val > 0) setPaymentMethod('card');
                      }}
                      className="w-full border border-gray-300 rounded px-2 py-1.5 text-right font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                      placeholder="0.00"
                    />
                  </div>
                </div>

                {/* TRANSFERENCIA */}
                <div className="flex items-center gap-2 bg-white rounded-lg p-2 border border-purple-200">
                  <div className="w-7 h-7 rounded-full bg-purple-100 flex items-center justify-center flex-shrink-0">
                    <Smartphone size={14} className="text-purple-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-gray-700 text-xs">TRANSFER</span>
                      <span className="text-[10px] text-purple-600 font-medium">No caja</span>
                    </div>
                    <input
                      autoComplete="off"
                      type="number"
                      step="0.01"
                      min="0"
                      value={unifiedPayments.transferencia || ''}
                      onKeyDown={handleAmountKeyDown}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setUnifiedPayments(prev => ({ ...prev, transferencia: val }));
                        const hasMultiple = [unifiedPayments.efectivo, unifiedPayments.tarjeta, val, unifiedPayments.credito].filter(v => v > 0).length > 1;
                        if (hasMultiple) setPaymentMethod('mixed');
                        else if (val > 0) setPaymentMethod('transfer');
                      }}
                      className="w-full border border-gray-300 rounded px-2 py-1.5 text-right font-mono text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                      placeholder="0.00"
                    />
                    {unifiedPayments.transferencia > 0 && (
                      <div className="flex flex-col gap-2 mt-2">
                        <select
                          value={selectedBankAccount?.id || ''}
                          onChange={(e) => {
                            const account = bankAccounts.find(a => a.id === e.target.value);
                            setSelectedBankAccount(account || null);
                          }}
                          className="w-full border border-purple-300 rounded px-2 py-2 text-sm focus:ring-2 focus:ring-purple-400 bg-white"
                        >
                          <option value="">Seleccionar cuenta destino...</option>
                          {bankAccounts.map(acc => (
                            <option key={acc.id} value={acc.id}>{acc.banco} - ****{acc.numero_cuenta.slice(-4)} ({acc.tipo})</option>
                          ))}
                        </select>
                        <select
                          value={bancoEmisor}
                          onChange={(e) => setBancoEmisor(e.target.value)}
                          className="w-full border border-purple-300 rounded px-2 py-2 text-sm focus:ring-2 focus:ring-purple-400 bg-white"
                        >
                          <option value="">Banco emisor del cliente...</option>
                          <option value="BBVA">BBVA</option>
                          <option value="Banorte">Banorte</option>
                          <option value="Santander">Santander</option>
                          <option value="Banamex">Banamex</option>
                          <option value="HSBC">HSBC</option>
                          <option value="Scotiabank">Scotiabank</option>
                          <option value="Banregio">Banregio</option>
                          <option value="Otros">Otros</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* CHEQUE */}
                <div className="flex items-center gap-2 bg-white rounded-lg p-2 border border-gray-200">
                  <div className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                    <FileText size={14} className="text-gray-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-gray-700 text-xs">CHEQUE</span>
                      <span className="text-[10px] text-gray-500 font-medium">No caja</span>
                    </div>
                    <input
                      autoComplete="off"
                      type="number"
                      step="0.01"
                      min="0"
                      value={unifiedPayments.cheque || ''}
                      onKeyDown={handleAmountKeyDown}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setUnifiedPayments(prev => ({ ...prev, cheque: val }));
                      }}
                      className="w-full border border-gray-300 rounded px-2 py-1.5 text-right font-mono text-sm focus:outline-none focus:ring-2 focus:ring-gray-400"
                      placeholder="0.00"
                    />
                    {unifiedPayments.cheque > 0 && (
                      <div className="flex flex-col gap-2 mt-2">
                        <input
                          autoComplete="off"
                          type="text"
                          value={chequeDetails.banco_emisor}
                          onChange={(e) => setChequeDetails(prev => ({ ...prev, banco_emisor: e.target.value }))}
                          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-gray-400"
                          placeholder="Banco emisor (ej: BBVA)"
                        />
                        <input
                          autoComplete="off"
                          type="text"
                          value={chequeDetails.numero_cheque}
                          onChange={(e) => setChequeDetails(prev => ({ ...prev, numero_cheque: e.target.value }))}
                          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-gray-400"
                          placeholder="Número del cheque"
                        />
                        <select
                          value={chequeDetails.cuenta_receptora_id}
                          onChange={(e) => setChequeDetails(prev => ({ ...prev, cuenta_receptora_id: e.target.value }))}
                          className="w-full border border-gray-300 rounded px-2 py-2 text-sm focus:ring-2 focus:ring-gray-400 bg-white"
                        >
                          <option value="">Cuenta receptora...</option>
                          {bankAccounts.map(acc => (
                            <option key={acc.id} value={acc.id}>{acc.banco} - ****{acc.numero_cuenta.slice(-4)} ({acc.tipo})</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* CRÉDITO - Checkbox para pagar TODO a crédito. A Cliente General no se
                    le vende a crédito: el recuadro no aparece. */}
                {!isGeneralClientSale && (
                  <div className={`flex items-center gap-2 bg-white rounded-lg p-2 border ${unifiedPayments.credito > 0 ? 'border-yellow-400 bg-yellow-50' : 'border-yellow-200'}`}>
                    <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 bg-yellow-100">
                      <CreditCard size={14} className="text-yellow-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <label className="flex items-center justify-between cursor-pointer">
                        <div className="flex items-center gap-2">
                          <input
                            autoComplete="off"
                            type="checkbox"
                            checked={unifiedPayments.credito > 0}
                            onKeyDown={handleAmountKeyDown}
                            onChange={(e) => {
                              if (e.target.checked) {
                                // Put ENTIRE remaining amount to credit
                                const otherPayments = unifiedPayments.efectivo + unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.cheque + totalValesAmount + totalAnticiposAmount;
                                const remainingForCredit = Math.max(0, actualAmountToPay - otherPayments);
                                setUnifiedPayments(prev => ({ ...prev, credito: remainingForCredit }));
                                setPaymentMethod('credit');
                              } else {
                                setUnifiedPayments(prev => ({ ...prev, credito: 0 }));
                              }
                            }}
                            className="w-5 h-5 text-yellow-600 border-gray-300 rounded focus:ring-yellow-500"
                          />
                          <span className="font-semibold text-sm text-gray-700">CRÉDITO</span>
                        </div>
                        <div className="text-right">
                          {unifiedPayments.credito > 0 ? (
                            <span className="text-sm font-mono font-bold text-yellow-700">{money(unifiedPayments.credito)}</span>
                          ) : (
                            <span className="text-[10px] font-medium text-yellow-600">
                              Deuda
                            </span>
                          )}
                        </div>
                      </label>
                    </div>
                  </div>
                )}

                {/* VALES - Siempre visible - Multi-select con checkboxes */}
                <div className={`flex items-start gap-2 bg-white rounded-lg p-2 border ${clientVales.length > 0 ? 'border-pink-200' : 'border-gray-200'}`}>
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${clientVales.length > 0 ? 'bg-pink-100' : 'bg-gray-100'}`}>
                    <FileText size={14} className={clientVales.length > 0 ? 'text-pink-600' : 'text-gray-400'} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className={`font-semibold text-xs ${clientVales.length > 0 ? 'text-gray-700' : 'text-gray-400'}`}>VALE</span>
                      {selectedVales.length > 0 && (
                        <span className="text-[10px] font-mono text-pink-600 font-bold">{money(totalValesAmount)}</span>
                      )}
                    </div>
                    {clientVales.length > 0 && (!client || client.name === 'Cliente General') && (
                      <input
                        autoComplete="off"
                        type="text"
                        value={valeFolioSearch}
                        onChange={(e) => setValeFolioSearch(e.target.value.trim().toUpperCase())}
                        placeholder="Escriba el folio del vale"
                        className="w-full border border-pink-300 rounded px-2 py-1 mb-1 text-xs font-mono"
                      />
                    )}
                    {clientVales.length > 0 ? (
                      <div className="max-h-24 overflow-y-auto border border-pink-300 rounded p-1.5 space-y-1">
                        {clientVales
                          .filter(vale =>
                            (client && client.name !== 'Cliente General') ||
                            selectedVales.some(v => v.id === vale.id) ||
                            (valeFolioSearch.length > 0 && (vale.folio_vale || '').toUpperCase() === valeFolioSearch)
                          )
                          .map(vale => {
                          const isSelected = selectedVales.some(v => v.id === vale.id);
                          return (
                            <label 
                              key={vale.id} 
                              className={`flex items-center gap-2 p-1 rounded cursor-pointer hover:bg-pink-50 ${isSelected ? 'bg-pink-100' : ''}`}
                            >
                              <input
                                autoComplete="off"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedVales(prev => [...prev, vale]);
                                    setPaymentMethod('vales');
                                  } else {
                                    setSelectedVales(prev => prev.filter(v => v.id !== vale.id));
                                  }
                                }}
                                className="w-4 h-4 text-pink-600 border-gray-300 rounded focus:ring-pink-500"
                              />
                              <span className="text-xs text-gray-700 truncate">{vale.folio_vale}</span>
                              <span className="text-xs font-mono text-pink-600 font-semibold ml-auto">{money(vale.disponible)}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        autoComplete="off"
                        type="text"
                        disabled
                        placeholder="Sin vales"
                        className="w-full border border-gray-200 rounded px-2 py-1.5 text-sm bg-gray-50 text-gray-400 cursor-not-allowed"
                      />
                    )}
                  </div>
                </div>

                {/* ANTICIPOS - Siempre visible - Multi-select con checkboxes */}
                <div className={`flex items-start gap-2 bg-white rounded-lg p-2 border ${clientAnticipos.length > 0 ? 'border-teal-200' : 'border-gray-200'}`}>
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${clientAnticipos.length > 0 ? 'bg-teal-100' : 'bg-gray-100'}`}>
                    <DollarSign size={14} className={clientAnticipos.length > 0 ? 'text-teal-600' : 'text-gray-400'} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className={`font-semibold text-xs ${clientAnticipos.length > 0 ? 'text-gray-700' : 'text-gray-400'}`}>ANTICIPO</span>
                      {selectedAnticipos.length > 0 && (
                        <span className="text-[10px] font-mono text-teal-600 font-bold">{money(totalAnticiposAmount)}</span>
                      )}
                    </div>
                    {clientAnticipos.length > 0 ? (
                      <div className="max-h-24 overflow-y-auto border border-teal-300 rounded p-1.5 space-y-1">
                        {clientAnticipos.map(anticipo => {
                          const isSelected = selectedAnticipos.some(a => a.id === anticipo.id);
                          return (
                            <label 
                              key={anticipo.id} 
                              className={`flex items-center gap-2 p-1 rounded cursor-pointer hover:bg-teal-50 ${isSelected ? 'bg-teal-100' : ''}`}
                            >
                              <input
                                autoComplete="off"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAnticipos(prev => [...prev, anticipo]);
                                    setPaymentMethod('anticipo');
                                  } else {
                                    setSelectedAnticipos(prev => prev.filter(a => a.id !== anticipo.id));
                                  }
                                }}
                                className="w-4 h-4 text-teal-600 border-gray-300 rounded focus:ring-teal-500"
                              />
                              <span className="text-xs text-gray-700 truncate">
                                {anticipo.ticket_number} - <span className="font-semibold text-teal-600">{money(anticipo.remaining_amount)}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        autoComplete="off"
                        type="text"
                        disabled
                        placeholder="Sin anticipos"
                        className="w-full border border-gray-200 rounded px-2 py-1.5 text-sm bg-gray-50 text-gray-400 cursor-not-allowed"
                      />
                    )}
                  </div>
                </div>

                {/* DESCUENTO 
                <div className="flex items-center gap-2 bg-white rounded-lg p-2 border border-red-200">
                  <div className="w-7 h-7 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-red-600 font-bold text-xs">%</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-gray-700 text-xs">DESCUENTO</span>
                      {modalDiscount > 0 && (
                        <span className="text-[10px] font-mono text-red-600 font-bold">-{money(modalDiscount)}</span>
                      )}
                    </div>
                    <input
                      autoComplete="off"
                      type="number"
                      step="0.01"
                      min="0"
                      max={order.subtotal}
                      value={modalDiscount || ''}
                      onChange={(e) => setModalDiscount(parseFloat(e.target.value) || 0)}
                      className="w-full border border-gray-300 rounded px-2 py-1.5 text-right font-mono text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                      placeholder="0.00"
                    />
                  </div>
                </div> */}

                {/* RESUMEN DE PAGO - Ocupa toda la fila */}
                <div className="sm:col-span-2 lg:col-span-3 bg-gradient-to-r from-orange-50 to-red-50 rounded-lg p-3 border border-orange-200">
                  {(() => {
                    // Calculate actual total after modal discount (subtract new discount, add back original if any)
                    const actualTotal = Math.max(0, amountToPay - modalDiscount + (order.discount_total || 0));
                    const valesApplied = Math.min(totalValesAmount, actualTotal);
                    const valeRemaining = Math.max(0, totalValesAmount - valesApplied);
                    const anticiposApplied = Math.min(totalAnticiposAmount, Math.max(0, actualTotal - valesApplied));
                    const anticipoRemaining = Math.max(0, totalAnticiposAmount - anticiposApplied);
                    const nonCashApplied = unifiedPayments.tarjeta + unifiedPayments.transferencia + unifiedPayments.credito + unifiedPayments.cheque + valesApplied + anticiposApplied;
                    const totalPagos = unifiedPayments.efectivo + nonCashApplied;
                    const isComplete = totalPagos >= actualTotal - 0.01;
                    const porPagar = Math.max(0, actualTotal - totalPagos);
                    // Change ONLY comes from cash received over the cash-payable remainder (never from vales/anticipos)
                    const cashChange = Math.max(0, unifiedPayments.efectivo - Math.max(0, actualTotal - nonCashApplied));
                    return (
                      <>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <div className="flex justify-between">
                            <span className="text-gray-600">Total Venta:</span>
                            <span className="font-bold text-gray-900">{money(actualTotal)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">Total Pagos:</span>
                            <span className={`font-bold ${isComplete ? 'text-green-600' : 'text-red-600'}`}>
                              {money(totalPagos)}
                            </span>
                          </div>
                        </div>
                        <div className="border-t border-orange-200 mt-2 pt-2 flex justify-between items-center">
                          <span className="font-semibold text-gray-800">
                            {isComplete ? 'CAMBIO EN EFECTIVO:' : 'POR PAGAR:'}
                          </span>
                          <span className={`text-xl font-bold ${isComplete ? 'text-green-600' : 'text-red-600'}`}>
                            {money(isComplete ? cashChange : porPagar)}
                          </span>
                        </div>
                        {valeRemaining > 0 && (
                          <div className="mt-1 flex justify-between items-center text-xs text-pink-700 font-semibold">
                            <span>Saldo restante del vale:</span>
                            <span className="font-mono">{money(valeRemaining)}</span>
                          </div>
                        )}
                        {anticipoRemaining > 0 && (
                          <div className="mt-1 flex justify-between items-center text-xs text-teal-700 font-semibold">
                            <span>Saldo restante del anticipo:</span>
                            <span className="font-mono">{money(anticipoRemaining)}</span>
                          </div>
                        )}
                        <div className="mt-2 pt-2 border-t border-orange-200 text-xs space-y-1">
                          <div className="flex justify-between text-green-700">
                            <span>Efectivo que queda en caja (ya sin cambio):</span>
                            <span className="font-mono">{money(Math.max(0, unifiedPayments.efectivo - cashChange))}</span>
                          </div>
                          {(unifiedPayments.tarjeta + unifiedPayments.transferencia) > 0 && (
                            <div className="flex justify-between text-blue-600">
                              <span>Tarjeta/Transfer (no afecta caja):</span>
                              <span className="font-mono">{money(unifiedPayments.tarjeta + unifiedPayments.transferencia)}</span>
                            </div>
                          )}
                          {unifiedPayments.credito > 0 && (
                            <div className="flex justify-between text-yellow-700">
                              <span>A crédito:</span>
                              <span className="font-mono">{money(unifiedPayments.credito)}</span>
                            </div>
                          )}
                          {totalValesAmount > 0 && (
                            <div className="flex justify-between text-pink-700">
                              <span>Vales:</span>
                              <span className="font-mono">{money(totalValesAmount)}</span>
                            </div>
                          )}
                          {totalAnticiposAmount > 0 && (
                            <div className="flex justify-between text-teal-700">
                              <span>Anticipo:</span>
                              <span className="font-mono">{money(totalAnticiposAmount)}</span>
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* Opciones de Impresión */}

          <div>

            <h4 className="text-gray-800 font-semibold mb-2 text-sm sm:text-base">Opciones de Impresión</h4>

            <div className="space-y-2">

              <label className="flex items-center space-x-2 text-gray-600 text-sm">

                <input type="checkbox" checked={printTicket} onChange={(e) => setPrintTicket(e.target.checked)} className="w-4 h-4" />

                <span>Imprimir Ticket</span>

              </label>

              <label className="flex items-center space-x-2 text-gray-600 text-sm">

                <input type="checkbox" checked={printA4} onChange={(e) => setPrintA4(e.target.checked)} className="w-4 h-4" />

                <span>Formato A4</span>

              </label>

            </div>

          </div>



          {/* Botones */}

          <div className="sticky bottom-0 z-10 bg-white flex flex-col sm:flex-row justify-end space-y-2 sm:space-y-0 sm:space-x-3 pt-3 sm:pt-4 pb-2 border-t border-gray-200">

            <button

              onClick={onClose}

              className="w-full sm:w-auto px-4 sm:px-6 py-2 bg-white text-orange-600 border border-orange-500 hover:bg-orange-50 rounded-lg font-semibold text-sm"

            >

              Cancelar

            </button>

            <button

              onClick={handleConfirm}

              // --- CAMBIO CLAVE AQUÍ: Hemos eliminado la condición de crédito ---

              disabled={
                isProcessingPayment ||
                !paymentComplete
              }

              className={`w-full sm:w-auto px-4 sm:px-6 py-2 rounded-lg font-bold shadow disabled:opacity-50 disabled:cursor-not-allowed text-sm transition-all ${

                isProcessingPayment 

                  ? 'bg-gray-400 cursor-not-allowed text-white' 

                  : 'bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600'

              } text-white`}

            >

              {isProcessingPayment ? (

                <div className="flex items-center justify-center">

                  <div className="animate-spin rounded-full h-4 w-4 sm:h-5 sm:w-5 border-b-2 border-white mr-2"></div>

                  Procesando pago...

                </div>

              ) : (

                'Confirmar Pago'

              )}

            </button>

          </div>

        </div>

        {/* Permission Modal */}
        <PermissionModal
          isOpen={showPermissionModal}
          onClose={() => setShowPermissionModal(false)}
          message={permissionMessage}
        />

        {/* Stock Validation Modal */}
        {showStockValidation && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
              <div className="bg-red-600 p-4 border-b border-red-700 rounded-t-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <AlertTriangle className="h-5 w-5 text-white" />
                    <h3 className="text-white font-bold">Stock Insuficiente</h3>
                  </div>
                  <button
                    onClick={() => handleStockValidationConfirm(false)}
                    className="text-red-100 hover:text-white"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              <div className="p-6">
                <div className="text-center mb-6">
                  <AlertTriangle className="h-12 w-12 text-red-500 mx-auto mb-3" />
                  <h4 className="text-lg font-semibold text-gray-900 mb-2">
                    No hay stock suficiente para este pedido
                  </h4>
                  <p className="text-gray-600 text-sm mb-4">
                    Los siguientes productos no tienen stock suficiente en el sistema:
                  </p>
                  
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                    <div className="space-y-2">
                      {stockIssues.map((issue, index) => (
                        <div key={index} className="text-sm text-red-800">
                          <div className="font-medium">{issue.product_name}</div>
                          <div className="text-xs">
                            Requerido: {issue.required} | Disponible: {issue.available}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  
                  <p className="text-gray-600 text-sm">
                    ¿Seguro que quieres pagar este pedido?
                  </p>
                </div>
                <div className="flex space-x-3">
                  <button
                    onClick={() => handleStockValidationConfirm(true)}
                    className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
                  >
                    Sí, Pagar de Todas Formas
                  </button>
                  <button
                    onClick={() => handleStockValidationConfirm(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                  >
                    No, Cancelar Pago
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}



        {/* Credit Authorization Modal */}

        {showCreditAuthModal && (

          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60">

            <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">

              <div className="bg-red-600 p-4 border-b border-red-700 rounded-t-lg">

                <div className="flex items-center justify-between">

                  <div className="flex items-center space-x-2">

                    <Lock className="h-5 w-5 text-white" />

                    <h3 className="text-white font-bold">Autorización Requerida</h3>

                  </div>

                  <button

                    onClick={() => {

                      setShowCreditAuthModal(false);

                      setAdminPassword('');

                    }}

                    className="text-red-100 hover:text-white"

                  >

                    <X size={20} />

                  </button>

                </div>

              </div>

              <div className="p-6">

                <div className="text-center mb-6">

                  <AlertTriangle className="h-12 w-12 text-yellow-500 mx-auto mb-3" />

                  <h4 className="text-lg font-semibold text-gray-900 mb-2">
                    {creditAuthReason === 'cliente_general' 
                      ? 'Crédito con Cliente General'
                      : 'Límite de Crédito Excedido'}
                  </h4>

                  <p className="text-gray-600 text-sm">
                    {creditAuthReason === 'cliente_general' 
                      ? 'Las ventas a crédito con Cliente General requieren autorización de administrador.'
                      : `El cliente ${client?.name} excederá su límite de crédito con esta venta. Se requiere autorización de administrador para continuar.`}
                  </p>

                  {creditAuthReason === 'exceeded' && (
                    <div className="mt-3 bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                      <div className="text-sm text-yellow-800">
                        <p>Límite: {money(client?.credit_limit)}</p>
                        <p>Saldo actual: {money(client?.balance)}</p>
                        <p>Este pedido: {money(order.total)}</p>
                        <p className="font-bold">Nuevo saldo: {money(((client?.balance || 0) + order.total))}</p>
                      </div>
                    </div>
                  )}

                  {creditAuthReason === 'cliente_general' && (
                    <div className="mt-3 bg-orange-50 border border-orange-200 rounded-lg p-3">
                      <div className="text-sm text-orange-800">
                        <p>Monto a crédito: {money(unifiedPayments.credito)}</p>
                        <p className="text-xs mt-1">Este monto quedará registrado como deuda de Cliente General.</p>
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

                      Autorizar Venta

                    </button>

                    <button

                      onClick={() => {

                        setShowCreditAuthModal(false);

                        setAdminPassword('');

                      }}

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

      </div>

      {/* Full Screen Loading Overlay */}
      {isProcessingPayment && (
        <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-[9999]">
          <div className="bg-white rounded-2xl shadow-2xl p-8 text-center max-w-sm mx-4">
            <div className="animate-spin rounded-full h-16 w-16 border-4 border-orange-500 border-t-transparent mx-auto mb-6"></div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Procesando Pago</h3>
            <p className="text-gray-600 mb-4">
              Por favor espere mientras se procesa su pago...
            </p>
            <div className="flex items-center justify-center space-x-2 text-sm text-gray-500">
              <div className="w-2 h-2 bg-orange-500 rounded-full animate-bounce"></div>
              <div className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
              <div className="w-2 h-2 bg-orange-500 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
            </div>
            <p className="text-xs text-gray-400 mt-4">
              No cierre esta ventana
            </p>
          </div>
        </div>
      )}

    </div>

  );

}