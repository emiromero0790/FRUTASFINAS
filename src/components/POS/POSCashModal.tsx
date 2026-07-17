import React, { useState } from 'react';
import { useEffect } from 'react';
import { X, DollarSign, Calculator, TrendingUp, Clock, Gift } from 'lucide-react';
import { CashRegister } from '../../types/pos';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX } from '../../utils/timezone';

interface Anticipo {
  id: string;
  client_name: string;
  amount: number;
  date: string;
}

interface POSCashModalProps {
  cashRegister: CashRegister | null;
  onClose: () => void;
  onOpenRegister: (amount: number) => Promise<CashRegister>;
  onCloseRegister: (amount: number) => Promise<CashRegister>;
}

export function POSCashModal({ cashRegister, onClose, onOpenRegister, onCloseRegister }: POSCashModalProps) {
  const { user } = useAuth();
  const [openingAmount, setOpeningAmount] = useState('');
  const [closingAmount, setClosingAmount] = useState(0);
  const [isOpening, setIsOpening] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [totalSales, setTotalSales] = useState(0);
  const [loadingSales, setLoadingSales] = useState(false);
  const [totalCashMovements, setTotalCashMovements] = useState(0);
  const [anticipos, setAnticipos] = useState<Anticipo[]>([]);
  const [totalAnticipos, setTotalAnticipos] = useState(0);
  const [totalCreditPayments, setTotalCreditPayments] = useState(0);
  const [totalCashAbonos, setTotalCashAbonos] = useState(0);
  const [freshTotalCash, setFreshTotalCash] = useState(0);
  const [deletedSalesTotal, setDeletedSalesTotal] = useState(0);
  const [deletedCashTotal, setDeletedCashTotal] = useState(0);
  const [salesByCash, setSalesByCash] = useState(0);
  const [salesByCard, setSalesByCard] = useState(0);
  const [salesByTransfer, setSalesByTransfer] = useState(0);
  const [salesByCredit, setSalesByCredit] = useState(0);
  const [salesByCheque, setSalesByCheque] = useState(0);
  const [salesByUnknown, setSalesByUnknown] = useState(0);

  // Fetch sales and cash movements data when cash register is available
  useEffect(() => {
    if (cashRegister) {
      fetchSalesForCashRegister();
      fetchCashMovementsForRegister();
      fetchAnticiposForRegister();
      fetchSalesByPaymentMethod();
    }
  }, [cashRegister]);

  // Fetch sales breakdown by payment method.
  // Strategy: read total_cash / total_card / total_transfer directly from cash_registers
  // (these are kept up-to-date by updateCashRegisterTotals on every payment, including
  // the correct split for mixed payments).  Only cheques need a separate payments query
  // because there is no total_cheque column.  Credit = remainder after subtracting the
  // known methods.  Abonos are identified via the payments table (payments in this
  // time window whose sale_id is NOT one of the session's own sales).
  const fetchSalesByPaymentMethod = async () => {
    if (!cashRegister || !user) return;

    try {
      // 1. Read GROSS per-method totals from cash_registers (never decremented by deletions)
      const { data: freshReg } = await supabase
        .from('cash_registers')
        .select('total_cash, total_card, total_transfer, total_sales')
        .eq('id', cashRegister.id)
        .single();

      const cashFromReg     = Number(freshReg?.total_cash     || 0);
      const cardFromReg     = Number(freshReg?.total_card     || 0);
      const transferFromReg = Number(freshReg?.total_transfer || 0);
      const totalSalesReg   = Number(freshReg?.total_sales    || 0);

      console.log('📊 Bruto desde cash_registers:', { cash: cashFromReg, card: cardFromReg, transfer: transferFromReg, totalSales: totalSalesReg });

      // 2. Read deleted sales for this register — used to compute NET amounts per method
      const { data: deletedForReg } = await supabase
        .from('deleted_sales')
        .select('total, payment_method')
        .eq('caja_id', cashRegister.id);

      let deletedCashAmt = 0, deletedCardAmt = 0, deletedTransferAmt = 0, totalDeletedAmt = 0;
      for (const d of deletedForReg || []) {
        const amt = Number(d.total || 0);
        totalDeletedAmt += amt;
        const pm = (d.payment_method || '').toLowerCase();
        if (pm === 'cash')     deletedCashAmt     += amt;
        else if (pm === 'card')     deletedCardAmt     += amt;
        else if (pm === 'transfer') deletedTransferAmt += amt;
        // 'mixed', null → reduce total but cash/card/transfer handled individually below
      }

      // NET amounts per method (deleted amounts subtracted)
      const netCash     = Math.max(0, cashFromReg     - deletedCashAmt);
      const netCard     = Math.max(0, cardFromReg     - deletedCardAmt);
      const netTransfer = Math.max(0, transferFromReg - deletedTransferAmt);
      const netTotalSales = Math.max(0, totalSalesReg - totalDeletedAmt);

      console.log('📊 Neto online (después de eliminadas):', { cash: netCash, card: netCard, transfer: netTransfer, total: netTotalSales });

      // 3. Get session sale IDs — caja_id-based (online) + offline-synced (caja_id IS NULL)
      let sessionSaleIds: string[] = [];

      const { data: cajaSales } = await supabase
        .from('sales')
        .select('id')
        .eq('caja_id', cashRegister.id)
        .neq('status', 'deleted');

      if (cajaSales && cajaSales.length > 0) {
        sessionSaleIds = cajaSales.map(s => s.id);
      } else {
        let fallbackQ = supabase
          .from('sales')
          .select('id')
          .eq('created_by', user.id)
          .gte('created_at', cashRegister.opened_at)
          .neq('status', 'deleted');
        if (cashRegister.closed_at) fallbackQ = fallbackQ.lte('created_at', cashRegister.closed_at);
        const { data: fbSales } = await fallbackQ;
        sessionSaleIds = (fbSales || []).map(s => s.id);
      }

      // 3b. Also fetch offline-synced sales (caja_id IS NULL) for this user in the session window.
      //     These were created offline and synced via RPC — they never update cash_registers.
      let offlineQ = supabase
        .from('sales')
        .select('id, total, status, payment_method, remaining_balance')
        .is('caja_id', null)
        .eq('created_by', user.id)
        .gte('created_at', cashRegister.opened_at)
        .neq('status', 'deleted');
      if (cashRegister.closed_at) offlineQ = offlineQ.lte('created_at', cashRegister.closed_at);
      const { data: offlineSynced } = await offlineQ;

      // Add offline IDs to sessionSaleIds (for cheque query)
      const offlineSaleIds = (offlineSynced || []).map(s => s.id);
      const allSessionSaleIds = [...sessionSaleIds, ...offlineSaleIds];

      // Compute offline totals by method
      const offlineTotalSales = (offlineSynced || []).reduce((s, sale) => s + Number(sale.total || 0), 0);
      const offlineCashAmt    = (offlineSynced || []).filter(s => s.payment_method === 'cash').reduce((s, sale) => s + Number(sale.total || 0), 0);
      const offlineCardAmt    = (offlineSynced || []).filter(s => s.payment_method === 'card').reduce((s, sale) => s + Number(sale.total || 0), 0);
      const offlineTransferAmt= (offlineSynced || []).filter(s => s.payment_method === 'transfer').reduce((s, sale) => s + Number(sale.total || 0), 0);
      // Offline credit = pending sales with remaining_balance > 0
      const offlineCreditAmt  = (offlineSynced || [])
        .filter(s => s.status === 'pending' && Number(s.remaining_balance || 0) > 0)
        .reduce((s, sale) => s + Number(sale.total || 0), 0);

      console.log('📊 Ventas offline sincronizadas:', { total: offlineTotalSales, cash: offlineCashAmt, card: offlineCardAmt, transfer: offlineTransferAmt, credit: offlineCreditAmt });

      // Effective NET totals = online (cash_registers) + offline (direct query)
      // cash_registers only tracks online sales; offline-synced never update cash_registers
      const effectiveNetCash     = netCash     + offlineCashAmt;
      const effectiveNetCard     = netCard     + offlineCardAmt;
      const effectiveNetTransfer = netTransfer + offlineTransferAmt;
      const effectiveNetTotal    = netTotalSales + offlineTotalSales;

      setSalesByCash(effectiveNetCash);
      setSalesByCard(effectiveNetCard);
      setSalesByTransfer(effectiveNetTransfer);
      setSalesByUnknown(0);

      // 4. Cheques — not tracked in cash_registers, query payments table (all session IDs)
      let chequeTotal = 0;
      if (allSessionSaleIds.length > 0) {
        const { data: chequePayments } = await supabase
          .from('payments')
          .select('amount')
          .in('sale_id', allSessionSaleIds)
          .eq('payment_method', 'cheque');
        chequeTotal = (chequePayments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
      }
      setSalesByCheque(chequeTotal);

      // 5. Credit = online credit (remainder from cash_registers) + offline credit (direct query)
      const onlineCreditTotal = Math.max(0, netTotalSales - netCash - netCard - netTransfer - chequeTotal);
      const creditTotal = onlineCreditTotal + offlineCreditAmt;
      setSalesByCredit(creditTotal);

      console.log('📊 Desglose final — cheque:', chequeTotal, 'crédito online:', onlineCreditTotal, 'crédito offline:', offlineCreditAmt, 'total crédito:', creditTotal);

      // 6. Abonos a crédito = payments made by this user in this time window
      //    whose sale_id does NOT belong to this session's own sales.
      const sessionSaleSet = new Set(allSessionSaleIds);

      let abonoQuery = supabase
        .from('payments')
        .select('sale_id, amount, payment_method, created_at')
        .eq('created_by', user.id)
        .gte('created_at', cashRegister.opened_at);
      if (cashRegister.closed_at) abonoQuery = abonoQuery.lte('created_at', cashRegister.closed_at);

      const { data: allPayments } = await abonoQuery;
      const abonoPayments = (allPayments || []).filter(p => !sessionSaleSet.has(p.sale_id));

      const totalAbonos = abonoPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const cashAbonos  = abonoPayments
        .filter(p => (p.payment_method || '').toLowerCase() === 'cash')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      setTotalCreditPayments(totalAbonos);
      setTotalCashAbonos(cashAbonos);
      console.log('💳 Abonos crédito — total:', totalAbonos, 'efectivo:', cashAbonos);

    } catch (err) {
      console.error('Error en fetchSalesByPaymentMethod:', err);
    }
  };

  const fetchAnticiposForRegister = async () => {
    if (!cashRegister) return;
    
    try {
      // Fetch anticipos and vale+cash payments (both are cash income)
      let query = supabase
        .from('cash_movements')
        .select('id, monto, descripcion, cargo, created_at')
        .in('cargo', ['Anticipo de Cliente', 'Pago Vale + Efectivo'])
        .gte('created_at', cashRegister.opened_at);

      if (cashRegister.closed_at) {
        query = query.lte('created_at', cashRegister.closed_at);
      }

      const { data, error } = await query;
      
      if (error) throw error;
      
      const anticiposList = (data || []).map(item => {
        const clientName = item.descripcion?.split(' - ')[0] || 'Cliente';
        return {
          id: item.id,
          client_name: clientName,
          amount: Math.abs(item.monto || 0),
          date: item.created_at,
          type: item.cargo
        };
      });
      
      setAnticipos(anticiposList);
      const total = anticiposList.reduce((sum, a) => sum + a.amount, 0);
      setTotalAnticipos(total);
      console.log('💰 Total anticipos + vale cash:', total);
    } catch (err) {
      console.error('Error fetching anticipos:', err);
      setAnticipos([]);
      setTotalAnticipos(0);
    }
  };

  const fetchCashMovementsForRegister = async () => {
    if (!cashRegister) return;
    
    try {
      const cashRegisterId = `CAJA-${cashRegister.id.toString().padStart(2, '0')}`;
      
      const { data, error } = await supabase
        .from('cash_movements')
        .select('monto')
        .eq('numero_caja', cashRegisterId)
        .neq('estatus', false);
      
      if (error) throw error;
      
      const total = (data || []).reduce((sum, mov) => sum + Number(mov.monto), 0);
      setTotalCashMovements(total);
      console.log('💸 Total cash movements for register:', total);
    } catch (err) {
      console.error('Error fetching cash movements:', err);
      setTotalCashMovements(0);
    }
  };

  const fetchSalesForCashRegister = async () => {
    if (!cashRegister || !user) return;
    
    setLoadingSales(true);
    try {
      // 1. Fetch fresh cash register totals
      const { data: freshRegister } = await supabase
        .from('cash_registers')
        .select('total_cash, total_sales')
        .eq('id', cashRegister.id)
        .single();
      
      const freshTotalCashValue = freshRegister?.total_cash || 0;
      const cashRegisterSalesTotal = Number(freshRegister?.total_sales || 0);
      setFreshTotalCash(freshTotalCashValue);

      // 2. Fetch ALL deleted/edited sales for THIS cash register (filtered by caja_id).
      //    This is the reliable key — no UUID mismatch possible.
      let deletedQuery = supabase
        .from('deleted_sales')
        .select('total, payment_method, original_sale_id')
        .eq('caja_id', cashRegister.id);
      const { data: deletedData } = await deletedQuery;
      const allDeleted = deletedData || [];

      // 3. Total Ventas = gross total_sales − ALL deleted (any payment method)
      const totalDeletedAmount = allDeleted.reduce((sum, s) => sum + Number(s.total || 0), 0);

      let displayTotalSales: number;
      if (cashRegisterSalesTotal > 0) {
        // total_sales is incremented per sale, never decremented → subtract deletions manually
        displayTotalSales = cashRegisterSalesTotal - totalDeletedAmount;
      } else {
        // Fallback for legacy registers (total_sales = 0): query active sales table
        let salesQuery = supabase
          .from('sales')
          .select('total')
          .eq('created_by', user.id)
          .gte('created_at', cashRegister.opened_at);
        if (cashRegister.closed_at) {
          salesQuery = salesQuery.lte('created_at', cashRegister.closed_at);
        }
        const { data: salesData } = await salesQuery;
        displayTotalSales = (salesData || []).reduce((sum, s) => sum + Number(s.total || 0), 0);
      }

      // 3b. Add offline-synced sales (caja_id IS NULL) — these never touch cash_registers.
      //     This ensures Total de Ventas includes sales made while offline and later synced.
      let offlineTotalQ = supabase
        .from('sales')
        .select('total')
        .is('caja_id', null)
        .eq('created_by', user.id)
        .gte('created_at', cashRegister.opened_at)
        .neq('status', 'deleted');
      if (cashRegister.closed_at) offlineTotalQ = offlineTotalQ.lte('created_at', cashRegister.closed_at);
      const { data: offlineSalesForTotal } = await offlineTotalQ;
      const offlineTotalAmount = (offlineSalesForTotal || []).reduce((sum, s) => sum + Number(s.total || 0), 0);
      displayTotalSales += offlineTotalAmount;

      // 4. Efectivo Esperado: only subtract the CASH portion of deleted sales.
      //    - payment_method = 'cash'  → subtract full total
      //    - payment_method = 'mixed' → parse ticket for EFECTIVO line; subtract only that amount
      //    - any other method         → do NOT subtract from expected cash
      let deletedCash = 0;
      for (const s of allDeleted) {
        const amount = Number(s.total || 0);
        if (s.payment_method === 'cash') {
          deletedCash += amount;
        } else if (s.payment_method === 'mixed') {
          // First try to read individual payment records (new format stores cash/transfer separately)
          try {
            const { data: mixedPayments } = await supabase
              .from('payments')
              .select('amount, payment_method')
              .eq('sale_id', s.original_sale_id);
            const cashFromPayments = (mixedPayments || [])
              .filter((p: any) => p.payment_method === 'cash')
              .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
            if (cashFromPayments > 0) {
              deletedCash += cashFromPayments;
              console.log(`💳 Mixed sale individual cash for ${s.original_sale_id}: $${cashFromPayments}`);
            } else {
              // Fall back to ticket parsing for old sales stored as single 'mixed' record
              const { data: ticketFile } = await supabase.storage
                .from('Tickets')
                .download(`Ticket_${s.original_sale_id}.txt`);
              if (ticketFile) {
                const content = await ticketFile.text();
                // Prefer 'EFECTIVO EN CAJA' (net cash) over 'EFECTIVO RECIBIDO' (gross)
                const netCashMatch = content.match(/^EFECTIVO EN CAJA:\s*\$?([\d,]+\.?\d*)/m);
                const grossCashMatch = content.match(/^EFECTIVO(?:\s+RECIBIDO)?:\s*\$?([\d,]+\.?\d*)/m);
                const changeMatch = content.match(/^CAMBIO:\s*\$?([\d,]+\.?\d*)/m);
                const matchToUse = netCashMatch || grossCashMatch;
                if (matchToUse) {
                  let cashAmount = parseFloat(matchToUse[1].replace(/,/g, ''));
                  if (!netCashMatch && changeMatch) {
                    cashAmount = Math.max(0, cashAmount - parseFloat(changeMatch[1].replace(/,/g, '')));
                  }
                  if (!isNaN(cashAmount) && cashAmount > 0) {
                    deletedCash += cashAmount;
                    console.log(`🎫 Mixed ticket cash for ${s.original_sale_id}: $${cashAmount}`);
                  }
                }
              }
            }
          } catch (e) {
            console.warn(`🎫 Could not fetch cash for mixed sale ${s.original_sale_id}:`, e);
          }
        }
        // card, transfer, credit, vales, etc. → no cash impact
      }

      console.log(`📊 Cash register ${cashRegister.id} — gross total_sales: ${cashRegisterSalesTotal}, deleted: ${totalDeletedAmount}, net Total Ventas: ${displayTotalSales}, deletedCash (for expectedCash): ${deletedCash}, freshTotalCash: ${freshTotalCashValue}`);

      setTotalSales(displayTotalSales);
      setDeletedSalesTotal(totalDeletedAmount);
      setDeletedCashTotal(deletedCash);
    } catch (err) {
      console.error('Error fetching sales for cash register:', err);
      setTotalSales(0);
      setDeletedSalesTotal(0);
      setDeletedCashTotal(0);
    } finally {
      setLoadingSales(false);
    }
  };

  const handleOpenRegister = async () => {
    setIsOpening(true);
    try {
      await onOpenRegister(parseFloat(openingAmount));
      onClose();
    } catch (err) {
      console.error('Error opening register:', err);
      alert('Error al abrir la caja');
    } finally {
      setIsOpening(false);
    }
  };

  const handleCloseRegister = async () => {
    setIsClosing(true);
    try {
      await onCloseRegister(closingAmount);
      onClose();
    } catch (err) {
      console.error('Error closing register:', err);
      alert('Error al cerrar la caja');
    } finally {
      setIsClosing(false);
    }
  };

  useEffect(() => {
    if (cashRegister) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleKeypadInput(e.key);
      } else if (e.key === '.') {
        handleKeypadInput('.');
      } else if (e.key === 'Backspace') {
        handleKeypadInput('←');
      } else if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'Enter') {
        const amount = parseFloat(openingAmount);
        if (!isNaN(amount) && amount > 0) handleOpenRegister();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cashRegister, openingAmount]);

  const handleKeypadInput = (input: string) => {
    if (input === 'C') {
      setOpeningAmount('');
    } else if (input === '←') {
      setOpeningAmount((prev) => prev.slice(0, -1));
    } else if (input === 'Add') {
      const amount = parseFloat(openingAmount);
      if (!isNaN(amount)) {
        setOpeningAmount(amount.toFixed(2));
      }
    } else {
      setOpeningAmount((prev) => (prev + input).replace(/^0+(?!\.)/, ''));
    }
  };

  // Efectivo esperado = Apertura + Ventas Efectivo neto (ya con eliminadas descontadas)
  //                   + Abonos en efectivo + Anticipos - Salidas
  const expectedCash = cashRegister
    ? cashRegister.opening_amount + salesByCash + totalCashAbonos + totalAnticipos - totalCashMovements
    : 0;
  const difference = closingAmount - expectedCash;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="bg-gradient-to-r from-orange-500 to-red-500 p-4 rounded-t-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-white font-bold text-xl">
              {cashRegister ? 'Corte de Caja' : 'Apertura de Caja'}
            </h2>
            <button onClick={onClose} className="text-white hover:text-gray-200">
              <X size={24} />
            </button>
          </div>
        </div>

        <div className="p-6">
          {!cashRegister ? (
            /* APERTURA DE CAJA */
            <div className="space-y-6">
              <div className="text-center">
                <DollarSign size={64} className="mx-auto text-green-500 mb-4" />
                <h3 className="text-gray-900 text-xl font-bold mb-2">Apertura de Caja</h3>
                <p className="text-gray-600">Ingresa el monto inicial para comenzar las operaciones</p>
              </div>

              <div>
                <label className="block text-gray-700 font-medium mb-3">Monto Inicial</label>
                <input
                  type="text"
                  value={openingAmount}
                  readOnly
                  className="w-full bg-gray-100 text-gray-900 px-4 py-4 rounded-lg text-center font-mono text-2xl border-2 border-gray-300"
                  placeholder="0.00"
                />

                {/* Keypad */}
                <div className="grid grid-cols-4 gap-3 mt-4">
                  {["1","2","3","10","4","5","6","20","7","8","9","←","C","0",".","Add"].map((key) => (
                    <button
                      key={key}
                      onClick={() => handleKeypadInput(key)}
                      className={`py-3 rounded-lg text-lg font-semibold shadow-sm transition-colors ${
                        key === '←' || key === 'C'
                          ? 'bg-red-100 text-red-600 hover:bg-red-200'
                          : key === 'Add'
                          ? 'bg-green-100 text-green-600 hover:bg-green-200'
                          : 'bg-gray-100 text-gray-900 hover:bg-gray-200'
                      }`}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleOpenRegister}
                disabled={isOpening || parseFloat(openingAmount || '0') <= 0}
                className="w-full py-4 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-lg font-bold text-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {isOpening ? 'Abriendo Caja...' : 'Abrir Caja'}
              </button>
            </div>
          ) : (
            /* CORTE DE CAJA */
            <div className="space-y-6">
              {/* Header */}
              <div className="text-center">
                <Calculator size={48} className="mx-auto text-blue-500 mb-3" />
                <h3 className="text-gray-900 text-xl font-bold mb-2">Corte de Caja</h3>
                <p className="text-gray-600">Resumen de operaciones del turno</p>
              </div>

              {/* Información de Apertura */}
              <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
                <h4 className="font-bold text-blue-900 mb-3 text-center">Información de Apertura</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center">
                    <div className="text-blue-600 text-sm font-medium">Monto de Apertura</div>
                    <div className="text-blue-800 font-mono text-xl font-bold">
                      ${cashRegister.opening_amount.toFixed(2)}
                    </div>
                    <div className="text-blue-500 text-xs mt-1">
                      {new Date(cashRegister.opened_at).toLocaleString('es-MX')}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-blue-600 text-sm font-medium">Tiempo Activo</div>
                    <div className="text-blue-800 font-mono text-xl font-bold">
                      {Math.floor((Date.now() - new Date(cashRegister.opened_at).getTime()) / (1000 * 60 * 60))}h
                    </div>
                    <div className="text-blue-500 text-xs mt-1">horas trabajadas</div>
                  </div>
                </div>
              </div>

              {/* Ventas del Turno */}
              <div className="bg-green-50 rounded-xl p-4 border border-green-200">
                <h4 className="font-bold text-green-900 mb-3 text-center">Ventas del Turno</h4>
                <div className="text-center">
                  <div className="text-green-600 text-sm font-medium">Total de Ventas</div>
                  <div className="text-green-800 font-mono text-2xl font-bold">
                    {loadingSales ? (
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600 mx-auto"></div>
                    ) : (
                      `$${totalSales.toFixed(2)}`
                    )}
                  </div>
                  <div className="text-green-500 text-xs mt-1">ventas realizadas en este turno</div>
                </div>
              </div>

              {/* Movimientos de Efectivo */}
              {totalCashMovements > 0 && (
                <div className="bg-red-50 rounded-xl p-4 border border-red-200">
                  <h4 className="font-bold text-red-900 mb-3 text-center">Salidas de Efectivo</h4>
                  <div className="text-center">
                    <div className="text-red-600 text-sm font-medium">Gastos + Bóveda</div>
                    <div className="text-red-800 font-mono text-2xl font-bold">
                      -${totalCashMovements.toFixed(2)}
                    </div>
                    <div className="text-red-500 text-xs mt-1">movimientos registrados en este turno</div>
                  </div>
                </div>
              )}

              {/* Cálculos de Cierre */}
              <div className="bg-yellow-50 rounded-xl p-4 border border-yellow-200">
                <h4 className="font-bold text-yellow-900 mb-3 text-center">Efectivo Esperado</h4>
                <div className="text-center">
                  <div className="text-yellow-600 text-sm font-medium">Cálculo Automático</div>
                  <div className="text-yellow-800 font-mono text-2xl font-bold">
                    ${expectedCash.toFixed(2)}
                  </div>
                  <div className="text-yellow-500 text-xs mt-1">
                    (Apertura + Ventas - Salidas)
                  </div>
                </div>
              </div>

              {/* Efectivo Contado */}
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-200">
                <h4 className="font-bold text-gray-900 mb-3 text-center">Efectivo Contado</h4>
                <div>
                  <label className="block text-gray-600 text-sm mb-2 text-center">Cantidad Real en Caja</label>
                  <input
                    type="number"
                    step="0.01"
                    value={closingAmount}
                    onChange={(e) => setClosingAmount(parseFloat(e.target.value) || 0)}
                    className="w-full bg-white text-gray-900 px-4 py-3 rounded-lg text-center font-mono text-xl border-2 border-gray-300 focus:border-blue-500 focus:outline-none"
                    placeholder="0.00"
                  />
                </div>
              </div>

             


              {/* Botón Vista Previa Pre-Corte */}
              <button
                onClick={() => {
                  // Generar e imprimir pre-corte
                  const preCorteContent = `
PRE CORTE DE CAJA
==================

RESUMEN GENERAL

INFORMACIÓN DE LA CAJA:
- Usuario: ${user?.name || 'Usuario'}
- Avatar: ${user?.avatar || 'Sin avatar'}
- Fecha: ${formatDateMX(new Date())}
- Hora: ${new Date().toLocaleTimeString('es-MX')}
- Caja ID: ${cashRegister.id.slice(-6).toUpperCase()}

APERTURA DE CAJA:
- Monto de Apertura: $${cashRegister.opening_amount.toFixed(2)}
- Hora de Apertura: ${new Date(cashRegister.opened_at).toLocaleTimeString('es-MX')}
- Tiempo Activo: ${Math.floor((Date.now() - new Date(cashRegister.opened_at).getTime()) / (1000 * 60 * 60))}h ${Math.floor(((Date.now() - new Date(cashRegister.opened_at).getTime()) % (1000 * 60 * 60)) / (1000 * 60))}m

VENTAS REALIZADAS:
- Total de Ventas: $${totalSales.toFixed(2)}
- Ventas en Efectivo: $${salesByCash.toFixed(2)}
- Ventas con Tarjeta: $${salesByCard.toFixed(2)}
- Ventas Transferencia: $${salesByTransfer.toFixed(2)}
- Ventas Crédito: $${salesByCredit.toFixed(2)}
- Ventas Cheque: $${salesByCheque.toFixed(2)}

SALIDAS DE EFECTIVO:
- Gastos + Bóveda: -$${totalCashMovements.toFixed(2)}

EFECTIVO ESPERADO:
- Apertura: $${cashRegister.opening_amount.toFixed(2)}
- + Ventas Efectivo: $${salesByCash.toFixed(2)}
- + Abonos Crédito (efectivo): $${totalCashAbonos.toFixed(2)}
- + Anticipos / Vales: $${totalAnticipos.toFixed(2)}
- - Salidas: $${totalCashMovements.toFixed(2)}
- = Efectivo Esperado: $${expectedCash.toFixed(2)}

ABONOS A CRÉDITO:
- Total Abonos (todos los métodos): $${totalCreditPayments.toFixed(2)}

==================
ESTE ES UN PRE-CORTE
NO ES EL CORTE OFICIAL
==================

SISTEMA ERP DURAN
${new Date().toLocaleString('es-MX')}
                  `;

                  // Crear ventana de impresión
                  const printWindow = window.open('', '_blank');
                  if (printWindow) {
                    printWindow.document.write(`
                      <html>
                      <head>
                        <title>Pre_Corte_Caja_ffd.txt</title>
                        <style>
                          body { 
                            font-family: 'Courier New', monospace; 
                            font-size: 12px; 
                            margin: 20px;
                            max-width: 400px;
                            line-height: 1.3;
                          }
                          .logo { text-align: left; margin-bottom: 10px; }
                          .logo img { max-width: 80px; height: auto; }
                          .header { text-align: left; font-weight: bold; margin-bottom: 10px; }
                          .separator { text-align: center; margin: 10px 0; }
                          .total { font-weight: bold; font-size: 14px; }
                          .footer { text-align: center; margin-top: 15px; font-size: 10px; }
                        </style>
                      </head>
                      <body>
                        <div class="logo">
                          <img src="${window.location.origin}/logoduran2.png" alt="DURAN" />
                        </div>
                        <div class="header">PRE CORTE DE CAJA</div>
                        <div class="separator">==================</div>
                        <br>
                        <div class="header">RESUMEN GENERAL</div>
                        <br>
                        <div>INFORMACIÓN DE LA CAJA:</div>
                        <div>- Usuario: ${user?.name || 'Usuario'}</div>
                        <div>- Avatar: ${user?.avatar || 'Sin avatar'}</div>
                        <div>- Fecha: ${formatDateMX(new Date())}</div>
                        <div>- Hora: ${new Date().toLocaleTimeString('es-MX')}</div>
                        <div>- Caja ID: ${cashRegister.id.slice(-6).toUpperCase()}</div>
                        <br>
                        <div>APERTURA DE CAJA:</div>
                        <div>- Monto de Apertura: $${cashRegister.opening_amount.toFixed(2)}</div>
                        <div>- Hora de Apertura: ${new Date(cashRegister.opened_at).toLocaleTimeString('es-MX')}</div>
                        <div>- Tiempo Activo: ${Math.floor((Date.now() - new Date(cashRegister.opened_at).getTime()) / (1000 * 60 * 60))}h ${Math.floor(((Date.now() - new Date(cashRegister.opened_at).getTime()) % (1000 * 60 * 60)) / (1000 * 60))}m</div>
                        <br>
                        <div>VENTAS REALIZADAS:</div>
                        <div>- Total de Ventas: $${totalSales.toFixed(2)}</div>
                        <div>- Ventas en Efectivo: $${salesByCash.toFixed(2)}</div>
                        <div>- Ventas con Tarjeta: $${salesByCard.toFixed(2)}</div>
                        <div>- Ventas Transferencia: $${salesByTransfer.toFixed(2)}</div>
                        <div>- Ventas Crédito: $${salesByCredit.toFixed(2)}</div>
                        <div>- Ventas Cheque: $${salesByCheque.toFixed(2)}</div>
                        <br>
                        <div>SALIDAS DE EFECTIVO:</div>
                        <div>- Gastos + Bóveda: -$${totalCashMovements.toFixed(2)}</div>
                        <br>
                        <div>EFECTIVO ESPERADO:</div>
                        <div>- Apertura: $${cashRegister.opening_amount.toFixed(2)}</div>
                        <div>- + Ventas Efectivo: $${salesByCash.toFixed(2)}</div>
                        <div>- + Abonos Crédito (efectivo): $${totalCashAbonos.toFixed(2)}</div>
                        <div>- + Anticipos / Vales: $${totalAnticipos.toFixed(2)}</div>
                        <div>- - Salidas: $${totalCashMovements.toFixed(2)}</div>
                        <div class="total">- = Efectivo Esperado: $${expectedCash.toFixed(2)}</div>
                        <br>
                        <div>ABONOS A CRÉDITO:</div>
                        <div>- Total Abonos (todos los métodos): $${totalCreditPayments.toFixed(2)}</div>
                        <br>
                        <div class="separator">==================</div>
                        <div class="total">ESTE ES UN PRE-CORTE</div>
                        <div class="total">NO ES EL CORTE OFICIAL</div>
                        <div class="separator">==================</div>
                        <br>
                        <div class="footer">SISTEMA ERP DURAN</div>
                        <div class="footer">${new Date().toLocaleString('es-MX')}</div>
                      </body>
                      </html>
                    `);
                    printWindow.document.close();
                    setTimeout(() => {
                      printWindow.print();
                      printWindow.close();
                    }, 250);
                  }

                  alert('Pre-corte de caja impreso exitosamente');
                }}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors mb-4"
              >
                Vista Previa Pre-Corte
              </button>

              {/* Botones de Acción */}
              <div className="flex space-x-3">
                <button
                  onClick={onClose}
                  className="flex-1 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg font-medium transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleCloseRegister}
                  disabled={isClosing || closingAmount <= 0}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-700 disabled:bg-gray-400 disabled:cursor-not-allowed text-white rounded-lg font-bold transition-colors"
                >
                  {isClosing ? 'Cerrando...' : 'Cerrar Caja'}
                </button>
              </div>
              
              {closingAmount <= 0 && (
                <div className="mt-3 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
                  <p className="text-yellow-800 text-sm">
                    ⚠️ Ingrese el efectivo contado para cerrar la caja
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}