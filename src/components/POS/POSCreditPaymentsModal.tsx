import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import { X, Search, DollarSign, User, AlertCircle, Eye } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX } from '../../utils/timezone';
import { newId, saleFolio } from '../../utils/ids';
import { getMexicoCityDateString } from '../../utils/timezone';
import { allocateByMethod, splitTender } from '../../utils/paymentSplit';
import { addToRegister, insertCashIncome } from '../../utils/cashIncome';
import { registerBankMovement } from '../../utils/bankMovement';
import { compactTicket, centerText } from '../../utils/ticketItems';
import { matchesSearchWords } from '../../utils/textSearch';
import { fetchAll } from '../../utils/fetchAll';
import {
  CREDIT_SETTLEMENT_PAYMENTS_FILTER, CreditHistoryFilter, CreditHistoryRow,
  filterCreditHistory, lastPaymentAt, paymentMethodLabel
} from '../../utils/creditHistory';

const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

interface CreditSale {
  id: string;
  client_id: string;
  client_name: string;
  date: string;
  created_at?: string;
  total: number;
  balance: number;
  status: 'pending' | 'partial' | 'paid';
  days_overdue: number;
  amount_paid: number;
  original_total: number;
  items?: any[];
  payments?: Payment[];
}

interface Payment {
  id: string;
  sale_id: string;
  amount: number;
  payment_method: string;
  date: string;
  reference: string;
}

interface ClientDebt {
  client_id: string;
  client_name: string;
  total_debt: number;
  sales_count: number;
  oldest_sale_date: string;
  max_days_overdue: number;
  sales: CreditSale[];
}

interface SalePaymentSelection {
  sale_id: string;
  selected: boolean;
  amount_to_pay: number;
  original_balance: number;
}

interface CuentaBancaria {
  id: string;
  banco: string;
  numero_cuenta: string;
  tipo: string;
  activa: boolean;
}

interface Anticipo {
  id: string;
  ticket_number: string;
  client_name: string;
  amount: number;
  remaining_amount: number;
  date: string;
}

interface Vale {
  id: string;
  folio: string;
  client_name: string;
  monto: number;
  disponible: number;
  estatus: string;
}

interface POSCreditPaymentsModalProps {
  onClose: () => void;
  onPaymentProcessed?: () => void;
}

export function POSCreditPaymentsModal({ onClose, onPaymentProcessed }: POSCreditPaymentsModalProps) {
  const { user } = useAuth();
  const [creditSales, setCreditSales] = useState<CreditSale[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<CuentaBancaria[]>([]);
  const [anticipos, setAnticipos] = useState<Anticipo[]>([]);
  const [vales, setVales] = useState<Vale[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  // Bloquea el segundo clic al instante y da un folio único a cada abono.
  const processingRef = useRef(false);
  const operationId = useRef(newId());
  
  // View states
  const [selectedClient, setSelectedClient] = useState<ClientDebt | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'view_sales' | 'pay_sales'>('list');
  // Pestañas de la lista: clientes con deuda (como siempre) o historial de ventas a crédito.
  const [listTab, setListTab] = useState<'deuda' | 'historial'>('deuda');
  const [historyFilter, setHistoryFilter] = useState<CreditHistoryFilter>('liquidadas');
  const [settledCreditSales, setSettledCreditSales] = useState<CreditHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  
  // Payment selection state
  const [saleSelections, setSaleSelections] = useState<SalePaymentSelection[]>([]);
  const [payByAmountMode, setPayByAmountMode] = useState(false);
  const [payByAmountValue, setPayByAmountValue] = useState(0);
  
  // Payment modal state
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedVales, setSelectedVales] = useState<string[]>([]);
  const [selectedAnticipos, setSelectedAnticipos] = useState<{id: string, amountToUse: number}[]>([]);
  const [paymentData, setPaymentData] = useState({
    efectivo: 0,
    tarjetas: [] as { importe: number; tipo: string; terminal: string }[],
    cheque: { monto: 0, banco_emisor: '', numero_cuenta_pago: '', cuenta_receptora_id: '' },
    transferencia: { monto: 0, banco_emisor: '', cuenta_receptora_id: '' },
    vale: { monto: 0, numero_vale: '', vale_id: '' },
    anticipo: { monto: 0, anticipo_id: '' },
    descuento: { porcentaje: 0, monto: 0 }
  });

  useEffect(() => {
    fetchCreditSales();
    fetchClients();
    fetchBankAccounts();
    fetchAnticipos();
    fetchVales();
  }, []);

  const fetchCreditSales = async () => {
    try {
      const { data, error } = await supabase
        .from('sales')
        .select(`
          *,
          sale_items (
            id,
            product_id,
            product_name,
            quantity,
            price,
            total
          ),
          payments (
            id,
            amount,
            payment_method,
            reference,
            date,
            created_at
          )
        `)
        .eq('status', 'pending')
        .gt('remaining_balance', 0)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const formattedSales: CreditSale[] = data.map(sale => {
        const saleDate = new Date(sale.date);
        const today = new Date();
        const diffTime = today.getTime() - saleDate.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const amountPaid = sale.amount_paid || 0;
        const remainingBalance = sale.remaining_balance || sale.total;

        return {
          id: sale.id,
          client_id: sale.client_id,
          client_name: sale.client_name,
          date: sale.date,
          created_at: sale.created_at,
          total: sale.total,
          balance: remainingBalance,
          amount_paid: amountPaid,
          original_total: sale.total,
          status: amountPaid > 0 && remainingBalance > 0 ? 'partial' : 'pending',
          days_overdue: Math.max(0, diffDays - 30),
          items: sale.sale_items || [],
          payments: sale.payments || []
        };
      });

      setCreditSales(formattedSales);
    } catch (err) {
      console.error('Error fetching credit sales:', err);
    } finally {
      setLoading(false);
    }
  };

  /** Ventas a crédito ya liquidadas: pagadas por completo y con al menos un abono,
   *  vale o devolución hecho después de venderlas. */
  const fetchSettledCreditSales = async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const settlementPayments = await fetchAll<{ sale_id: string }>((from, to) => supabase
        .from('payments')
        .select('sale_id')
        .or(CREDIT_SETTLEMENT_PAYMENTS_FILTER)
        .order('created_at', { ascending: true })
        .range(from, to));
      const saleIds = Array.from(new Set(settlementPayments.map(p => p.sale_id).filter(Boolean)));

      const rows: CreditHistoryRow[] = [];
      for (let i = 0; i < saleIds.length; i += 100) {
        const { data, error } = await supabase
          .from('sales')
          .select('id, client_name, date, created_at, total, amount_paid, remaining_balance, status, payments (id, amount, payment_method, reference, date, created_at)')
          .in('id', saleIds.slice(i, i + 100))
          .eq('status', 'paid');
        if (error) throw error;
        for (const sale of (data || []) as any[]) {
          const payments = sale.payments || [];
          rows.push({
            id: sale.id,
            client_name: sale.client_name || 'Sin nombre',
            date: sale.date,
            created_at: sale.created_at,
            total: Number(sale.total) || 0,
            amount_paid: Number(sale.amount_paid) || 0,
            balance: Number(sale.remaining_balance) || 0,
            state: 'liquidada',
            settled_at: lastPaymentAt(payments),
            payments
          });
        }
      }
      setSettledCreditSales(rows);
    } catch (err) {
      console.error('Error fetching settled credit sales:', err);
      setHistoryError('No se pudo cargar el historial de ventas liquidadas. Intente de nuevo.');
    } finally {
      setHistoryLoading(false);
    }
  };

  // Cada vez que se abre el Historial se vuelve a consultar (puede haber abonos nuevos).
  useEffect(() => {
    if (listTab === 'historial') void fetchSettledCreditSales();
  }, [listTab]);

  const fetchClients = async () => {
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('name');

      if (error) throw error;
      setClients(data);
    } catch (err) {
      console.error('Error fetching clients:', err);
    }
  };

  const fetchBankAccounts = async () => {
    try {
      const { data, error } = await supabase
        .from('bank_accounts')
        .select('*')
        .eq('activa', true)
        .order('banco');

      if (error) throw error;
      setBankAccounts(data || []);
    } catch (err) {
      console.error('Error fetching bank accounts:', err);
    }
  };

  const fetchAnticipos = async () => {
    try {
      const { data, error } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cargo', 'Anticipo de Cliente')
        .gte('monto', 0)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const calculateRemainingAmount = (monto: number, descripcion: string): number => {
        const totalTagMatch = descripcion.match(/\|TOTAL:([\d.]+)/);
        const originalAmount = totalTagMatch ? parseFloat(totalTagMatch[1]) : Math.abs(monto);
        let totalUsed = 0;

        const usagePattern = /\|USO:[^:]+:[^:]+:(-?\d+\.?\d*)/g;
        let match;
        while ((match = usagePattern.exec(descripcion)) !== null) {
          totalUsed += parseFloat(match[1]) || 0;
        }

        let totalLiquidated = 0;
        const oldLiqMatch = descripcion.match(/\|LIQUIDADO:([^:]+):([^|]+)/);
        if (oldLiqMatch) {
          totalLiquidated += parseFloat(oldLiqMatch[2]) || 0;
        }
        const liqPattern = /\|LIQ:([^:]+):([^|]+)/g;
        let liqMatch;
        while ((liqMatch = liqPattern.exec(descripcion)) !== null) {
          totalLiquidated += parseFloat(liqMatch[2]) || 0;
        }

        return Math.max(0, originalAmount - totalUsed - totalLiquidated);
      };

      const formattedAnticipos: Anticipo[] = (data || [])
        .map(mov => {
          const desc = mov.descripcion || '';
          const totalTagMatch = desc.match(/\|TOTAL:([\d.]+)/);
          const fullAmount = totalTagMatch ? parseFloat(totalTagMatch[1]) : Math.abs(mov.monto);
          return {
            id: mov.id,
            ticket_number: `ANT-${mov.id?.toString().slice(-6)?.toUpperCase() || '000000'}`,
            client_name: desc.split(' - ')[0] || 'Cliente General',
            amount: fullAmount,
            remaining_amount: calculateRemainingAmount(mov.monto, desc),
            date: mov.created_at
          };
        })
        .filter(anticipo => anticipo.remaining_amount > 0);

      setAnticipos(formattedAnticipos);
    } catch (err) {
      console.error('Error fetching anticipos:', err);
    }
  };

  const fetchVales = async () => {
    try {
      const { data, error } = await supabase
        .from('vales_devolucion')
        .select('*')
        .in('estatus', ['HABILITADO', 'activo', 'parcial'])
        .gt('disponible', 0)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedVales: Vale[] = (data || []).map(v => ({
        id: v.id,
        folio: v.folio_vale || v.folio || `VALE-${v.id.slice(-6)}`,
        client_name: v.cliente || v.client_name || 'Sin cliente',
        monto: v.importe || v.monto || 0,
        disponible: v.disponible || 0,
        estatus: v.estatus
      }));

      setVales(formattedVales);
    } catch (err) {
      console.error('Error fetching vales:', err);
    }
  };

  // Group sales by client
  const clientDebts = useMemo((): ClientDebt[] => {
    const grouped = creditSales.reduce((acc, sale) => {
      const clientId = sale.client_id || 'sin-cliente';
      if (!acc[clientId]) {
        acc[clientId] = {
          client_id: clientId,
          client_name: sale.client_name || 'Cliente General',
          total_debt: 0,
          sales_count: 0,
          oldest_sale_date: sale.date,
          max_days_overdue: 0,
          sales: []
        };
      }
      acc[clientId].total_debt += sale.balance;
      acc[clientId].sales_count += 1;
      acc[clientId].sales.push(sale);
      if (sale.days_overdue > acc[clientId].max_days_overdue) {
        acc[clientId].max_days_overdue = sale.days_overdue;
      }
      if (new Date(sale.date) < new Date(acc[clientId].oldest_sale_date)) {
        acc[clientId].oldest_sale_date = sale.date;
      }
      return acc;
    }, {} as Record<string, ClientDebt>);

    return Object.values(grouped).sort((a, b) => b.total_debt - a.total_debt);
  }, [creditSales]);

  const filteredClients = useMemo(() => {
    return clientDebts.filter(client => matchesSearchWords(client.client_name, searchTerm));
  }, [clientDebts, searchTerm]);

  const historyRows = useMemo(() => {
    const pendingRows: CreditHistoryRow[] = creditSales.map(sale => ({
      id: sale.id,
      client_name: sale.client_name,
      date: sale.date,
      created_at: sale.created_at,
      total: sale.original_total,
      amount_paid: sale.amount_paid,
      balance: sale.balance,
      state: sale.amount_paid > 0 ? 'parcial' : 'pendiente',
      payments: (sale.payments || []) as CreditHistoryRow['payments']
    }));
    return filterCreditHistory([...settledCreditSales, ...pendingRows], historyFilter, searchTerm);
  }, [creditSales, settledCreditSales, historyFilter, searchTerm]);

  const [selectedClientIdx, setSelectedClientIdx] = useState(0);
  const clientsBodyRef = useRef<HTMLTableSectionElement>(null);
  const filteredClientsRef = useRef<ClientDebt[]>([]);
  filteredClientsRef.current = filteredClients;

  // Reset idx on filter change
  useEffect(() => { setSelectedClientIdx(0); }, [filteredClients.length, searchTerm]);

  // Auto-scroll
  useEffect(() => {
    if (!clientsBodyRef.current) return;
    const row = clientsBodyRef.current.querySelector(`[data-client-idx="${selectedClientIdx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedClientIdx]);

  // Keyboard nav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (selectedClient !== null) return;
      const list = filteredClientsRef.current;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedClientIdx(prev => Math.min(prev + 1, list.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedClientIdx(prev => Math.max(prev - 1, 0)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectedClient]);

  const totalDebt = clientDebts.reduce((sum, c) => sum + c.total_debt, 0);
  const totalOverdue = clientDebts.filter(c => c.max_days_overdue > 0).reduce((sum, c) => sum + c.total_debt, 0);
  const clientsWithDebt = clientDebts.length;

  // Handle opening payment view
  const handleOpenPayView = (client: ClientDebt) => {
    setSelectedClient(client);
    const selections: SalePaymentSelection[] = client.sales
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map(sale => ({
        sale_id: sale.id,
        selected: true,
        amount_to_pay: sale.balance,
        original_balance: sale.balance
      }));
    setSaleSelections(selections);
    setPayByAmountMode(false);
    setPayByAmountValue(0);
    setViewMode('pay_sales');
  };

  // Handle opening view sales
  const handleOpenViewSales = (client: ClientDebt) => {
    setSelectedClient(client);
    setViewMode('view_sales');
  };

  // Calculate total to pay based on selections
  const totalToPay = useMemo(() => {
    return saleSelections
      .filter(s => s.selected)
      .reduce((sum, s) => sum + s.amount_to_pay, 0);
  }, [saleSelections]);

  // Handle pay by amount - distribute from oldest to newest
  const handlePayByAmount = (amount: number) => {
    setPayByAmountValue(amount);
    let remaining = amount;
    
    const newSelections = saleSelections.map(selection => {
      if (remaining <= 0) {
        return { ...selection, selected: false, amount_to_pay: 0 };
      }
      
      const payAmount = Math.min(remaining, selection.original_balance);
      remaining -= payAmount;
      
      return {
        ...selection,
        selected: payAmount > 0,
        amount_to_pay: payAmount
      };
    });
    
    setSaleSelections(newSelections);
  };

  // Toggle sale selection
  const toggleSaleSelection = (saleId: string) => {
    setSaleSelections(prev => prev.map(s => {
      if (s.sale_id === saleId) {
        return {
          ...s,
          selected: !s.selected,
          amount_to_pay: !s.selected ? s.original_balance : 0
        };
      }
      return s;
    }));
    setPayByAmountMode(false);
  };

  // Update individual sale amount
  const updateSaleAmount = (saleId: string, amount: number) => {
    setSaleSelections(prev => prev.map(s => {
      if (s.sale_id === saleId) {
        const validAmount = Math.min(Math.max(0, amount), s.original_balance);
        return {
          ...s,
          amount_to_pay: validAmount,
          selected: validAmount > 0
        };
      }
      return s;
    }));
    setPayByAmountMode(false);
  };

  // Open payment modal
  const handleOpenPaymentModal = () => {
    if (totalToPay <= 0) {
      alert('Seleccione al menos una venta para pagar');
      return;
    }
    setPaymentData({
      efectivo: 0,
      tarjetas: [],
      cheque: { monto: 0, banco_emisor: '', numero_cuenta_pago: '', cuenta_receptora_id: '' },
      transferencia: { monto: 0, banco_emisor: '', cuenta_receptora_id: '' },
      vale: { monto: 0, numero_vale: '', vale_id: '' },
      anticipo: { monto: 0, anticipo_id: '' },
      descuento: { porcentaje: 0, monto: 0 }
    });
    setShowPaymentModal(true);
  };

  // Filter anticipos for selected client (must be before totalAnticiposSeleccionados)
  const clientAnticipos = useMemo(() => {
    if (!selectedClient) return [];
    return anticipos.filter(a => 
      a.client_name.toLowerCase().includes(selectedClient.client_name.toLowerCase().split(' ')[0])
    );
  }, [anticipos, selectedClient]);

  // Filter vales for selected client (must be before totalValesSeleccionados)
  const clientVales = useMemo(() => {
    if (!selectedClient) return [];
    return vales.filter(v => 
      v.client_name?.toLowerCase().includes(selectedClient.client_name.toLowerCase().split(' ')[0])
    );
  }, [vales, selectedClient]);

  // Calculate payment totals
  const totalValesSeleccionados = useMemo(() => {
    return selectedVales.reduce((sum, valeId) => {
      const vale = clientVales.find(v => v.id === valeId);
      return sum + (vale?.disponible || 0);
    }, 0);
  }, [selectedVales, clientVales]);

  const totalAnticiposSeleccionados = useMemo(() => {
    return selectedAnticipos.reduce((sum, selection) => {
      return sum + (selection.amountToUse || 0);
    }, 0);
  }, [selectedAnticipos]);

  // El cambio solo sale del efectivo. Lo que sobra de un vale se queda en el vale.
  const tender = splitTender({
    total: totalToPay,
    cash: paymentData.efectivo,
    exact: paymentData.tarjetas.reduce((sum, t) => sum + t.importe, 0) + paymentData.cheque.monto
      + paymentData.transferencia.monto + totalAnticiposSeleccionados + paymentData.descuento.monto,
    vales: totalValesSeleccionados
  });
  const porPagar = tender.missing;
  const cambio = tender.change;

  // Add card payment
  const addCardPayment = () => {
    setPaymentData(prev => ({
      ...prev,
      tarjetas: [...prev.tarjetas, { importe: 0, tipo: 'debito', terminal: '' }]
    }));
  };

  // Remove card payment
  const removeCardPayment = (index: number) => {
    setPaymentData(prev => ({
      ...prev,
      tarjetas: prev.tarjetas.filter((_, i) => i !== index)
    }));
  };

  // Update card payment
  const updateCardPayment = (index: number, field: string, value: any) => {
    setPaymentData(prev => ({
      ...prev,
      tarjetas: prev.tarjetas.map((t, i) => i === index ? { ...t, [field]: value } : t)
    }));
  };

  // Process the payment
  const handleProcessPayment = async () => {
    if (processingRef.current) return;
    if (tender.missing > 0) {
      alert('El monto total de pago es menor al total a pagar');
      return;
    }
    if (tender.exactExceedsTotal) {
      alert('Tarjeta, transferencia, cheque y anticipos no pueden sumar más que el abono: solo se da cambio de efectivo.');
      return;
    }

    processingRef.current = true;
    setIsProcessingPayment(true);
    try {
      // Validate transfer has bank account selected
      if (paymentData.transferencia.monto > 0 && !paymentData.transferencia.cuenta_receptora_id) {
        alert('Por favor seleccione la cuenta receptora para la transferencia');
        return;
      }

      // Validate check has bank account selected
      if (paymentData.cheque.monto > 0 && !paymentData.cheque.cuenta_receptora_id) {
        alert('Por favor seleccione la cuenta receptora para el cheque');
        return;
      }

      const cardAmount = cents(paymentData.tarjetas.reduce((sum, t) => sum + t.importe, 0));
      const transferAmount = cents(paymentData.transferencia.monto || 0);
      const chequeAmount = cents(paymentData.cheque.monto || 0);
      const anticipoAmount = cents(totalAnticiposSeleccionados);
      const discountAmount = cents(paymentData.descuento.monto || 0);
      const netCashReceived = tender.cashApplied;

      // Los saldos se leen otra vez: otra caja pudo haber cobrado estas ventas.
      const selections = saleSelections.filter(s => s.selected && s.amount_to_pay > 0);
      const { data: freshSales, error: freshError } = await supabase
        .from('sales')
        .select('id, total, amount_paid, remaining_balance')
        .in('id', selections.map(s => s.sale_id));
      if (freshError) throw freshError;
      const stale = selections.find(sel => {
        const fresh = freshSales?.find((f: any) => f.id === sel.sale_id);
        return !fresh || sel.amount_to_pay > Number(fresh.remaining_balance || 0) + 0.005;
      });
      if (stale) {
        alert(`El saldo de la venta #${saleFolio(stale.sale_id)} cambió. Revise los saldos y vuelva a intentarlo.`);
        await fetchCreditSales();
        setShowPaymentModal(false);
        setViewMode('list');
        return;
      }

      // Cada venta guarda cuánto se pagó con cada forma de pago.
      const methodRows = allocateByMethod(
        selections.map(s => ({ id: s.sale_id, amount: s.amount_to_pay })),
        [
          { method: 'vale', amount: tender.valeApplied },
          { method: 'anticipo', amount: anticipoAmount },
          { method: 'descuento', amount: discountAmount },
          { method: 'transfer', amount: transferAmount },
          { method: 'card', amount: cardAmount },
          { method: 'cheque', amount: chequeAmount },
          { method: 'cash', amount: netCashReceived }
        ]
      );
      const reference = `ABN-${saleFolio(operationId.current)}`;

      // Calculate total payment to deduct from client balance
      let totalPaymentAmount = 0;

      // Process each selected sale
      for (const selection of selections) {
        const sale = freshSales!.find((f: any) => f.id === selection.sale_id);
        if (!sale) continue;

        const newAmountPaid = cents(Number(sale.amount_paid || 0) + selection.amount_to_pay);
        const newRemainingBalance = Math.max(0, cents(Number(sale.total || 0) - newAmountPaid));
        const newStatus = newRemainingBalance <= 0.01 ? 'paid' : 'pending';

        const rows = methodRows.filter(r => r.id === sale.id).map(r => ({
          sale_id: sale.id,
          amount: r.amount,
          payment_method: r.method,
          reference,
          date: getMexicoCityDateString(),
          created_by: user?.id
        }));
        const { error: paymentError } = await supabase.from('payments').insert(rows);
        if (paymentError) {
          console.error('Error creating payment:', paymentError);
          throw paymentError;
        }

        // Solo se actualiza si nadie más cambió la venta desde que se leyó.
        const { data: updated, error: updateError } = await supabase
          .from('sales')
          .update({
            amount_paid: newAmountPaid,
            remaining_balance: newRemainingBalance,
            status: newStatus
          })
          .eq('id', sale.id)
          .eq('amount_paid', sale.amount_paid)
          .select('id');

        if (updateError) throw updateError;
        if (!updated?.length) {
          await supabase.from('payments').delete().eq('sale_id', sale.id).eq('reference', reference);
          throw new Error(`La venta #${saleFolio(sale.id)} se cobró en otra caja al mismo tiempo. Revise su saldo.`);
        }

        // Accumulate total payment for client balance update
        totalPaymentAmount += selection.amount_to_pay;
      }

      // Update client balance once with the total amount paid (cumulative)
      if (totalPaymentAmount > 0 && selectedClient?.client_id) {
        // Fetch the latest client balance to ensure accurate update
        const { data: latestClient } = await supabase
          .from('clients')
          .select('balance')
          .eq('id', selectedClient.client_id)
          .single();
        
        if (latestClient) {
          const newClientBalance = Math.max(0, latestClient.balance - totalPaymentAmount);
          await supabase
            .from('clients')
            .update({ balance: newClientBalance })
            .eq('id', selectedClient.client_id);
        }
      }

      // Entrada de efectivo (solo lo que se queda en caja, ya sin el cambio). La
      // descripción dice también con qué más se pagó (vale, transferencia, etc.).
      if (netCashReceived > 0) {
        const otherMethods = [
          ['Vale', tender.valeApplied],
          ['Anticipo', anticipoAmount],
          ['Transferencia', transferAmount],
          ['Tarjeta', cardAmount],
          ['Cheque', chequeAmount],
          ['Descuento', discountAmount]
        ].filter(([, amount]) => Number(amount) > 0.004)
          .map(([label, amount]) => ` + ${label} $${Number(amount).toFixed(2)}`)
          .join('');
        const { error: cashMoveError } = await insertCashIncome({
          monto: netCashReceived,
          cargo: 'Abono a Crédito',
          descripcion: `Abono a crédito de ${selectedClient?.client_name} - Efectivo${otherMethods ? ` $${netCashReceived.toFixed(2)}${otherMethods}` : ''}${tender.change > 0 ? ` (Cambio: $${tender.change.toFixed(2)})` : ''} - ${reference}`,
          usuario: user?.name || 'Sistema',
          numero_caja: 'CAJA-01',
          fecha: getMexicoCityDateString()
        });
        if (cashMoveError) console.error('Error registrando movimiento de caja:', cashMoveError);
      }

      // Totales de la caja abierta de este usuario.
      if (netCashReceived > 0 || transferAmount > 0 || cardAmount > 0) {
        const { data: activeCashRegister } = await supabase
          .from('cash_registers')
          .select('id')
          .eq('user_id', user?.id)
          .eq('status', 'open')
          .order('opened_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (activeCashRegister) {
          try {
            await addToRegister(activeCashRegister.id, { cash: netCashReceived, card: cardAmount, transfer: transferAmount });
          } catch (registerError) {
            console.error('Error updating cash register totals:', registerError);
            alert('El abono se guardó, pero no se sumó a la caja. Avise al administrador antes de hacer el corte.');
          }
        }
      }

      // Anticipos: se agrega la marca de uso sin cambiar el monto original.
      for (const selection of selectedAnticipos) {
        const anticipo = clientAnticipos.find(a => a.id === selection.id);
        if (anticipo && selection.amountToUse > 0) {
          const { data: currentAnticipo } = await supabase
            .from('cash_movements')
            .select('descripcion')
            .eq('id', selection.id)
            .single();
          
          const usageInfo = `|USO:ABONO:${getMexicoCityDateString()}:${selection.amountToUse.toFixed(2)}`;
          await supabase
            .from('cash_movements')
            .update({ descripcion: (currentAnticipo?.descripcion || '') + usageInfo })
            .eq('id', selection.id);
        }
      }

      // Vales: se descuenta solo lo aplicado a la deuda; el resto se queda en el vale.
      let remainingValeNeed = tender.valeApplied;
      for (const valeId of selectedVales) {
        const vale = clientVales.find(v => v.id === valeId);
        if (vale && remainingValeNeed > 0) {
          const usedAmount = Math.min(vale.disponible, remainingValeNeed);
          const newDisponible = Math.max(0, cents(vale.disponible - usedAmount));
          remainingValeNeed = Math.max(0, cents(remainingValeNeed - usedAmount));
          await supabase
            .from('vales_devolucion')
            .update({
              disponible: newDisponible,
              estatus: newDisponible <= 0 ? 'USADO' : 'HABILITADO'
            })
            .eq('id', valeId);
        }
      }

      // Transferencias y cheques entran a la cuenta de banco elegida.
      const transferBank = bankAccounts.find(b => b.id === paymentData.transferencia.cuenta_receptora_id);
      if (transferAmount > 0 && transferBank) {
        await registerBankMovement({
          id: newId(), account: transferBank, tipo: 'deposito', monto: transferAmount,
          concepto: `Abono a crédito de ${selectedClient?.client_name} - Transferencia`, referencia: reference
        });
      }
      const chequeBank = bankAccounts.find(b => b.id === paymentData.cheque.cuenta_receptora_id);
      if (chequeAmount > 0 && chequeBank) {
        await registerBankMovement({
          id: newId(), account: chequeBank, tipo: 'deposito', monto: chequeAmount,
          concepto: `Abono a crédito de ${selectedClient?.client_name} - Cheque ${paymentData.cheque.numero_cuenta_pago}`.trim(), referencia: reference
        });
      }

      // Print receipt
      await printCreditPaymentReceipt();

      alert('Pago procesado exitosamente');
      setShowPaymentModal(false);
      setSelectedVales([]);
      setSelectedAnticipos([]);
      setViewMode('list');
      setSelectedClient(null);
      await fetchCreditSales();
      await fetchClients();
      await fetchAnticipos();
      await fetchVales();

      if (onPaymentProcessed) {
        onPaymentProcessed();
      }

    } catch (err) {
      console.error('Error processing payment:', err);
      alert('Error al procesar el pago: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    } finally {
      processingRef.current = false;
      operationId.current = newId();
      setIsProcessingPayment(false);
    }
  };

  const printCreditPaymentReceipt = async () => {
    const tarjetasTotal = paymentData.tarjetas.reduce((sum, t) => sum + t.importe, 0);
    
    // Get paid sales and remaining sales
    const paidSales = saleSelections.filter(s => s.selected && s.amount_to_pay > 0);
    const unpaidSales = saleSelections.filter(s => !s.selected || s.amount_to_pay === 0);
    const remainingBalance = selectedClient ? Math.max(0, selectedClient.total_debt - totalToPay) : 0;
    
    // Generate reference number
    const refNumber = `ABN-${saleFolio(operationId.current)}`;
    
    // Get bank account names for transfer/cheque
    const transferAccount = paymentData.transferencia.cuenta_receptora_id 
      ? bankAccounts.find(b => b.id === paymentData.transferencia.cuenta_receptora_id)
      : null;
    const chequeAccount = paymentData.cheque.cuenta_receptora_id
      ? bankAccounts.find(b => b.id === paymentData.cheque.cuenta_receptora_id)
      : null;

    // Generate ticket content
    const ticketContent = compactTicket(`
${centerText('COMPROBANTE DE ABONO A CREDITO')}
================================================
Ref: ${refNumber}
Fecha: ${formatDateMX(new Date())}
Hora: ${new Date().toLocaleTimeString('es-MX')}
================================================
CLIENTE: ${selectedClient?.client_name}
================================================

DEUDAS PAGADAS:
FOLIO     ANTERIOR    PAGO     SALDO
------------------------------------
${paidSales.map((sale) => {
  const folio = `#${sale.sale_id.slice(-6).toUpperCase()}`.padEnd(9);
  const anterior = sale.original_balance.toFixed(2).padStart(9);
  const pago = sale.amount_to_pay.toFixed(2).padStart(9);
  const saldo = Math.max(0, sale.original_balance - sale.amount_to_pay).toFixed(2).padStart(8);
  return `${folio} ${anterior} ${pago} ${saldo}`;
}).join('\n')}

------------------------------------------------
TOTAL ABONADO: $${totalToPay.toFixed(2)}
------------------------------------------------

DESGLOSE DE PAGO:
${paymentData.efectivo > 0 ? `  Efectivo: $${paymentData.efectivo.toFixed(2)}` : ''}
${tarjetasTotal > 0 ? `  Tarjeta: $${tarjetasTotal.toFixed(2)}` : ''}
${paymentData.cheque.monto > 0 ? `  Cheque: $${paymentData.cheque.monto.toFixed(2)}
     Banco Emisor: ${paymentData.cheque.banco_emisor || 'N/A'}
     Cta. Pago: ${paymentData.cheque.numero_cuenta_pago || 'N/A'}
     Cta. Receptora: ${chequeAccount ? `${chequeAccount.banco} - ${chequeAccount.numero_cuenta}` : 'N/A'}` : ''}
${paymentData.transferencia.monto > 0 ? `  Transferencia: $${paymentData.transferencia.monto.toFixed(2)}
     Banco Emisor: ${paymentData.transferencia.banco_emisor || 'N/A'}
     Cta. Receptora: ${transferAccount ? `${transferAccount.banco} - ${transferAccount.numero_cuenta}` : 'N/A'}` : ''}
${totalValesSeleccionados > 0 ? `  Vales (${selectedVales.length}): $${totalValesSeleccionados.toFixed(2)}` : ''}
${totalAnticiposSeleccionados > 0 ? `  Anticipos (${selectedAnticipos.length}): $${totalAnticiposSeleccionados.toFixed(2)}` : ''}
${cambio > 0 ? `  Cambio (efectivo): $${cambio.toFixed(2)}` : ''}
${tender.valeRemaining > 0 ? `  Saldo restante del vale: $${tender.valeRemaining.toFixed(2)} (no se entrega en efectivo)` : ''}
${unpaidSales.length > 0 ? `
DEUDAS PENDIENTES:
FOLIO           DEBE
--------------------
${unpaidSales.filter(s => s.original_balance > 0).map((sale) => {
  const folio = `#${sale.sale_id.slice(-6).toUpperCase()}`.padEnd(12);
  const debe = sale.original_balance.toFixed(2).padStart(8);
  return `${folio} ${debe}`;
}).join('\n')}
` : ''}
================================================
SALDO TOTAL PENDIENTE: $${remainingBalance.toFixed(2)}
================================================

Atendio: ${user?.name || 'Usuario POS'}

         SISTEMA ERP DURAN
        ${new Date().toLocaleString('es-MX')}
`.trim());

    // Download as .txt file ending with ffd
    const blob = new Blob([ticketContent + '\n\x0C'], { type: 'text/plain' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const clientNameClean = selectedClient?.client_name.replace(/\s+/g, '_') || 'Cliente';
    const timestamp = Date.now();
    const fileName = `Ticket_Abono_${clientNameClean}_${refNumber}_${timestamp}_ffd.txt`;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    
    // Upload ticket to Supabase Storage for reprint
    try {
      const ticketBlob = new Blob([ticketContent + '\n\x0C'], { type: 'text/plain;charset=utf-8' });
      const { error: uploadError } = await supabase.storage
        .from('Tickets')
        .upload(fileName, ticketBlob, {
          contentType: 'text/plain;charset=utf-8',
          upsert: true
        });
      if (uploadError) {
        console.error('Error uploading abono ticket:', uploadError);
      } else {
        console.log('Abono ticket uploaded to Storage:', fileName);
      }
    } catch (err) {
      console.error('Error uploading abono ticket to storage:', err);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-2xl lg:max-w-6xl max-h-[95vh] overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-2 sm:p-4 border-b border-orange-600">
          <div className="flex items-center justify-between">
            <h2 className="text-white font-bold text-sm sm:text-lg lg:text-xl">
              {viewMode === 'list' && (listTab === 'deuda' ? 'Abonar a Crédito - Clientes con Deuda' : 'Abonar a Crédito - Historial de Ventas a Crédito')}
              {viewMode === 'view_sales' && `Ventas a Crédito - ${selectedClient?.client_name}`}
              {viewMode === 'pay_sales' && `Abonar Deuda - ${selectedClient?.client_name}`}
            </h2>
            <div className="flex items-center space-x-2">
              {viewMode !== 'list' && (
                <button
                  onClick={() => {
                    setViewMode('list');
                    setSelectedClient(null);
                  }}
                  className="text-white bg-white/20 hover:bg-white/30 rounded px-2 py-1 text-sm"
                >
                  ← Volver
                </button>
              )}
              <button
                onClick={onClose}
                className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition flex-shrink-0"
              >
                <X size={16} className="sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
              </button>
            </div>
          </div>
        </div>

        <div className="p-2 sm:p-4 lg:p-6 overflow-y-auto max-h-[calc(95vh-80px)]">
          
          {/* CLIENT LIST VIEW */}
          {viewMode === 'list' && (
            <>
              {/* Pestañas: clientes con deuda / historial de ventas a crédito */}
              <div className="flex gap-2 mb-3 sm:mb-4">
                <button
                  type="button"
                  onClick={() => setListTab('deuda')}
                  className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition ${listTab === 'deuda' ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-gray-700 border-gray-300 hover:bg-orange-50'}`}
                >
                  Clientes con deuda
                </button>
                <button
                  type="button"
                  onClick={() => setListTab('historial')}
                  className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition ${listTab === 'historial' ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-gray-700 border-gray-300 hover:bg-orange-50'}`}
                >
                  Historial (liquidadas y pendientes)
                </button>
              </div>

              {listTab === 'deuda' && (<>
              {/* Summary Cards */}
              <div className="grid grid-cols-3 gap-2 sm:gap-4 mb-4 sm:mb-6">
                <div className="bg-orange-50 border border-orange-200 rounded-lg p-2 sm:p-4 shadow-sm">
                  <div className="flex items-center">
                    <DollarSign className="h-4 w-4 sm:h-6 sm:w-6 text-orange-600 mr-1 sm:mr-2" />
                    <div>
                      <div className="text-sm sm:text-lg lg:text-2xl font-bold text-orange-600">
                        ${totalDebt.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs sm:text-sm text-orange-700">Total por Cobrar</div>
                    </div>
                  </div>
                </div>

                <div className="bg-red-50 border border-red-200 rounded-lg p-2 sm:p-4 shadow-sm">
                  <div className="flex items-center">
                    <AlertCircle className="h-4 w-4 sm:h-6 sm:w-6 text-red-600 mr-1 sm:mr-2" />
                    <div>
                      <div className="text-sm sm:text-lg lg:text-2xl font-bold text-red-600">
                        ${totalOverdue.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs sm:text-sm text-red-700">Deuda Vencida</div>
                    </div>
                  </div>
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 sm:p-4 shadow-sm">
                  <div className="flex items-center">
                    <User className="h-4 w-4 sm:h-6 sm:w-6 text-blue-600 mr-1 sm:mr-2" />
                    <div>
                      <div className="text-sm sm:text-lg lg:text-2xl font-bold text-blue-600">
                        {clientsWithDebt}
                      </div>
                      <div className="text-xs sm:text-sm text-blue-700">Clientes con Deuda</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Search */}
              <div className="mb-4">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                  <input
                    autoComplete="off"
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 w-full"
                    placeholder="Buscar cliente..."
                  />
                </div>
              </div>

              {/* Client List */}
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
                <table className="w-full text-xs sm:text-sm">
                  <thead className="bg-gradient-to-r from-orange-100 to-red-100">
                    <tr>
                      <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Cliente</th>
                      <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Ventas</th>
                      <th className="text-right p-2 sm:p-3 text-gray-700 font-semibold">Deuda Total</th>
                      <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Estado</th>
                      <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Acciones</th>
                    </tr>
                  </thead>
                  <tbody ref={clientsBodyRef}>
                    {loading ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-gray-500">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
                        </td>
                      </tr>
                    ) : filteredClients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-gray-500">
                          No se encontraron clientes con deuda
                        </td>
                      </tr>
                    ) : (
                      filteredClients.map((client, index) => (
                        <tr
                          key={client.client_id}
                          data-client-idx={index}
                          className={`border-b border-gray-200 transition ${index === selectedClientIdx ? 'bg-blue-100 border-blue-300' : index % 2 === 0 ? 'bg-white hover:bg-orange-50' : 'bg-gray-50 hover:bg-orange-50'}`}
                        >
                          <td className="p-2 sm:p-3">
                            <div className="font-medium text-gray-900">{client.client_name}</div>
                            <div className="text-xs text-gray-500">
                              Desde: {formatDateMX(client.oldest_sale_date)}
                            </div>
                          </td>
                          <td className="p-2 sm:p-3 text-center">
                            <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-full text-xs font-medium">
                              {client.sales_count}
                            </span>
                          </td>
                          <td className="p-2 sm:p-3 text-right">
                            <div className="font-bold text-red-600 text-sm sm:text-base">
                              ${client.total_debt.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </div>
                          </td>
                          <td className="p-2 sm:p-3 text-center">
                            {client.max_days_overdue > 0 ? (
                              <span className="bg-red-100 text-red-800 px-2 py-1 rounded-full text-xs font-medium">
                                Vencida ({client.max_days_overdue}d)
                              </span>
                            ) : (
                              <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full text-xs font-medium">
                                Pendiente
                              </span>
                            )}
                          </td>
                          <td className="p-2 sm:p-3">
                            <div className="flex items-center justify-center space-x-2">
                              <button
                                onClick={() => handleOpenViewSales(client)}
                                className="flex items-center px-2 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded text-xs"
                                title="Ver ventas"
                              >
                                <Eye size={12} className="mr-1" />
                                Ver
                              </button>
                              <button
                                onClick={() => handleOpenPayView(client)}
                                className="flex items-center px-2 py-1 bg-green-500 hover:bg-green-600 text-white rounded text-xs"
                                title="Abonar"
                              >
                                <DollarSign size={12} className="mr-1" />
                                Abonar
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              </>)}

              {/* HISTORIAL: ventas a crédito liquidadas y/o pendientes */}
              {listTab === 'historial' && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                      <input
                        autoComplete="off"
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 w-full"
                        placeholder="Buscar cliente o folio..."
                      />
                    </div>
                    <div className="flex rounded-lg border border-gray-300 overflow-hidden text-xs sm:text-sm">
                      {(['liquidadas', 'pendientes', 'todas'] as const).map(option => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setHistoryFilter(option)}
                          className={`px-3 py-2 font-medium transition ${historyFilter === option ? 'bg-orange-500 text-white' : 'bg-white text-gray-700 hover:bg-orange-50'}`}
                        >
                          {option === 'liquidadas' ? 'Liquidadas' : option === 'pendientes' ? 'Pendientes' : 'Todas'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="text-xs sm:text-sm text-gray-600">
                    {historyRows.length} {historyRows.length === 1 ? 'venta' : 'ventas'} · Total ${historyRows.reduce((sum, row) => sum + row.total, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    {historyFilter !== 'liquidadas' && (
                      <> · Saldo pendiente <span className="font-semibold text-red-600">${historyRows.reduce((sum, row) => sum + row.balance, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span></>
                    )}
                  </div>

                  {historyError && (
                    <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-2 text-sm">{historyError}</div>
                  )}

                  <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto shadow">
                    <table className="w-full text-xs sm:text-sm">
                      <thead className="bg-gradient-to-r from-orange-100 to-red-100">
                        <tr>
                          <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Cliente</th>
                          <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Folio</th>
                          <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Fecha venta</th>
                          <th className="text-right p-2 sm:p-3 text-gray-700 font-semibold">Total</th>
                          <th className="text-right p-2 sm:p-3 text-gray-700 font-semibold">Abonado</th>
                          <th className="text-right p-2 sm:p-3 text-gray-700 font-semibold">Saldo</th>
                          <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Estado</th>
                          <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Abonos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loading || (historyLoading && historyFilter !== 'pendientes') ? (
                          <tr>
                            <td colSpan={8} className="p-8 text-center text-gray-500">
                              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
                            </td>
                          </tr>
                        ) : historyRows.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="p-8 text-center text-gray-500">
                              No hay ventas a crédito con ese filtro
                            </td>
                          </tr>
                        ) : (
                          historyRows.map((row, index) => (
                            <Fragment key={row.id}>
                              <tr className={`border-b border-gray-200 ${index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}`}>
                                <td className="p-2 sm:p-3 font-medium text-gray-900">{row.client_name}</td>
                                <td className="p-2 sm:p-3 font-mono text-orange-600">#{row.id.slice(-6).toUpperCase()}</td>
                                <td className="p-2 sm:p-3 text-gray-700">{formatDateMX(row.date)}</td>
                                <td className="p-2 sm:p-3 text-right font-mono">${row.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                <td className="p-2 sm:p-3 text-right font-mono text-green-600">${row.amount_paid.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                <td className={`p-2 sm:p-3 text-right font-mono font-bold ${row.balance > 0 ? 'text-red-600' : 'text-gray-400'}`}>${row.balance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                <td className="p-2 sm:p-3 text-center">
                                  {row.state === 'liquidada' ? (
                                    <div>
                                      <span className="bg-green-100 text-green-800 px-2 py-1 rounded-full text-xs font-medium">Liquidada</span>
                                      {row.settled_at && (
                                        <div className="text-[10px] sm:text-xs text-gray-500 mt-1">el {formatDateMX(row.settled_at)}</div>
                                      )}
                                    </div>
                                  ) : row.state === 'parcial' ? (
                                    <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-full text-xs font-medium">Parcial</span>
                                  ) : (
                                    <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full text-xs font-medium">Pendiente</span>
                                  )}
                                </td>
                                <td className="p-2 sm:p-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedHistoryId(prev => prev === row.id ? null : row.id)}
                                    className="inline-flex items-center px-2 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded text-xs"
                                    title="Ver pagos de esta venta"
                                  >
                                    <Eye size={12} className="mr-1" />
                                    {row.payments.length}
                                  </button>
                                </td>
                              </tr>
                              {expandedHistoryId === row.id && (
                                <tr className="border-b border-orange-200">
                                  <td colSpan={8} className="px-3 sm:px-6 py-2 bg-orange-50">
                                    {row.payments.length === 0 ? (
                                      <p className="text-sm text-gray-500 italic">Todavía no tiene abonos.</p>
                                    ) : (
                                      <table className="w-full text-xs sm:text-sm">
                                        <thead>
                                          <tr className="text-xs text-gray-500 uppercase border-b border-orange-200">
                                            <th className="text-left pb-1 pr-3">Fecha</th>
                                            <th className="text-left pb-1 pr-3">Forma de pago</th>
                                            <th className="text-left pb-1 pr-3">Referencia</th>
                                            <th className="text-right pb-1">Monto</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {[...row.payments]
                                            .sort((a, b) => new Date(a.created_at || a.date || 0).getTime() - new Date(b.created_at || b.date || 0).getTime())
                                            .map((payment, paymentIndex) => (
                                              <tr key={payment.id || paymentIndex} className="border-b border-orange-100 last:border-0">
                                                <td className="py-1 pr-3 text-gray-700">{formatDateMX(payment.created_at || payment.date)}</td>
                                                <td className="py-1 pr-3 text-gray-700">{paymentMethodLabel(payment.payment_method)}</td>
                                                <td className="py-1 pr-3 font-mono text-gray-600">{payment.reference || '—'}</td>
                                                <td className="py-1 text-right font-semibold text-gray-900">${(Number(payment.amount) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                              </tr>
                                            ))}
                                        </tbody>
                                      </table>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {/* VIEW SALES */}
          {viewMode === 'view_sales' && selectedClient && (
            <div className="space-y-4">
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-bold text-lg text-gray-900">{selectedClient.client_name}</div>
                    <div className="text-sm text-gray-600">{selectedClient.sales_count} ventas a crédito</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-red-600">
                      ${selectedClient.total_debt.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-sm text-gray-600">Deuda Total</div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="text-left p-3 text-gray-700 font-semibold">Folio</th>
                      <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Total Venta</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Abonado</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Saldo</th>
                      <th className="text-center p-3 text-gray-700 font-semibold">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedClient.sales.map((sale, index) => (
                      <tr key={sale.id} className={`border-b ${index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}`}>
                        <td className="p-3 font-mono text-orange-600">#{sale.id.slice(-6).toUpperCase()}</td>
                        <td className="p-3 text-gray-700">
                          <div>{formatDateMX(sale.date)}</div>
                          {sale.created_at && (
                            <div className="text-xs text-gray-400">{new Date(sale.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })}</div>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono">${sale.original_total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                        <td className="p-3 text-right font-mono text-green-600">${sale.amount_paid.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                        <td className="p-3 text-right font-mono font-bold text-red-600">${sale.balance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                        <td className="p-3 text-center">
                          {sale.days_overdue > 0 ? (
                            <span className="bg-red-100 text-red-800 px-2 py-1 rounded-full text-xs">Vencida</span>
                          ) : sale.amount_paid > 0 ? (
                            <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-full text-xs">Parcial</span>
                          ) : (
                            <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full text-xs">Pendiente</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <button
                  onClick={() => handleOpenPayView(selectedClient)}
                  className="px-6 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg font-medium flex items-center"
                >
                  <DollarSign size={18} className="mr-2" />
                  Abonar a este Cliente
                </button>
              </div>
            </div>
          )}

          {/* PAY SALES VIEW */}
          {viewMode === 'pay_sales' && selectedClient && (
            <div className="space-y-4">
              {/* Client Header */}
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-bold text-lg text-gray-900">{selectedClient.client_name}</div>
                    <div className="text-sm text-gray-600">Seleccione las ventas a pagar</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-green-600">
                      ${totalToPay.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-sm text-gray-600">Total a Pagar</div>
                  </div>
                </div>
              </div>

              {/* Pay by Amount Option */}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <label className="flex items-center">
                    <input
                      autoComplete="off"
                      type="checkbox"
                      checked={payByAmountMode}
                      onChange={(e) => {
                        setPayByAmountMode(e.target.checked);
                        if (!e.target.checked) {
                          setSaleSelections(prev => prev.map(s => ({
                            ...s,
                            selected: true,
                            amount_to_pay: s.original_balance
                          })));
                        }
                      }}
                      className="mr-2 h-4 w-4"
                    />
                    <span className="font-medium text-blue-800">Pagar a Monto Específico</span>
                  </label>
                  {payByAmountMode && (
                    <div className="flex items-center space-x-2">
                      <span className="text-blue-700">$</span>
                      <input
                        autoComplete="off"
                        type="number"
                        value={payByAmountValue}
                        onChange={(e) => handlePayByAmount(parseFloat(e.target.value) || 0)}
                        className="w-32 px-2 py-1 border border-blue-300 rounded focus:ring-2 focus:ring-blue-500"
                        placeholder="0.00"
                        min="0"
                        max={selectedClient.total_debt}
                      />
                    </div>
                  )}
                </div>
                {payByAmountMode && (
                  <p className="text-xs text-blue-600 mt-2">
                    El monto se distribuirá automáticamente desde la venta más antigua
                  </p>
                )}
              </div>

              {/* Sales Selection Table */}
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="p-3 w-10">
                        <input
                          autoComplete="off"
                          type="checkbox"
                          checked={saleSelections.every(s => s.selected)}
                          onChange={(e) => {
                            setSaleSelections(prev => prev.map(s => ({
                              ...s,
                              selected: e.target.checked,
                              amount_to_pay: e.target.checked ? s.original_balance : 0
                            })));
                            setPayByAmountMode(false);
                          }}
                          className="h-4 w-4"
                        />
                      </th>
                      <th className="text-left p-3 text-gray-700 font-semibold">Folio</th>
                      <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Saldo</th>
                      <th className="text-right p-3 text-gray-700 font-semibold">Monto a Pagar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedClient.sales
                      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
                      .map((sale, index) => {
                        const selection = saleSelections.find(s => s.sale_id === sale.id);
                        if (!selection) return null;
                        
                        return (
                          <tr key={sale.id} className={`border-b ${index % 2 === 0 ? 'bg-white' : 'bg-gray-50'} ${selection.selected ? 'bg-green-50' : ''}`}>
                            <td className="p-3">
                              <input
                                autoComplete="off"
                                type="checkbox"
                                checked={selection.selected}
                                onChange={() => toggleSaleSelection(sale.id)}
                                className="h-4 w-4"
                                disabled={payByAmountMode}
                              />
                            </td>
                            <td className="p-3 font-mono text-orange-600">#{sale.id.slice(-6).toUpperCase()}</td>
                            <td className="p-3 text-gray-700">
                              <div>{formatDateMX(sale.date)}</div>
                              {sale.created_at && (
                                <div className="text-xs text-gray-400">{new Date(sale.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })}</div>
                              )}
                            </td>
                            <td className="p-3 text-right font-mono text-red-600">${selection.original_balance.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right">
                              <input
                                autoComplete="off"
                                type="number"
                                value={selection.amount_to_pay}
                                onChange={(e) => updateSaleAmount(sale.id, parseFloat(e.target.value) || 0)}
                                className="w-28 px-2 py-1 border border-gray-300 rounded text-right font-mono focus:ring-2 focus:ring-green-500"
                                min="0"
                                max={selection.original_balance}
                                disabled={payByAmountMode}
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {/* Total and Pay Button */}
              <div className="flex justify-between items-center bg-gray-100 rounded-lg p-4">
                <div>
                  <span className="text-gray-600">Deuda Total: </span>
                  <span className="font-bold text-red-600">${selectedClient.total_debt.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex items-center space-x-4">
                  <div>
                    <span className="text-gray-600">Total a Pagar: </span>
                    <span className="font-bold text-green-600 text-xl">${totalToPay.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <button
                    onClick={handleOpenPaymentModal}
                    disabled={totalToPay <= 0}
                    className="px-6 py-2 bg-green-500 hover:bg-green-600 disabled:bg-gray-400 text-white rounded-lg font-medium flex items-center"
                  >
                    <DollarSign size={18} className="mr-2" />
                    Proceder a Pagar
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PAYMENT MODAL */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden">
            {/* Payment Modal Header */}
            <div className="bg-gradient-to-r from-green-500 to-green-600 p-4">
              <div className="flex justify-between items-center">
                <h3 className="text-white font-bold text-lg">Cobrar Abono</h3>
                <button onClick={() => setShowPaymentModal(false)} className="text-white hover:bg-white/20 rounded-full p-1">
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto max-h-[calc(90vh-200px)]">
              {/* Total Display */}
              <div className="text-right mb-4">
                <span className="text-gray-600">TOTAL A PAGAR:</span>
                <span className="ml-2 text-2xl font-bold text-gray-900">${totalToPay.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
              </div>

              <div className="space-y-4">
                {/* EFECTIVO */}
                <div className="flex items-center justify-between bg-gray-50 p-3 rounded-lg">
                  <label className="font-medium text-gray-700 w-32">EFECTIVO</label>
                  <input
                    autoComplete="off"
                    type="number"
                    value={paymentData.efectivo || ''}
                    onChange={(e) => setPaymentData(prev => ({ ...prev, efectivo: parseFloat(e.target.value) || 0 }))}
                    className="w-32 px-2 py-1 border border-gray-300 rounded text-right"
                    placeholder="0.00"
                  />
                  <span className="text-xs text-green-600 w-24 text-right">Afecta caja</span>
                </div>

                {/* TARJETA */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-medium text-gray-700">TARJETA</label>
                    <button
                      onClick={addCardPayment}
                      className="text-xs bg-blue-500 hover:bg-blue-600 text-white px-2 py-1 rounded"
                    >
                      + Tarjeta
                    </button>
                  </div>
                  {paymentData.tarjetas.length > 0 && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-4 gap-2 text-xs text-gray-600 font-medium">
                        <span>Importe</span>
                        <span>Tipo</span>
                        <span>Terminal</span>
                        <span></span>
                      </div>
                      {paymentData.tarjetas.map((tarjeta, index) => (
                        <div key={index} className="grid grid-cols-4 gap-2">
                          <input
                            autoComplete="off"
                            type="number"
                            value={tarjeta.importe || ''}
                            onChange={(e) => updateCardPayment(index, 'importe', parseFloat(e.target.value) || 0)}
                            className="px-2 py-1 border border-gray-300 rounded text-right text-sm"
                            placeholder="0.00"
                          />
                          <select
                            value={tarjeta.tipo}
                            onChange={(e) => updateCardPayment(index, 'tipo', e.target.value)}
                            className="px-2 py-1 border border-gray-300 rounded text-sm"
                          >
                            <option value="debito">Débito</option>
                            <option value="credito">Crédito</option>
                          </select>
                          <input
                            autoComplete="off"
                            type="text"
                            value={tarjeta.terminal}
                            onChange={(e) => updateCardPayment(index, 'terminal', e.target.value)}
                            className="px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Terminal"
                          />
                          <button
                            onClick={() => removeCardPayment(index)}
                            className="text-red-500 hover:text-red-700"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="text-right mt-1">
                    <span className="text-sm font-medium">Total: ${paymentData.tarjetas.reduce((s, t) => s + t.importe, 0).toFixed(2)}</span>
                  </div>
                </div>

                {/* CHEQUE */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <label className="font-medium text-gray-700 block mb-2">CHEQUE</label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-xs text-gray-500">Monto</span>
                      <input
                        autoComplete="off"
                        type="number"
                        value={paymentData.cheque.monto || ''}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, monto: parseFloat(e.target.value) || 0 }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-right"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">Banco Emisor</span>
                      <input
                        autoComplete="off"
                        type="text"
                        value={paymentData.cheque.banco_emisor}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, banco_emisor: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded"
                        placeholder="Ej: BBVA"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">No. Cuenta Pago</span>
                      <input
                        autoComplete="off"
                        type="text"
                        value={paymentData.cheque.numero_cuenta_pago}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, numero_cuenta_pago: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded"
                        placeholder="Número del cheque"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">Cuenta Receptora</span>
                      <select
                        value={paymentData.cheque.cuenta_receptora_id}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, cuenta_receptora_id: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded"
                      >
                        <option value="">Elija cuenta</option>
                        {bankAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.banco} - {acc.numero_cuenta}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <span className="text-xs text-blue-600">No afecta efectivo en caja</span>
                </div>

                {/* TRANSFERENCIA */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <label className="font-medium text-gray-700 block mb-2">TRANSFERENCIA</label>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <span className="text-xs text-gray-500">Monto</span>
                      <input
                        autoComplete="off"
                        type="number"
                        value={paymentData.transferencia.monto || ''}
                        onChange={(e) => {
                          const val = Math.min(parseFloat(e.target.value) || 0, totalToPay);
                          setPaymentData(prev => ({
                            ...prev,
                            transferencia: { ...prev.transferencia, monto: val }
                          }));
                        }}
                        max={totalToPay}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-right"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">Banco Emisor</span>
                      <select
                        value={paymentData.transferencia.banco_emisor}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          transferencia: { ...prev.transferencia, banco_emisor: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded"
                      >
                        <option value="">Seleccione banco</option>
                        <option value="Banamex">Banamex</option>
                        <option value="Banregio">Banregio</option>
                        <option value="Banco Azteca">Banco Azteca</option>
                        <option value="BBVA">BBVA</option>
                        <option value="Banbajío">Banbajío</option>
                        <option value="HSBC">HSBC</option>
                        <option value="Santander">Santander</option>
                        <option value="Scotiabank">Scotiabank</option>
                        <option value="Otros">Otros</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">Cuenta Receptora</span>
                      <select
                        value={paymentData.transferencia.cuenta_receptora_id}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          transferencia: { ...prev.transferencia, cuenta_receptora_id: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded"
                      >
                        <option value="">Elija cuenta</option>
                        {bankAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.banco} - {acc.numero_cuenta}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <span className="text-xs text-blue-600">No afecta efectivo en caja</span>
                </div>

                {/* VALE DE DEVOLUCIÓN - Multiple Selection */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <label className="font-medium text-gray-700 block mb-2">
                    VALE DE DEVOLUCIÓN
                    {totalValesSeleccionados > 0 && (
                      <span className="ml-2 text-green-600 font-bold">${totalValesSeleccionados.toFixed(2)}</span>
                    )}
                  </label>
                  {clientVales.length > 0 ? (
                    <div className="max-h-32 overflow-y-auto border border-gray-200 rounded bg-white p-2">
                      {clientVales.map(vale => (
                        <label key={vale.id} className="flex items-center gap-2 p-1 hover:bg-gray-50 cursor-pointer">
                          <input
                            autoComplete="off"
                            type="checkbox"
                            checked={selectedVales.includes(vale.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedVales(prev => [...prev, vale.id]);
                              } else {
                                setSelectedVales(prev => prev.filter(id => id !== vale.id));
                              }
                            }}
                            className="w-4 h-4 text-green-600 rounded"
                          />
                          <span className="text-sm">
                            {vale.folio} - <span className="font-mono font-bold text-green-600">${vale.disponible.toFixed(2)}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-gray-500 italic p-2">Este cliente no tiene vales disponibles</div>
                  )}
                  <span className="text-xs text-blue-600">No afecta efectivo en caja</span>
                </div>

                {/* ANTICIPO - Multiple Selection with Amount */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <label className="font-medium text-gray-700 block mb-2">
                    ANTICIPO
                    {totalAnticiposSeleccionados > 0 && (
                      <span className="ml-2 text-green-600 font-bold">${totalAnticiposSeleccionados.toFixed(2)}</span>
                    )}
                  </label>
                  {clientAnticipos.length > 0 ? (
                    <div className="max-h-48 overflow-y-auto border border-gray-200 rounded bg-white p-2 space-y-2">
                      {clientAnticipos.map(ant => {
                        const isSelected = selectedAnticipos.some(s => s.id === ant.id);
                        const selectedData = selectedAnticipos.find(s => s.id === ant.id);
                        return (
                          <div key={ant.id} className={`p-2 rounded ${isSelected ? 'bg-green-50 border border-green-200' : 'hover:bg-gray-50'}`}>
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                autoComplete="off"
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAnticipos(prev => [...prev, { id: ant.id, amountToUse: Math.min(ant.remaining_amount, totalToPay) }]);
                                  } else {
                                    setSelectedAnticipos(prev => prev.filter(s => s.id !== ant.id));
                                  }
                                }}
                                className="w-4 h-4 text-green-600 rounded"
                              />
                              <span className="text-sm flex-1">
                                {ant.ticket_number} - <span className="font-mono font-bold text-green-600">Disponible: ${ant.remaining_amount.toFixed(2)}</span>
                              </span>
                            </label>
                            {isSelected && (
                              <div className="mt-2 ml-6 flex items-center gap-2">
                                <span className="text-xs text-gray-600">Usar:</span>
                                <input
                                  autoComplete="off"
                                  type="number"
                                  min="0"
                                  max={Math.min(ant.remaining_amount, totalToPay)}
                                  step="0.01"
                                  value={selectedData?.amountToUse || 0}
                                  onChange={(e) => {
                                    const value = Math.min(parseFloat(e.target.value) || 0, Math.min(ant.remaining_amount, totalToPay));
                                    setSelectedAnticipos(prev => prev.map(s => 
                                      s.id === ant.id ? { ...s, amountToUse: value } : s
                                    ));
                                  }}
                                  className="w-24 px-2 py-1 border rounded text-sm text-right font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAnticipos(prev => prev.map(s => 
                                      s.id === ant.id ? { ...s, amountToUse: Math.min(ant.remaining_amount, totalToPay) } : s
                                    ));
                                  }}
                                  className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded hover:bg-green-200"
                                >
                                  Usar todo
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-sm text-gray-500 italic p-2">Este cliente no tiene anticipos disponibles</div>
                  )}
                  <span className="text-xs text-blue-600">No afecta efectivo en caja</span>
                </div>

              </div>
            </div>

            {/* Payment Modal Footer */}
            <div className="border-t bg-gray-100 p-4">
              <div className="flex justify-between items-center mb-4">
                <div className="text-lg">
                  <span className="text-gray-600">POR PAGAR:</span>
                  <span className={`ml-2 font-bold ${porPagar > 0 ? 'text-red-600' : 'text-green-600'}`}>
                    ${porPagar.toFixed(2)}
                  </span>
                </div>
                {tender.valeRemaining > 0 && (
                  <div className="text-lg">
                    <span className="text-gray-600">SALDO RESTANTE DEL VALE:</span>
                    <span className="ml-2 font-bold text-blue-600">${tender.valeRemaining.toFixed(2)}</span>
                  </div>
                )}
                <div className="text-lg">
                  <span className="text-gray-600">CAMBIO (EFECTIVO):</span>
                  <span className="ml-2 font-bold text-green-600">${cambio.toFixed(2)}</span>
                </div>
              </div>
              <div className="flex justify-end space-x-3">
                <button
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleProcessPayment}
                  disabled={porPagar > 0 || isProcessingPayment}
                  className="px-6 py-2 bg-green-500 hover:bg-green-600 disabled:bg-gray-400 text-white rounded-lg font-medium"
                >
                  {isProcessingPayment ? 'Procesando...' : 'Aceptar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
