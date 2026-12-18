import { useState, useEffect, useRef } from 'react';
import { X, Search, DollarSign, Calendar, User, Plus, Trash2, Filter, History, CheckCircle, Download, Eye, Users, Banknote } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX, getMexicoCityDateString } from '../../utils/timezone';
import { newId, saleFolio } from '../../utils/ids';
import { addToRegister, insertCashIncome } from '../../utils/cashIncome';
import { getRegisterCash } from '../../utils/registerCash';
import { registerBankMovement } from '../../utils/bankMovement';
import { confirmDialog } from '../Common/AppDialogs';
import { activeAdvanceUses } from '../../utils/advanceUsage';
import { compactTicket } from '../../utils/ticketItems';
import { matchesSearchWords } from '../../utils/textSearch';

interface CuentaBancaria {
  id: string;
  banco: string;
  numero_cuenta: string;
  tipo: string;
  activa: boolean;
}

interface AdvanceUsage {
  saleId: string;
  date: string;
  amount: number;
}

interface PaymentInfo {
  efectivo: number;
  cambio: number;
  cheque: {
    monto: number;
    banco_emisor: string;
    numero_cuenta_pago: string;
    banco_receptor: string;
  };
  transferencia: {
    monto: number;
    banco_emisor: string;
    banco_receptor: string;
  };
}

interface Advance {
  id: string;
  client_id: string;
  client_name: string;
  original_amount: number;
  remaining_amount: number;
  date: string;
  description: string;
  status: 'active' | 'partial' | 'applied' | 'cancelled';
  created_by: string;
  ticket_number: string;
  usages: AdvanceUsage[];
  payment_info?: PaymentInfo;
}

/** Saldo de un anticipo según las marcas de uso y liquidación de su descripción. */
const advanceBalance = (description: string, monto: number): number => {
  const total = description.match(/\|TOTAL:([\d.]+)/);
  const original = total ? parseFloat(total[1]) : Math.abs(Number(monto || 0));
  const spent = [...description.matchAll(/\|(?:USO:[^:|]+|LIQUIDADO|LIQ):[^:|]+:(-?[\d.]+)/g)]
    .reduce((sum, match) => sum + (parseFloat(match[1]) || 0), 0);
  return Math.max(0, Number((original - spent).toFixed(2)));
};

interface POSAdvancesModalProps {
  onClose: () => void;
  cashRegisterId?: string;
  isCashRegisterOpen?: boolean;
}

type TabType = 'historial' | 'nuevo';
type DateFilterType = 'today' | 'week' | 'month' | 'all' | 'custom';

export function POSAdvancesModal({ onClose, cashRegisterId, isCashRegisterOpen = false }: POSAdvancesModalProps) {
  const { user } = useAuth();
  const [advances, setAdvances] = useState<Advance[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<CuentaBancaria[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('historial');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  // Payment modal states
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentData, setPaymentData] = useState({
    efectivo: 0,
    cheque: { monto: 0, banco_emisor: '', numero_cuenta_pago: '', cuenta_receptora_id: '' },
    transferencia: { monto: 0, banco_emisor: '', cuenta_receptora_id: '' }
  });
  
  const [dateFilter, setDateFilter] = useState<DateFilterType>('all');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customStartDate, setCustomStartDate] = useState(getMexicoCityDateString());
  const [customEndDate, setCustomEndDate] = useState(getMexicoCityDateString());

  const [newAdvance, setNewAdvance] = useState({
    client_id: '',
    amount: 0,
    description: ''
  });

  const [showTicket, setShowTicket] = useState(false);
  const [lastCreatedAdvance, setLastCreatedAdvance] = useState<Advance | null>(null);
  const [selectedAdvanceForUsages, setSelectedAdvanceForUsages] = useState<Advance | null>(null);
  
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [selectedClientName, setSelectedClientName] = useState('');
  const clientDropdownRef = useRef<HTMLDivElement>(null);
  
  const [showLiquidateModal, setShowLiquidateModal] = useState(false);
  const [advanceToLiquidate, setAdvanceToLiquidate] = useState<Advance | null>(null);
  const [liquidating, setLiquidating] = useState(false);
  const [expectedCashAmount, setExpectedCashAmount] = useState(0);
  const [showInsufficientFundsWarning, setShowInsufficientFundsWarning] = useState(false);
  const [liquidateAmount, setLiquidateAmount] = useState(0);

  // Bloquea el segundo clic al instante, sin esperar a que se redibuje el botón.
  const savingRef = useRef(false);
  const operationId = useRef(newId());

  useEffect(() => {
    fetchAdvances();
    fetchClients();
    fetchBankAccounts();
  }, []);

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

  const parseUsages = (description: string): AdvanceUsage[] => {
    const usages: AdvanceUsage[] = [];
    const usagePattern = /\|USO:([^:]+):([^:]+):([^|]+)/g;
    let match;
    while ((match = usagePattern.exec(description)) !== null) {
      usages.push({
        saleId: match[1],
        date: match[2],
        amount: parseFloat(match[3]) || 0
      });
    }
    return usages;
  };

  const fetchAdvances = async () => {
    try {
      setLoading(true);
      const { data: cashMovements, error } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cargo', 'Anticipo de Cliente')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedAdvances: Advance[] = (cashMovements || []).map((mov: any) => {
        const description = mov.descripcion || '';
        const usages = parseUsages(description);
        const totalUsed = usages.reduce((sum, u) => sum + u.amount, 0);
        // Read original amount from |TOTAL: tag if present (new records store only cash in monto)
        // Fallback to Math.abs(monto) for old records without the tag
        const totalTagMatch = description.match(/\|TOTAL:([\d.]+)/);
        const originalAmount = totalTagMatch ? parseFloat(totalTagMatch[1]) : Math.abs(mov.monto);
        
        // Check for liquidations - support both old |LIQUIDADO and new |LIQ formats
        // Sum all liquidation amounts (for partial liquidations)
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
        
        // Calculate remaining by subtracting usages AND liquidated amount from original
        const remainingAmount = Math.max(0, originalAmount - totalUsed - totalLiquidated);
        
        let status: 'active' | 'partial' | 'applied' | 'cancelled' = 'active';
        if (remainingAmount <= 0) {
          status = 'applied';
        } else if (remainingAmount < originalAmount - 0.004) {
          // Una venta cancelada regresa su uso (REV-): si el saldo quedó completo sigue activo.
          status = 'partial';
        }
        
        return {
          id: mov.id,
          client_id: '',
          client_name: mov.descripcion?.split(' - ')[0] || 'Cliente General',
          original_amount: originalAmount,
          remaining_amount: remainingAmount,
          date: mov.created_at,
          description: mov.descripcion || '',
          status,
          created_by: mov.usuario || 'Sistema',
          ticket_number: `ANT-${mov.id?.toString().slice(-6)?.toUpperCase() || '000000'}`,
          usages
        };
      });

      setAdvances(formattedAdvances);
    } catch (err) {
      console.error('Error fetching advances:', err);
      setAdvances([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchClients = async () => {
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('name');

      if (error) throw error;
      setClients(data || []);
    } catch (err) {
      console.error('Error fetching clients:', err);
    }
  };

  const filteredClients = clients.filter(client => matchesSearchWords(client.name, clientSearchTerm)).slice(0, 15);

  const handleSelectClient = (client: any) => {
    setNewAdvance(prev => ({ ...prev, client_id: client.id }));
    setSelectedClientName(client.name);
    setClientSearchTerm('');
    setShowClientDropdown(false);
  };

  const handleClearClient = () => {
    setNewAdvance(prev => ({ ...prev, client_id: '' }));
    setSelectedClientName('');
    setClientSearchTerm('');
    setShowClientDropdown(true);
  };

  const handleOpenPaymentModal = () => {
    if (!newAdvance.client_id || newAdvance.amount <= 0) {
      alert('Por favor seleccione un cliente y ingrese un monto válido');
      return;
    }

    if (!isCashRegisterOpen) {
      alert('La caja debe estar abierta para registrar anticipos');
      return;
    }

    const client = clients.find(c => c.id === newAdvance.client_id);
    if (!client) {
      alert('Cliente no encontrado');
      return;
    }

    // Reset payment data and open modal
    operationId.current = newId();
    setPaymentData({
      efectivo: 0,
      cheque: { monto: 0, banco_emisor: '', numero_cuenta_pago: '', cuenta_receptora_id: '' },
      transferencia: { monto: 0, banco_emisor: '', cuenta_receptora_id: '' }
    });
    setShowPaymentModal(true);
  };

  // Calculate payment totals
  const calculatePaymentTotal = () => {
    return paymentData.efectivo + 
           paymentData.cheque.monto + 
           paymentData.transferencia.monto;
  };

  const paymentTotal = calculatePaymentTotal();
  const porPagar = Math.max(0, newAdvance.amount - paymentTotal);
  const cambio = Math.max(0, paymentTotal - newAdvance.amount);

  const handleProcessAnticipo = async () => {
    if (savingRef.current) return;
    if (paymentData.cheque.monto + paymentData.transferencia.monto > newAdvance.amount + 0.005) {
      alert('La transferencia y el cheque no pueden ser mayores al anticipo: solo se da cambio de efectivo.');
      return;
    }
    if (paymentTotal < newAdvance.amount) {
      alert('El monto total de pago es menor al monto del anticipo');
      return;
    }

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

    const client = clients.find(c => c.id === newAdvance.client_id);
    if (!client) {
      alert('Cliente no encontrado');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      // El folio sale del id guardado: el ticket y el historial muestran el mismo.
      const advanceId = operationId.current;
      const ticketNumber = `ANT-${saleFolio(advanceId)}`;
      
      // Determine payment method description
      let paymentMethodDesc = '';
      if (paymentData.efectivo > 0) paymentMethodDesc += `Efectivo: $${paymentData.efectivo.toFixed(2)} `;
      if (paymentData.cheque.monto > 0) paymentMethodDesc += `Cheque: $${paymentData.cheque.monto.toFixed(2)} `;
      if (paymentData.transferencia.monto > 0) paymentMethodDesc += `Transferencia: $${paymentData.transferencia.monto.toFixed(2)} `;
      
      // Calculate cash portion BEFORE insert
      const netCashReceived = Math.max(0, paymentData.efectivo - cambio);
      const transferAmount = paymentData.transferencia.monto || 0;
      const chequeAmount = paymentData.cheque.monto || 0;

      const { data: movement, error } = await insertCashIncome({
        id: advanceId,
        monto: netCashReceived,
        cargo: 'Anticipo de Cliente',
        descripcion: `${client.name} - ${newAdvance.description || 'Anticipo recibido'} [${paymentMethodDesc.trim()}]|TOTAL:${newAdvance.amount.toFixed(2)}`,
        usuario: user?.name || 'Sistema',
        numero_caja: 'CAJA-01',
        fecha: getMexicoCityDateString()
      });

      // 23505: este anticipo ya quedó registrado (reintento de la misma operación).
      if (error?.code === '23505') {
        setShowPaymentModal(false);
        fetchAdvances();
        alert('Este anticipo ya estaba registrado.');
        return;
      }
      if (error) throw error;
      operationId.current = newId();

      // Entra dinero a la caja, pero todavía NO es una venta: la venta se cuenta cuando se usa.
      if (cashRegisterId) {
        try {
          await addToRegister(cashRegisterId, { cash: netCashReceived, transfer: transferAmount });
        } catch (registerError) {
          console.error('❌ Error actualizando cash register:', registerError);
          alert('El anticipo se guardó, pero no se sumó al efectivo de la caja. Avise al administrador antes de hacer el corte.');
        }
      }

      const transferBank = bankAccounts.find(acc => acc.id === paymentData.transferencia.cuenta_receptora_id);
      if (transferAmount > 0 && transferBank) {
        await registerBankMovement({
          id: newId(), account: transferBank, tipo: 'deposito', monto: transferAmount,
          concepto: `Anticipo de ${client.name} - Transferencia`, referencia: ticketNumber
        });
      }
      const chequeBank = bankAccounts.find(acc => acc.id === paymentData.cheque.cuenta_receptora_id);
      if (chequeAmount > 0 && chequeBank) {
        await registerBankMovement({
          id: newId(), account: chequeBank, tipo: 'deposito', monto: chequeAmount,
          concepto: `Anticipo de ${client.name} - Cheque ${paymentData.cheque.numero_cuenta_pago}`.trim(), referencia: ticketNumber
        });
      }

      // Get bank account names for ticket
      const chequeAccount = bankAccounts.find(acc => acc.id === paymentData.cheque.cuenta_receptora_id);
      const transferAccount = bankAccounts.find(acc => acc.id === paymentData.transferencia.cuenta_receptora_id);

      const createdAdvance: Advance = {
        id: movement.id,
        client_id: newAdvance.client_id,
        client_name: client.name,
        original_amount: newAdvance.amount,
        remaining_amount: newAdvance.amount,
        date: new Date().toISOString(),
        description: newAdvance.description || 'Anticipo de cliente',
        status: 'active',
        created_by: user?.name || 'Sistema',
        ticket_number: ticketNumber,
        usages: [],
        payment_info: {
          efectivo: paymentData.efectivo,
          cambio: cambio,
          cheque: {
            monto: paymentData.cheque.monto,
            banco_emisor: paymentData.cheque.banco_emisor,
            numero_cuenta_pago: paymentData.cheque.numero_cuenta_pago,
            banco_receptor: chequeAccount ? `${chequeAccount.banco} - ${chequeAccount.numero_cuenta}` : ''
          },
          transferencia: {
            monto: paymentData.transferencia.monto,
            banco_emisor: paymentData.transferencia.banco_emisor,
            banco_receptor: transferAccount ? `${transferAccount.banco} - ${transferAccount.numero_cuenta}` : ''
          }
        }
      };

      setLastCreatedAdvance(createdAdvance);
      setAdvances(prev => [createdAdvance, ...prev]);
      
      setNewAdvance({
        client_id: '',
        amount: 0,
        description: ''
      });
      setSelectedClientName('');
      setClientSearchTerm('');
      setShowClientDropdown(false);
      setShowPaymentModal(false);
      
      setShowTicket(true);
    } catch (err) {
      console.error('Error creating advance:', err);
      alert('Error al registrar el anticipo');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDeleteAdvance = async (advanceId: string) => {
    const advance = advances.find(adv => adv.id === advanceId);
    if (!advance || savingRef.current) return;
    if (advance.remaining_amount < advance.original_amount) {
      alert('No se puede eliminar: este anticipo ya se usó o se liquidó. Si queda saldo, use "Liquidar".');
      return;
    }

    // Solo se quita de la caja donde entró. Si es de otra caja, el dinero ya se contó en ese corte.
    const { data: register } = cashRegisterId
      ? await supabase.from('cash_registers').select('opened_at').eq('id', cashRegisterId).single()
      : { data: null };
    const isFromThisRegister = !!register
      && new Date(advance.date) >= new Date(register.opened_at)
      && advance.created_by === (user?.name || 'Sistema');
    if (!isFromThisRegister) {
      alert('No se puede eliminar: este anticipo no entró en la caja abierta. Use "Liquidar" para devolver el dinero.');
      return;
    }

    const accepted = await confirmDialog({
      title: 'Eliminar anticipo',
      message: `¿Eliminar el anticipo de ${advance.client_name} por $${advance.original_amount.toFixed(2)}? También se resta de la caja. Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      danger: true
    });
    if (!accepted) return;

    savingRef.current = true;
    try {
      const { data: removed, error } = await supabase
        .from('cash_movements')
        .delete()
        .eq('id', advanceId)
        .select('monto, descripcion');

      if (error) throw error;
      if (removed?.length) {
        const transfer = parseFloat(removed[0].descripcion?.match(/Transferencia: \$([\d.]+)/)?.[1] || '0');
        await addToRegister(cashRegisterId!, { cash: -Math.abs(Number(removed[0].monto || 0)), transfer: -transfer });
      }

      setAdvances(prev => prev.filter(adv => adv.id !== advanceId));
      
      alert('Anticipo eliminado correctamente');
    } catch (err) {
      console.error('Error deleting advance:', err);
      alert('Error al eliminar el anticipo');
    } finally {
      savingRef.current = false;
    }
  };

  const openLiquidateModal = async (advance: Advance) => {
    if (advance.remaining_amount <= 0) {
      alert('Este anticipo no tiene saldo disponible para liquidar');
      return;
    }
    
    if (!isCashRegisterOpen) {
      alert('La caja debe estar abierta para liquidar anticipos');
      return;
    }
    
    const registerCash = cashRegisterId ? await getRegisterCash(cashRegisterId) : null;
    const calculatedExpectedCash = registerCash?.expectedCash ?? 0;

    setExpectedCashAmount(calculatedExpectedCash);
    setLiquidateAmount(advance.remaining_amount); // Initialize with full remaining amount
    setShowInsufficientFundsWarning(calculatedExpectedCash < advance.remaining_amount);
    setAdvanceToLiquidate(advance);
    setShowLiquidateModal(true);
  };
  
  // Update warning when liquidate amount changes
  const handleLiquidateAmountChange = (value: number) => {
    const maxAmount = advanceToLiquidate?.remaining_amount || 0;
    const validAmount = Math.min(Math.max(0, value), maxAmount);
    setLiquidateAmount(validAmount);
    setShowInsufficientFundsWarning(expectedCashAmount < validAmount);
  };

  const handleLiquidateAdvance = async () => {
    if (!advanceToLiquidate || advanceToLiquidate.remaining_amount <= 0 || liquidateAmount <= 0) {
      return;
    }
    
    if (liquidateAmount > advanceToLiquidate.remaining_amount) {
      alert('El monto a liquidar no puede ser mayor al saldo disponible');
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setLiquidating(true);
    try {
      const amountToLiquidate = liquidateAmount;
      const clientName = advanceToLiquidate.client_name;
      const dateStr = getMexicoCityDateString();
      const isPartialLiquidation = amountToLiquidate < advanceToLiquidate.remaining_amount;
      
      console.log('💸 Liquidando anticipo:', {
        id: advanceToLiquidate.id,
        cliente: clientName,
        monto: amountToLiquidate,
        parcial: isPartialLiquidation
      });

      // El saldo se lee otra vez: otra caja pudo haber usado el anticipo mientras tanto.
      const { data: fresh, error: freshError } = await supabase
        .from('cash_movements')
        .select('descripcion, monto')
        .eq('id', advanceToLiquidate.id)
        .single();
      if (freshError) throw freshError;
      if (amountToLiquidate > advanceBalance(fresh.descripcion || '', fresh.monto) + 0.005) {
        alert('No se puede liquidar: el saldo del anticipo cambió. Revise el saldo actual.');
        setShowLiquidateModal(false);
        fetchAdvances();
        return;
      }

      // 1. Primero se descuenta del anticipo; así nunca sale dinero con el saldo intacto.
      const updatedDescription = `${fresh.descripcion || ''}|LIQ:${dateStr}:${amountToLiquidate}`;
      const { data: claimed, error: updateAdvanceError } = await supabase
        .from('cash_movements')
        .update({ descripcion: updatedDescription })
        .eq('id', advanceToLiquidate.id)
        .eq('descripcion', fresh.descripcion)
        .select('id');
      if (updateAdvanceError) throw updateAdvanceError;
      if (!claimed?.length) throw new Error('El anticipo cambió mientras se liquidaba');

      // 2. Sale el efectivo de la caja.
      const { error: expenseError } = await supabase
        .from('cash_movements')
        .insert({
          tipo: 'otros',
          monto: amountToLiquidate,
          cargo: 'Liquidación Anticipo',
          descripcion: `Liquidación ${isPartialLiquidation ? 'parcial ' : ''}de anticipo - ${clientName} (${advanceToLiquidate.ticket_number})`,
          usuario: user?.name || 'Sistema',
          numero_caja: cashRegisterId ? `CAJA-${cashRegisterId}` : 'CAJA-01',
          fecha: dateStr
        });
      if (expenseError) {
        await supabase.from('cash_movements').update({ descripcion: fresh.descripcion }).eq('id', advanceToLiquidate.id);
        throw expenseError;
      }

      // 4. Update local state to reflect the change
      const newRemainingAmount = advanceToLiquidate.remaining_amount - amountToLiquidate;
      setAdvances(prev => prev.map(adv => {
        if (adv.id === advanceToLiquidate.id) {
          return {
            ...adv,
            remaining_amount: newRemainingAmount,
            status: newRemainingAmount <= 0 ? 'applied' as const : 'partial' as const,
            description: updatedDescription
          };
        }
        return adv;
      }));

      setShowLiquidateModal(false);
      setAdvanceToLiquidate(null);
      setLiquidateAmount(0);
      
      const message = isPartialLiquidation 
        ? `Liquidación parcial exitosa. Se entregaron $${amountToLiquidate.toLocaleString('es-MX', { minimumFractionDigits: 2 })} en efectivo. Saldo restante: $${newRemainingAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`
        : `Anticipo liquidado correctamente. Se entregaron $${amountToLiquidate.toLocaleString('es-MX', { minimumFractionDigits: 2 })} en efectivo.`;
      alert(message);
      
    } catch (err) {
      console.error('Error liquidating advance:', err);
      alert('Error al liquidar el anticipo');
    } finally {
      savingRef.current = false;
      setLiquidating(false);
    }
  };

  const downloadAdvanceTicket = async (advance: Advance) => {
    const salesUsed = advance.usages || [];
    const advanceDate = new Date(advance.date);
    const dateStr = advanceDate.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = advanceDate.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    
    const separator = '================================================';
    const separatorThin = '------------------------------------------------';
    
    let ticketContent = `
${separator}
               FRUTAS FINAS DURAN
${separator}
         COMPROBANTE DE ANTICIPO
${separator}

ESTABLECIMIENTO: BODEGA PRINCIPAL
DIRECCION: PEPINO 18-19, CENTRAL DE ABASTOS
           MORELIA, MICHOACAN CP 58118

TELEFONOS: 443-333-6812 / 443-427-0991
WHATSAPP:  443-733-4131

${separatorThin}
FECHA: ${dateStr}                    HORA: ${timeStr}
FOLIO: ${advance.ticket_number}
${separatorThin}

CLIENTE: ${advance.client_name}
${advance.description ? `CONCEPTO: ${advance.description.replace(/\|TOTAL:[\d.]+/, '').trim()}` : ''}

${separator}
                     MONTO RECIBIDO
             $${advance.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
${separator}
`;

    // Add payment details if available
    if (advance.payment_info) {
      const pi = advance.payment_info;
      ticketContent += `
${separatorThin}
           DETALLE DE PAGO
${separatorThin}
`;
      if (pi.efectivo > 0) {
        ticketContent += `EFECTIVO:              $${pi.efectivo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
        if (pi.cambio > 0) {
          ticketContent += `CAMBIO:                $${pi.cambio.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
        }
      }
      if (pi.transferencia.monto > 0) {
        ticketContent += `TRANSFERENCIA:         $${pi.transferencia.monto.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
        if (pi.transferencia.banco_emisor) {
          ticketContent += `  Banco Emisor:        ${pi.transferencia.banco_emisor}\n`;
        }
        if (pi.transferencia.banco_receptor) {
          ticketContent += `  Cuenta Destino:      ${pi.transferencia.banco_receptor}\n`;
        }
      }
      if (pi.cheque.monto > 0) {
        ticketContent += `CHEQUE:                $${pi.cheque.monto.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
        if (pi.cheque.banco_emisor) {
          ticketContent += `  Banco Emisor:        ${pi.cheque.banco_emisor}\n`;
        }
        if (pi.cheque.numero_cuenta_pago) {
          ticketContent += `  No. Cheque:          ${pi.cheque.numero_cuenta_pago}\n`;
        }
        if (pi.cheque.banco_receptor) {
          ticketContent += `  Cuenta Destino:      ${pi.cheque.banco_receptor}\n`;
        }
      }
    }

    if (salesUsed && salesUsed.length > 0) {
      ticketContent += `
${separatorThin}
           APLICACIONES DE ANTICIPO
${separatorThin}
FOLIO VENTA          FECHA           IMPORTE
`;
      salesUsed.forEach(sale => {
        const saleDate = new Date(sale.date).toLocaleDateString('es-MX', { 
          day: '2-digit', month: '2-digit', year: '2-digit'
        });
        const saleId = (sale.saleId || '').slice(-8).toUpperCase();
        const amount = sale.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 });
        ticketContent += `${saleId.padEnd(20)} ${saleDate.padEnd(14)} $${amount}\n`;
      });
      ticketContent += `${separatorThin}\n`;
      const totalUsed = salesUsed.reduce((sum, s) => sum + s.amount, 0);
      const remaining = advance.original_amount - totalUsed;
      ticketContent += `TOTAL APLICADO:                    $${totalUsed.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
      ticketContent += `SALDO RESTANTE:                    $${remaining.toLocaleString('es-MX', { minimumFractionDigits: 2 })}\n`;
    }

    ticketContent += `
${separator}
AVISO IMPORTANTE:

Este documento avala la cantidad de $${advance.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })} 
pesos M.N., por concepto de ANTICIPO.

Valido unicamente en el lugar de expedicion y 
para el cliente a quien fue emitido.

CONSERVE ESTE COMPROBANTE
${separator}
      Documento sin valor fiscal
      Fecha de impresion: ${formatDateMX(new Date())}
${separator}
`;

    const ticketFinal = compactTicket(ticketContent.trim()) + '\n\x0C';
    const blob = new Blob([ticketFinal], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const storageFileName = `anticipo_${advance.ticket_number}_ffd.txt`;
    a.download = storageFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    try {
      const ticketBlob = new Blob([ticketFinal], { type: 'text/plain;charset=utf-8' });
      await supabase.storage
        .from('Tickets')
        .upload(storageFileName, ticketBlob, {
          contentType: 'text/plain;charset=utf-8',
          upsert: true
        });
    } catch (e) {
      console.error('Error al subir ticket de anticipo:', e);
    }
  };

  const printTicket = () => {
    if (!lastCreatedAdvance) return;
    downloadAdvanceTicket(lastCreatedAdvance);
  };

  const getDateRange = () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (dateFilter) {
      case 'today':
        return { start: today, end: new Date(today.getTime() + 24 * 60 * 60 * 1000) };
      case 'week':
        const weekStart = new Date(today);
        weekStart.setDate(weekStart.getDate() - 7);
        return { start: weekStart, end: new Date(today.getTime() + 24 * 60 * 60 * 1000) };
      case 'month':
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        return { start: monthStart, end: new Date(today.getTime() + 24 * 60 * 60 * 1000) };
      case 'custom':
        return { 
          start: new Date(customStartDate), 
          end: new Date(new Date(customEndDate).getTime() + 24 * 60 * 60 * 1000) 
        };
      default:
        return null;
    }
  };

  const dateRange = getDateRange();

  const dateFilteredAdvances = advances.filter(advance => {
    if (!dateRange) return true;
    const advanceDate = new Date(advance.date);
    return advanceDate >= dateRange.start && advanceDate < dateRange.end;
  });

  const [selectedAdvanceIdx, setSelectedAdvanceIdx] = useState(0);
  const advancesBodyRef = useRef<HTMLTableSectionElement>(null);
  const filteredAdvancesRef = useRef<Advance[]>([]);

  const filteredAdvances = dateFilteredAdvances.filter(advance => {
    // Hide advances with 0 balance unless explicitly filtering for 'applied' status
    if (advance.remaining_amount <= 0 && statusFilter !== 'applied') {
      return false;
    }
    const matchesSearch = advance.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         advance.ticket_number.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || advance.status === statusFilter;
    return matchesSearch && matchesStatus;
  });
  filteredAdvancesRef.current = filteredAdvances;

  // Reset idx on filter change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSelectedAdvanceIdx(0); }, [filteredAdvances.length, searchTerm, statusFilter]);

  // Auto-scroll
  useEffect(() => {
    if (!advancesBodyRef.current) return;
    const row = advancesBodyRef.current.querySelector(`[data-advance-idx="${selectedAdvanceIdx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedAdvanceIdx]);

  // Keyboard nav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const list = filteredAdvancesRef.current;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedAdvanceIdx(prev => Math.min(prev + 1, list.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedAdvanceIdx(prev => Math.max(prev - 1, 0)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const totalActive = dateFilteredAdvances.filter(a => a.status === 'active' || a.status === 'partial').reduce((sum, a) => sum + a.remaining_amount, 0);
  const totalApplied = dateFilteredAdvances.reduce((sum, a) => sum + (a.original_amount - a.remaining_amount), 0);

  const getFilterLabel = (filter: DateFilterType) => {
    switch (filter) {
      case 'today': return 'Hoy';
      case 'week': return 'Semana';
      case 'month': return 'Mes';
      case 'all': return 'Todo';
      case 'custom': return 'Personalizado';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-800';
      case 'partial': return 'bg-blue-100 text-blue-800';
      case 'applied': return 'bg-gray-100 text-gray-800';
      case 'cancelled': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'active': return 'Activo';
      case 'partial': return 'Parcial';
      case 'applied': return 'Aplicado';
      case 'cancelled': return 'Cancelado';
      default: return status;
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-4xl lg:max-w-6xl max-h-[95vh] overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-green-500 via-emerald-500 to-teal-500 p-3 sm:p-4 border-b border-green-600">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <DollarSign className="text-white" size={24} />
              <div>
                <h2 className="text-white font-bold text-sm sm:text-lg lg:text-xl">Anticipos de Clientes</h2>
                <p className="text-green-100 text-xs sm:text-sm">Gestión de prepagos y adelantos</p>
              </div>
            </div>
            <button onClick={onClose} className="text-white hover:bg-white hover:text-green-500 rounded-full p-1 transition flex-shrink-0">
              <X size={20} className="sm:w-6 sm:h-6" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex items-center space-x-2 mt-4">
            <button
              onClick={() => setActiveTab('historial')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'historial'
                  ? 'bg-white text-green-600 shadow-md'
                  : 'bg-white/20 text-white hover:bg-white/30'
              }`}
            >
              <History size={16} />
              <span>Historial</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'historial' ? 'bg-green-100 text-green-700' : 'bg-white/30 text-white'
              }`}>
                {advances.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('nuevo')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'nuevo'
                  ? 'bg-white text-blue-600 shadow-md'
                  : 'bg-white/20 text-white hover:bg-white/30'
              }`}
            >
              <Plus size={16} />
              <span>Nuevo Anticipo</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto max-h-[calc(95vh-180px)]">
          
          {activeTab === 'historial' && (
            <>
              {/* Date Filter */}
              <div className="mb-4 bg-gray-50 rounded-lg p-3 border border-gray-200">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center mr-2">
                    <Filter size={16} className="text-gray-500 mr-2" />
                    <span className="text-sm font-medium text-gray-700">Filtrar:</span>
                  </div>
                  
                  <div className="flex flex-wrap gap-2">
                    {(['today', 'week', 'month', 'all'] as DateFilterType[]).map((filter) => (
                      <button
                        key={filter}
                        onClick={() => {
                          setDateFilter(filter);
                          setShowDatePicker(false);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          dateFilter === filter && !showDatePicker
                            ? 'bg-green-500 text-white shadow-sm'
                            : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                        }`}
                      >
                        {getFilterLabel(filter)}
                      </button>
                    ))}
                    
                    <button
                      onClick={() => {
                        setDateFilter('custom');
                        setShowDatePicker(!showDatePicker);
                      }}
                      className={`flex items-center px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        dateFilter === 'custom'
                          ? 'bg-blue-500 text-white shadow-sm'
                          : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      <Calendar size={14} className="mr-1" />
                      Rango
                    </button>
                  </div>
                </div>
                
                {showDatePicker && dateFilter === 'custom' && (
                  <div className="mt-3 p-3 bg-white rounded-lg border border-blue-200">
                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Inicio</label>
                        <input
                          autoComplete="off"
                          type="date"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                          className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Fin</label>
                        <input
                          autoComplete="off"
                          type="date"
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                          className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        onClick={() => setShowDatePicker(false)}
                        className="px-3 py-1.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors text-sm"
                      >
                        Aplicar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 shadow-sm">
                  <div className="flex items-center">
                    <DollarSign className="h-6 w-6 sm:h-8 sm:w-8 text-green-600 mr-2" />
                    <div>
                      <div className="text-lg sm:text-2xl font-bold text-green-600">
                        ${totalActive.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs sm:text-sm text-green-700">Anticipos Disponibles</div>
                    </div>
                  </div>
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 shadow-sm">
                  <div className="flex items-center">
                    <CheckCircle className="h-6 w-6 sm:h-8 sm:w-8 text-blue-600 mr-2" />
                    <div>
                      <div className="text-lg sm:text-2xl font-bold text-blue-600">
                        ${totalApplied.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs sm:text-sm text-blue-700">Anticipos Aplicados</div>
                    </div>
                  </div>
                </div>

                <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 shadow-sm">
                  <div className="flex items-center">
                    <User className="h-6 w-6 sm:h-8 sm:w-8 text-purple-600 mr-2" />
                    <div>
                      <div className="text-lg sm:text-2xl font-bold text-purple-600">{dateFilteredAdvances.length}</div>
                      <div className="text-xs sm:text-sm text-purple-700">Total Registros</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Search and Filter */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
                <div className="relative flex-1 w-full">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                  <input
                    autoComplete="off"
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    placeholder="Buscar por cliente o ticket..."
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                >
                  <option value="">Todos los estados</option>
                  <option value="active">Activos</option>
                  <option value="applied">Aplicados</option>
                  <option value="cancelled">Cancelados</option>
                </select>
              </div>

              {/* Table */}
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[700px]">
                    <thead className="bg-gradient-to-r from-green-100 to-emerald-100 sticky top-0">
                      <tr>
                        <th className="text-left p-3 text-gray-700 font-semibold">Ticket</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                        <th className="text-right p-3 text-gray-700 font-semibold">Original</th>
                        <th className="text-right p-3 text-gray-700 font-semibold">Disponible</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Estado</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                      </tr>
                    </thead>
                    <tbody ref={advancesBodyRef}>
                      {loading ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-gray-500">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500 mx-auto"></div>
                          </td>
                        </tr>
                      ) : filteredAdvances.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-gray-500">
                            <DollarSign className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                            <p>No se encontraron anticipos</p>
                          </td>
                        </tr>
                      ) : (
                        filteredAdvances.map((advance, index) => (
                          <tr
                            key={advance.id}
                            data-advance-idx={index}
                            className={`border-b border-gray-200 transition ${
                              index === selectedAdvanceIdx ? 'bg-blue-100 border-blue-300' : index % 2 === 0 ? 'bg-white hover:bg-green-50' : 'bg-gray-50 hover:bg-green-50'
                            }`}
                          >
                            <td className="p-3 font-mono text-green-600 font-semibold">
                              {advance.ticket_number}
                            </td>
                            <td className="p-3 text-gray-900 font-medium">
                              {advance.client_name}
                            </td>
                            <td className="p-3 text-gray-700">
                              {formatDateMX(advance.date)}
                            </td>
                            <td className="p-3 text-right font-mono text-gray-600">
                              ${advance.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-green-600">
                              ${advance.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                              {activeAdvanceUses(advance.usages) > 0 && (
                                <div className="text-xs text-orange-500 font-normal mt-0.5">
                                  {activeAdvanceUses(advance.usages)} uso(s)
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(advance.status)}`}>
                                {getStatusLabel(advance.status)}
                              </span>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center justify-center space-x-2">
                                {advance.usages.length > 0 && (
                                  <button
                                    onClick={() => setSelectedAdvanceForUsages(advance)}
                                    className="p-1.5 text-purple-600 hover:text-purple-800 hover:bg-purple-100 rounded transition"
                                    title="Ver usos"
                                  >
                                    <Eye size={16} />
                                  </button>
                                )}
                                <button
                                  onClick={() => downloadAdvanceTicket(advance)}
                                  className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded transition"
                                  title="Descargar ticket"
                                >
                                  <Download size={16} />
                                </button>
                                {advance.remaining_amount > 0 && (
                                  <button
                                    onClick={() => openLiquidateModal(advance)}
                                    className="p-1.5 text-orange-600 hover:text-orange-800 hover:bg-orange-100 rounded transition"
                                    title="Liquidar anticipo (entregar efectivo)"
                                  >
                                    <Banknote size={16} />
                                  </button>
                                )}
                                {(advance.status === 'active' || advance.status === 'partial') && (
                                  <button
                                    onClick={() => handleDeleteAdvance(advance.id)}
                                    className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-100 rounded transition"
                                    title="Eliminar"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'nuevo' && (
            <div className="max-w-lg mx-auto">
              {!isCashRegisterOpen && (
                <div className="mb-4 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
                  <p className="text-yellow-800 font-medium">La caja debe estar abierta para registrar anticipos</p>
                </div>
              )}

              <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
                <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center">
                  <Plus className="mr-2 text-green-600" size={20} />
                  Registrar Nuevo Anticipo
                </h3>

                <div className="space-y-4">
                  <div ref={clientDropdownRef}>
                    <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center gap-2">
                      <Users size={16} />
                      Cliente <span className="text-red-500">*</span>
                    </label>
                    
                    {selectedClientName ? (
                      <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                        <div className="flex justify-between items-center">
                          <div>
                            <div className="text-xs text-green-600 font-medium">Cliente seleccionado:</div>
                            <div className="text-sm text-green-800 font-medium">{selectedClientName}</div>
                          </div>
                          <button
                            onClick={handleClearClient}
                            className="text-green-600 hover:text-green-800 text-xs underline"
                            disabled={!isCashRegisterOpen}
                          >
                            Cambiar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <input
                          autoComplete="off"
                          type="text"
                          value={clientSearchTerm}
                          onChange={(e) => {
                            setClientSearchTerm(e.target.value);
                            setShowClientDropdown(true);
                          }}
                          onFocus={() => setShowClientDropdown(true)}
                          className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                          placeholder="Buscar cliente por nombre..."
                          disabled={!isCashRegisterOpen}
                        />
                        
                        {showClientDropdown && (
                          <div className="mt-2 bg-white border border-gray-300 rounded-lg shadow-lg max-h-64 overflow-auto">
                            {filteredClients.length === 0 ? (
                              <div className="p-4 text-center text-gray-500">
                                {clientSearchTerm ? 'No se encontraron clientes' : 'Escribe para buscar clientes'}
                              </div>
                            ) : (
                              <table className="w-full text-sm">
                                <thead className="bg-gray-100 sticky top-0">
                                  <tr>
                                    <th className="text-left px-3 py-2 text-gray-600 font-medium">Cliente</th>
                                    <th className="text-right px-3 py-2 text-gray-600 font-medium">Límite</th>
                                    <th className="text-right px-3 py-2 text-gray-600 font-medium">Saldo</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {filteredClients.map(client => (
                                    <tr
                                      key={client.id}
                                      onClick={() => handleSelectClient(client)}
                                      className="hover:bg-green-50 cursor-pointer border-b border-gray-100 last:border-0"
                                    >
                                      <td className="px-3 py-2 text-gray-800 font-medium">{client.name}</td>
                                      <td className="px-3 py-2 text-right text-blue-600">${(client.credit_limit || 0).toLocaleString('es-MX')}</td>
                                      <td className="px-3 py-2 text-right text-orange-600">${(client.balance || 0).toLocaleString('es-MX')}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Monto <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-gray-500">$</span>
                      <input
                        autoComplete="off"
                        type="number"
                        value={newAdvance.amount || ''}
                        onChange={(e) => setNewAdvance(prev => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))}
                        className="w-full pl-8 pr-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                        placeholder="0.00"
                        min="0"
                        step="0.01"
                        disabled={!isCashRegisterOpen}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Descripción
                    </label>
                    <textarea
                      value={newAdvance.description}
                      onChange={(e) => setNewAdvance(prev => ({ ...prev, description: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
                      rows={3}
                      placeholder="Descripción del anticipo..."
                      disabled={!isCashRegisterOpen}
                    />
                  </div>

                  <button
                    onClick={handleOpenPaymentModal}
                    disabled={saving || !isCashRegisterOpen || !newAdvance.client_id || newAdvance.amount <= 0}
                    className="w-full px-4 py-3 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-lg hover:from-green-600 hover:to-emerald-600 disabled:from-gray-300 disabled:to-gray-400 disabled:cursor-not-allowed transition font-semibold text-lg flex items-center justify-center"
                  >
                    <DollarSign className="mr-2" size={20} />
                    Registrar Anticipo
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Ticket Modal */}
      {showTicket && lastCreatedAdvance && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-sm w-full p-6">
            <div className="text-center mb-4">
              <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-2" />
              <h3 className="text-lg font-bold text-gray-900">Anticipo Registrado</h3>
              <p className="text-gray-600">El anticipo se registró correctamente</p>
            </div>

            <div className="bg-gray-50 rounded-lg p-4 mb-4">
              <div className="text-center">
                <div className="text-sm text-gray-500">Ticket</div>
                <div className="text-lg font-bold text-green-600">{lastCreatedAdvance.ticket_number}</div>
              </div>
              <div className="text-center mt-3">
                <div className="text-sm text-gray-500">Monto</div>
                <div className="text-2xl font-bold text-green-600">
                  ${lastCreatedAdvance.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </div>
              </div>
              <div className="text-center mt-3">
                <div className="text-sm text-gray-500">Cliente</div>
                <div className="font-medium">{lastCreatedAdvance.client_name}</div>
              </div>
            </div>

            <div className="flex space-x-3">
              <button
                onClick={printTicket}
                className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition flex items-center justify-center"
              >
                <Download size={18} className="mr-2" />
                Descargar Ticket
              </button>
              <button
                onClick={() => setShowTicket(false)}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Usages Modal */}
      {selectedAdvanceForUsages && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900">Historial de Uso</h3>
              <button
                onClick={() => setSelectedAdvanceForUsages(null)}
                className="text-gray-500 hover:text-gray-700"
              >
                <X size={20} />
              </button>
            </div>

            <div className="bg-gray-50 rounded-lg p-3 mb-4">
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-600">Ticket:</span>
                <span className="font-mono text-green-600 font-bold">{selectedAdvanceForUsages.ticket_number}</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-sm text-gray-600">Cliente:</span>
                <span className="font-medium">{selectedAdvanceForUsages.client_name}</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-sm text-gray-600">Monto Original:</span>
                <span className="font-mono">${selectedAdvanceForUsages.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-sm text-gray-600">Saldo Disponible:</span>
                <span className="font-mono font-bold text-green-600">${selectedAdvanceForUsages.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>

            <div className="mb-4">
              <h4 className="text-sm font-semibold text-gray-700 mb-2">Movimientos:</h4>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {selectedAdvanceForUsages.usages.map((usage, index) => (
                  <div key={`uso-${index}`} className="flex justify-between items-center bg-orange-50 border border-orange-200 rounded-lg p-3">
                    <div>
                      <div className="font-mono text-sm text-orange-700">Venta #{usage.saleId}</div>
                      <div className="text-xs text-gray-500">{formatDateMX(usage.date)}</div>
                    </div>
                    <div className="font-mono font-bold text-orange-600">
                      -${usage.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                ))}
                {(() => {
                  const desc = selectedAdvanceForUsages.description || '';
                  const liqEntries: { date: string; amount: number }[] = [];
                  const oldMatch = desc.match(/\|LIQUIDADO:([^:]+):([^|]+)/);
                  if (oldMatch) liqEntries.push({ date: oldMatch[1], amount: parseFloat(oldMatch[2]) || 0 });
                  const liqPattern = /\|LIQ:([^:]+):([^|]+)/g;
                  let m;
                  while ((m = liqPattern.exec(desc)) !== null) {
                    liqEntries.push({ date: m[1], amount: parseFloat(m[2]) || 0 });
                  }
                  return liqEntries.map((liq, index) => (
                    <div key={`liq-${index}`} className="flex justify-between items-center bg-blue-50 border border-blue-200 rounded-lg p-3">
                      <div>
                        <div className="font-mono text-sm text-blue-700">Liquidación (efectivo)</div>
                        <div className="text-xs text-gray-500">{liq.date}</div>
                      </div>
                      <div className="font-mono font-bold text-blue-600">
                        -${liq.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div className="bg-gray-100 rounded-lg p-3">
              <div className="flex justify-between items-center">
                <span className="font-medium text-gray-700">Total Utilizado:</span>
                <span className="font-mono font-bold text-orange-600">
                  ${(() => {
                    const totalUsages = selectedAdvanceForUsages.usages.reduce((sum, u) => sum + u.amount, 0);
                    const desc = selectedAdvanceForUsages.description || '';
                    let totalLiq = 0;
                    const oldMatch = desc.match(/\|LIQUIDADO:([^:]+):([^|]+)/);
                    if (oldMatch) totalLiq += parseFloat(oldMatch[2]) || 0;
                    const liqPattern = /\|LIQ:([^:]+):([^|]+)/g;
                    let m;
                    while ((m = liqPattern.exec(desc)) !== null) totalLiq += parseFloat(m[2]) || 0;
                    return (totalUsages + totalLiq).toLocaleString('es-MX', { minimumFractionDigits: 2 });
                  })()}
                </span>
              </div>
            </div>

            <button
              onClick={() => setSelectedAdvanceForUsages(null)}
              className="w-full mt-4 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* PAYMENT MODAL - Similar to Cobrar Abono */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden">
            {/* Payment Modal Header */}
            <div className="bg-gradient-to-r from-green-500 to-green-600 p-4">
              <div className="flex justify-between items-center">
                <h3 className="text-white font-bold text-lg">Cobrar Anticipo</h3>
                <button onClick={() => setShowPaymentModal(false)} className="text-white hover:bg-white/20 rounded-full p-1">
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto max-h-[calc(90vh-200px)]">
              {/* Total Display */}
              <div className="text-right mb-4">
                <span className="text-gray-600">TOTAL ANTICIPO:</span>
                <span className="ml-2 text-2xl font-bold text-gray-900">${newAdvance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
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

                {/* CHEQUE */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-medium text-gray-700">CHEQUE</label>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Monto</label>
                      <input
                        autoComplete="off"
                        type="number"
                        value={paymentData.cheque.monto || ''}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, monto: parseFloat(e.target.value) || 0 }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-right text-sm"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Banco Emisor</label>
                      <input
                        autoComplete="off"
                        type="text"
                        value={paymentData.cheque.banco_emisor}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, banco_emisor: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                        placeholder="Ej: BBVA"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">No. Cuenta Pago</label>
                      <input
                        autoComplete="off"
                        type="text"
                        value={paymentData.cheque.numero_cuenta_pago}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, numero_cuenta_pago: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                        placeholder="Número del cheque"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Cuenta Receptora</label>
                      <select
                        value={paymentData.cheque.cuenta_receptora_id}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          cheque: { ...prev.cheque, cuenta_receptora_id: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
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
                  <div className="text-xs text-gray-500 mt-1">No afecta efectivo en caja</div>
                </div>

                {/* TRANSFERENCIA */}
                <div className="bg-gray-50 p-3 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-medium text-gray-700">TRANSFERENCIA</label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Monto</label>
                      <input
                        autoComplete="off"
                        type="number"
                        value={paymentData.transferencia.monto || ''}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          transferencia: { ...prev.transferencia, monto: parseFloat(e.target.value) || 0 }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-right text-sm"
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Banco Emisor</label>
                      <select
                        value={paymentData.transferencia.banco_emisor}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          transferencia: { ...prev.transferencia, banco_emisor: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                      >
                        <option value="">Seleccione banco</option>
                        <option value="BBVA">BBVA</option>
                        <option value="Santander">Santander</option>
                        <option value="Banorte">Banorte</option>
                        <option value="HSBC">HSBC</option>
                        <option value="Banamex">Banamex</option>
                        <option value="Scotiabank">Scotiabank</option>
                        <option value="Otro">Otro</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Cuenta Receptora</label>
                      <select
                        value={paymentData.transferencia.cuenta_receptora_id}
                        onChange={(e) => setPaymentData(prev => ({
                          ...prev,
                          transferencia: { ...prev.transferencia, cuenta_receptora_id: e.target.value }
                        }))}
                        className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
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
                  <div className="text-xs text-gray-500 mt-1">No afecta efectivo en caja</div>
                </div>
              </div>
            </div>

            {/* Payment Modal Footer */}
            <div className="border-t border-gray-200 p-4 bg-gray-50">
              <div className="flex justify-between items-center mb-3">
                <span className="text-gray-700">POR PAGAR:</span>
                <span className={`text-xl font-bold ${porPagar > 0 ? 'text-red-600' : 'text-green-600'}`}>
                  ${porPagar.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between items-center mb-4">
                <span className="text-gray-700">CAMBIO:</span>
                <span className="text-xl font-bold text-green-600">
                  ${cambio.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowPaymentModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-100 transition"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleProcessAnticipo}
                  disabled={porPagar > 0 || saving}
                  className="flex-1 px-4 py-2 bg-green-500 hover:bg-green-600 disabled:bg-gray-400 text-white rounded-lg font-medium transition flex items-center justify-center"
                >
                  {saving ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Procesando...
                    </>
                  ) : (
                    'Aceptar'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Liquidate Confirmation Modal */}
      {showLiquidateModal && advanceToLiquidate && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[70] p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900 flex items-center">
                <Banknote className="mr-2 text-orange-600" size={24} />
                Liquidar Anticipo
              </h3>
              <button
                onClick={() => {
                  setShowLiquidateModal(false);
                  setAdvanceToLiquidate(null);
                }}
                className="text-gray-500 hover:text-gray-700"
              >
                <X size={20} />
              </button>
            </div>

            <div className="bg-orange-50 border border-orange-200 rounded-lg p-4 mb-4">
              <p className="text-orange-800 text-sm">
                <strong>Atención:</strong> Al liquidar este anticipo, se entregará el saldo disponible en efectivo al cliente. 
                Este monto se restará del efectivo esperado en caja y se registrará como gasto en el ERP.
              </p>
            </div>

            {showInsufficientFundsWarning && (
              <div className="bg-red-50 border-2 border-red-300 rounded-lg p-4 mb-4">
                <p className="text-red-800 text-sm font-bold mb-2">
                  ⚠️ ADVERTENCIA: Fondos Insuficientes
                </p>
                <p className="text-red-700 text-sm">
                  El efectivo esperado en caja (<span className="font-bold">${expectedCashAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>) 
                  es menor que el monto a liquidar (<span className="font-bold">${advanceToLiquidate.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>).
                </p>
                <p className="text-red-600 text-xs mt-2">
                  Puede continuar si está seguro, pero el efectivo esperado quedará en negativo.
                </p>
              </div>
            )}

            <div className="bg-gray-50 rounded-lg p-4 mb-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-gray-600">Ticket:</span>
                <span className="font-mono font-bold text-green-600">{advanceToLiquidate.ticket_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Cliente:</span>
                <span className="font-medium">{advanceToLiquidate.client_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Monto Original:</span>
                <span className="font-mono">${advanceToLiquidate.original_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Saldo Disponible:</span>
                <span className="font-mono font-bold text-green-600">
                  ${advanceToLiquidate.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="border-t border-gray-200 pt-3 mt-2">
                <label className="block text-gray-700 font-medium mb-2">Monto a Liquidar:</label>
                <div className="flex items-center gap-2">
                  <span className="text-xl font-bold text-gray-600">$</span>
                  <input
                    autoComplete="off"
                    type="number"
                    value={liquidateAmount || ''}
                    onChange={(e) => handleLiquidateAmountChange(parseFloat(e.target.value) || 0)}
                    max={advanceToLiquidate.remaining_amount}
                    min={0}
                    step="0.01"
                    className="flex-1 px-3 py-2 border-2 border-orange-300 rounded-lg text-right text-lg font-mono font-bold focus:border-orange-500 focus:ring-2 focus:ring-orange-200 outline-none"
                    placeholder="0.00"
                  />
                  <button
                    type="button"
                    onClick={() => handleLiquidateAmountChange(advanceToLiquidate.remaining_amount)}
                    className="px-3 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 text-sm rounded-lg transition"
                  >
                    Todo
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Ingrese el monto que desea liquidar (máximo: ${advanceToLiquidate.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })})
                </p>
              </div>
            </div>

            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mb-4">
              <p className="text-yellow-800 text-sm">
                <strong>Resultado de esta operación:</strong>
              </p>
              <ul className="text-yellow-700 text-sm mt-1 list-disc list-inside">
                <li>Efectivo esperado: <span className="font-bold">-${liquidateAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span></li>
                <li>Gasto en ERP: <span className="font-bold">+${liquidateAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span></li>
                {liquidateAmount < advanceToLiquidate.remaining_amount && liquidateAmount > 0 && (
                  <li>Saldo restante: <span className="font-bold text-green-600">${(advanceToLiquidate.remaining_amount - liquidateAmount).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span></li>
                )}
              </ul>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowLiquidateModal(false);
                  setAdvanceToLiquidate(null);
                }}
                disabled={liquidating}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-100 transition disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={handleLiquidateAdvance}
                disabled={liquidating || liquidateAmount <= 0}
                className="flex-1 px-4 py-2 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-400 text-white rounded-lg font-medium transition flex items-center justify-center"
              >
                {liquidating ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Procesando...
                  </>
                ) : (
                  <>
                    <Banknote size={18} className="mr-2" />
                    Liquidar ${liquidateAmount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
