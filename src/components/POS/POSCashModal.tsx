import React, { useState } from 'react';
import { useEffect } from 'react';
import { X, DollarSign, Calculator, TrendingUp, Clock, Gift } from 'lucide-react';
import { CashRegister } from '../../types/pos';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';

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
  const [freshTotalCash, setFreshTotalCash] = useState(0); // Fresh total_cash from DB
  const [deletedSalesTotal, setDeletedSalesTotal] = useState(0); // Sum of ALL deleted/edited sales (for totalSales)
  const [deletedCashTotal, setDeletedCashTotal] = useState(0);   // Sum of CASH-only deleted/edited sales (for expectedCash)

  // Fetch sales and cash movements data when cash register is available
  useEffect(() => {
    if (cashRegister) {
      fetchSalesForCashRegister();
      fetchCashMovementsForRegister();
      fetchAnticiposForRegister();
      fetchCreditPaymentsForRegister();
    }
  }, [cashRegister]);

  const fetchCreditPaymentsForRegister = async () => {
    if (!cashRegister || !user) return;
    
    try {
      let query = supabase
        .from('payments')
        .select('amount, payment_method, created_at, created_by')
        .in('payment_method', ['cash'])
        .eq('created_by', user.id)
        .gte('created_at', cashRegister.opened_at);

      if (cashRegister.closed_at) {
        query = query.lte('created_at', cashRegister.closed_at);
      }

      const { data, error } = await query;
      
      if (error) throw error;
      
      const total = data?.reduce((sum, p) => sum + (p.amount || 0), 0) || 0;
      setTotalCreditPayments(total);
      console.log('💵 Total cash payments for user:', total);
    } catch (err) {
      console.error('Error fetching credit payments:', err);
      setTotalCreditPayments(0);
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
      
      let query = supabase
        .from('cash_movements')
        .select('monto, tipo, cargo')
        .eq('numero_caja', cashRegisterId)
        .in('tipo', ['gasto', 'deposito_bancario', 'pago_proveedor', 'prestamo', 'otros', 'traspaso_caja', 'caja_mayor'])
        .gte('created_at', cashRegister.opened_at);

      if (cashRegister.closed_at) {
        query = query.lte('created_at', cashRegister.closed_at);
      }

      const { data, error } = await query;
      
      if (error) throw error;
      
      // Filter out 'Pago Vale + Efectivo' and 'Anticipo de Cliente' because those are INCOME entries
      // already counted in total_cash via updateCashRegisterTotals - they should NOT be subtracted
      const filteredData = data?.filter(mov => 
        mov.cargo !== 'Pago Vale + Efectivo' && 
        mov.cargo !== 'Anticipo de Cliente'
      ) || [];
      
      const total = filteredData.reduce((sum, mov) => sum + mov.monto, 0);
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
        .select('total, payment_method, original_sale_id, deletion_type')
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

      // 4. Efectivo Esperado: only subtract the CASH portion of TRULY DELETED sales.
      //    Edited sales ('deletion_type = edited') are NOT subtracted because the cash was
      //    already received and stays in the register; only the sale record changed.
      //    - payment_method = 'cash'  → subtract full total
      //    - payment_method = 'mixed' → parse ticket for EFECTIVO line; subtract only that amount
      //    - any other method         → do NOT subtract from expected cash
      let deletedCash = 0;
      for (const s of allDeleted) {
        // Skip edited sales — their cash was received and never returned
        if ((s as any).deletion_type === 'edited') continue;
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

  // Efectivo esperado = Apertura + Ventas en efectivo - Ventas canceladas/editadas EN EFECTIVO - Salidas
  // deletedCashTotal: only cash-paid deleted/edited sales that still inflate freshTotalCash
  // Card/transfer deleted sales do NOT affect expectedCash, only totalSales
  const expectedCash = cashRegister ? cashRegister.opening_amount + freshTotalCash - deletedCashTotal - totalCashMovements : 0;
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
                onClick={async () => {
                  // Fetch anticipos for this cash register session
                  const { data: anticiposData } = await supabase
                    .from('cash_movements')
                    .select('*')
                    .eq('cargo', 'Anticipo de Cliente')
                    .eq('usuario', user?.name || '')
                    .gte('created_at', cashRegister.opened_at)
                    .lte('created_at', new Date().toISOString());

                  const anticipos = (anticiposData || []).map((mov: any) => {
                    const desc = mov.descripcion || '';
                    const total = Math.abs(mov.monto || 0);
                    const efectivoMatch = desc.match(/Efectivo:\s*\$?([\d.]+)/i);
                    const transferenciaMatch = desc.match(/Transferencia:\s*\$?([\d.]+)/i);
                    const chequeMatch = desc.match(/Cheque:\s*\$?([\d.]+)/i);
                    const efectivo = efectivoMatch ? parseFloat(efectivoMatch[1]) : 0;
                    const transferencia = transferenciaMatch ? parseFloat(transferenciaMatch[1]) : 0;
                    const cheque = chequeMatch ? parseFloat(chequeMatch[1]) : 0;
                    const clientName = desc.split(' - ')[0] || 'Cliente';
                    return { clientName, total, efectivo, transferencia, cheque, noEfectivo: transferencia + cheque };
                  });
                  const totalAnticipos = anticipos.reduce((s: number, a: any) => s + a.total, 0);
                  const totalAnticiposEfectivo = anticipos.reduce((s: number, a: any) => s + a.efectivo, 0);
                  const totalAnticiposNoEfectivo = anticipos.reduce((s: number, a: any) => s + a.noEfectivo, 0);

                  const anticiposTextLines = anticipos.map((a: any, i: number) => {
                    const lines = [`  ${i + 1}. ${a.clientName}: $${a.total.toFixed(2)}`];
                    if (a.efectivo > 0) lines.push(`     + Efectivo (en caja): $${a.efectivo.toFixed(2)}`);
                    if (a.transferencia > 0) lines.push(`     + Transferencia (no en caja): $${a.transferencia.toFixed(2)}`);
                    if (a.cheque > 0) lines.push(`     + Cheque (no en caja): $${a.cheque.toFixed(2)}`);
                    return lines.join('\n');
                  }).join('\n');

                  const anticiposHtmlLines = anticipos.map((a: any, i: number) => {
                    let html = `<div>  ${i + 1}. ${a.clientName}: $${a.total.toFixed(2)}</div>`;
                    if (a.efectivo > 0) html += `<div>     + Efectivo (en caja): $${a.efectivo.toFixed(2)}</div>`;
                    if (a.transferencia > 0) html += `<div>     + Transferencia (no en caja): $${a.transferencia.toFixed(2)}</div>`;
                    if (a.cheque > 0) html += `<div>     + Cheque (no en caja): $${a.cheque.toFixed(2)}</div>`;
                    return html;
                  }).join('');

                  const anticiposTextSection = anticipos.length > 0 ? `
ANTICIPOS RECIBIDOS (${anticipos.length}):
${anticiposTextLines}
- Total Anticipos: $${totalAnticipos.toFixed(2)}
- Efectivo de Anticipos: $${totalAnticiposEfectivo.toFixed(2)}${totalAnticiposNoEfectivo > 0 ? `
- No en Caja (transf/cheque): $${totalAnticiposNoEfectivo.toFixed(2)}` : ''}
` : '';

                  const anticiposHtmlSection = anticipos.length > 0 ? `
                    <div>ANTICIPOS RECIBIDOS (${anticipos.length}):</div>
                    ${anticiposHtmlLines}
                    <div>- Total Anticipos: $${totalAnticipos.toFixed(2)}</div>
                    <div>- Efectivo de Anticipos: $${totalAnticiposEfectivo.toFixed(2)}</div>
                    ${totalAnticiposNoEfectivo > 0 ? `<div>- No en Caja (transf/cheque): $${totalAnticiposNoEfectivo.toFixed(2)}</div>` : ''}
                    <br>
                  ` : '';

                  // Generar e imprimir pre-corte
                  const preCorteContent = `
PRE CORTE DE CAJA
==================

RESUMEN GENERAL

INFORMACIÓN DE LA CAJA:
- Usuario: ${user?.name || 'Usuario'}
- Avatar: ${user?.avatar || 'Sin avatar'}
- Fecha: ${new Date().toLocaleDateString('es-MX')}
- Hora: ${new Date().toLocaleTimeString('es-MX')}
- Caja ID: ${cashRegister.id.slice(-6).toUpperCase()}

APERTURA DE CAJA:
- Monto de Apertura: $${cashRegister.opening_amount.toFixed(2)}
- Hora de Apertura: ${new Date(cashRegister.opened_at).toLocaleTimeString('es-MX')}
- Tiempo Activo: ${Math.floor((Date.now() - new Date(cashRegister.opened_at).getTime()) / (1000 * 60 * 60))}h ${Math.floor(((Date.now() - new Date(cashRegister.opened_at).getTime()) % (1000 * 60 * 60)) / (1000 * 60))}m

VENTAS REALIZADAS:
- Total de Ventas: $${totalSales.toFixed(2)}
- Ventas en Efectivo: $${cashRegister.total_cash.toFixed(2)}
- Ventas con Tarjeta: $${cashRegister.total_card.toFixed(2)}
- Ventas Transferencia: $${cashRegister.total_transfer.toFixed(2)}
${anticiposTextSection}
SALIDAS DE EFECTIVO:
- Gastos + Bóveda: -$${totalCashMovements.toFixed(2)}

EFECTIVO ESPERADO:
- Apertura: $${cashRegister.opening_amount.toFixed(2)}
- + Efectivo Recibido: $${freshTotalCash.toFixed(2)}
  (ventas + abonos + anticipos en efectivo)${deletedCashTotal > 0 ? `
- - Cancelaciones Efectivo: $${deletedCashTotal.toFixed(2)}` : ''}${totalCashMovements > 0 ? `
- - Salidas de Caja: $${totalCashMovements.toFixed(2)}` : ''}
- = Efectivo Esperado: $${expectedCash.toFixed(2)}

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
                        <div>- Fecha: ${new Date().toLocaleDateString('es-MX')}</div>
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
                        <div>- Ventas en Efectivo: $${cashRegister.total_cash.toFixed(2)}</div>
                        <div>- Ventas con Tarjeta: $${cashRegister.total_card.toFixed(2)}</div>
                        <div>- Ventas Transferencia: $${cashRegister.total_transfer.toFixed(2)}</div>
                        <br>
                        ${anticiposHtmlSection}
                        <div>SALIDAS DE EFECTIVO:</div>
                        <div>- Gastos + Bóveda: -$${totalCashMovements.toFixed(2)}</div>
                        <br>
                        <div>EFECTIVO ESPERADO:</div>
                        <div>- Apertura: $${cashRegister.opening_amount.toFixed(2)}</div>
                        <div>- + Efectivo Recibido: $${freshTotalCash.toFixed(2)}</div>
                        <div>&nbsp;&nbsp;(ventas + abonos + anticipos en efectivo)</div>
                        ${deletedCashTotal > 0 ? `<div>- - Cancelaciones Efectivo: $${deletedCashTotal.toFixed(2)}</div>` : ''}
                        ${totalCashMovements > 0 ? `<div>- - Salidas de Caja: $${totalCashMovements.toFixed(2)}</div>` : ''}
                        <div class="total">- = Efectivo Esperado: $${expectedCash.toFixed(2)}</div>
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