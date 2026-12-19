import React, { useState, useEffect, useRef } from 'react';
import { X, DollarSign, Plus, Calendar, Building2, Vault, Receipt, ChevronLeft, ChevronRight, Filter, TrendingUp, Ban } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { getMexicoCityDate, getMexicoCityDateString, formatDateMX, toDateString } from '../../utils/timezone';
import { centerText, wrapText, TICKET_WIDTH } from '../../utils/ticketItems';
import { newId } from '../../utils/ids';
import { getRegisterCash } from '../../utils/registerCash';
import { registerBankMovement, reverseBankMovement, BankAccountRef } from '../../utils/bankMovement';
import { confirmDialog } from '../Common/AppDialogs';
import { creditPaymentReference, reverseCreditPayment } from '../../utils/creditPaymentReversal';
import { expenseConceptWithPerson } from '../../utils/expenseConcept';

type DateFilterType = 'today' | 'week' | 'month' | 'custom' | 'all';

interface CashMovement {
  id: string;
  fecha: string;
  tipo: 'caja_mayor' | 'deposito_bancario' | 'gasto' | 'pago_proveedor' | 'prestamo' | 'traspaso_caja' | 'otros' | 'ingreso';
  monto: number;
  cargo: string;
  numero_caja: string;
  descripcion: string;
  usuario: string;
  created_at: string;
  estatus?: boolean;
}

interface POSCashMovementsModalProps {
  onClose: () => void;
  cashRegisterId: string | null;
  cashRegisterNumero: string | null;
}

type TabType = 'gastos' | 'boveda' | 'ingreso' | 'cancelados';

type TipoMovimiento = 'deposito_bancario' | 'gasto' | 'otros' | 'pago_proveedor' | 'prestamo' | 'traspaso_caja';
type TipoIngreso = 'otros_ingreso' | 'pago_prestamo' | 'traspaso_caja_ingreso';

const TIPOS_MOVIMIENTO: { value: TipoMovimiento; label: string }[] = [
  { value: 'deposito_bancario', label: 'Depósito Bancario' },
  { value: 'gasto', label: 'Gasto' },
  { value: 'otros', label: 'Otros' },
  { value: 'pago_proveedor', label: 'Pago Proveedor' },
  { value: 'prestamo', label: 'Préstamo' },
  { value: 'traspaso_caja', label: 'Traspaso Caja' }
];

const TIPOS_INGRESO: { value: TipoIngreso; label: string }[] = [
  { value: 'otros_ingreso', label: 'Otros' },
  { value: 'pago_prestamo', label: 'Pago Préstamo' },
  { value: 'traspaso_caja_ingreso', label: 'Traspaso Caja' }
];

const CATEGORIAS_GASTO: string[] = [
  'AGUA',
  'ALMUERZOS',
  'APORTACIÓN CENTRAL DE ABASTOS',
  'ARTÍCULOS DE LIMPIEZA: ESCOBA, JABÓN, PINO, CLORO, JABÓN PARA MANOS',
  'AZÚCAR',
  'BASURA',
  'BOLSA',
  'BOTAS DE TRABAJO',
  'BOTIQUÍN MÉDICO',
  'CAFÉ',
  'COMBUSTIBLE: GAS, DIÉSEL, GASOLINA',
  'EQUIPO DE OFICINA',
  'EQUIPO DE VIDEO VIGILANCIA',
  'ESTACIONAMIENTOS',
  'HERRAMIENTA',
  'INTERNET',
  'LONAS PARA VEHÍCULOS DE CARGA',
  'LUZ',
  'MANTENIMIENTO DE HERRAMIENTAS DE TRABAJO: MONTACARGAS, DIABLITOS, ELEVADOR',
  'MANTENIMIENTO DE REFRIGERADORES',
  'NEUMÁTICOS',
  'PAPEL HIGIÉNICO',
  'PAPEL PARA EMPACAR',
  'PAPELERÍA',
  'PLOMERO',
  'PUBLICIDAD',
  'SERVICIO MECÁNICO DE AUTOS',
  'SUELDOS',
  'TAXI',
  'TELÉFONOS',
  'UNIFORMES',
  'VELADOR',
  'FLETE'
];

export function POSCashMovementsModal({ onClose, cashRegisterId, cashRegisterNumero }: POSCashMovementsModalProps) {
  const { user } = useAuth();
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('gastos');

  // Use props from POSLayout so numero_caja always matches what POSCashModal queries
  const currentCashRegister = cashRegisterNumero;
  const currentCashRegisterId = cashRegisterId;
  const hasOpenCashRegister = !!cashRegisterId;
  
  // Date filter states
  const [dateFilter, setDateFilter] = useState<DateFilterType>('today');
  const [customStartDate, setCustomStartDate] = useState<string>(getMexicoCityDateString());
  const [customEndDate, setCustomEndDate] = useState<string>(getMexicoCityDateString());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // El estado de React tarda en actualizarse; esta marca bloquea el segundo clic al instante.
  const submittingRef = useRef(false);
  const operationId = useRef(newId());
  const [bankAccounts, setBankAccounts] = useState<BankAccountRef[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);

  const [newMovement, setNewMovement] = useState({
    monto: 0,
    tipo_movimiento: 'gasto' as TipoMovimiento | '',
    tipo_ingreso: '' as TipoIngreso | '',
    categoria_gasto: '',
    cargo: '',
    descripcion: '',
    persona_recibio: '',
    persona_gasto: '',
    cuenta_id: '',
    proveedor: ''
  });

  const openMovementForm = () => {
    setNewMovement({
      monto: 0,
      tipo_movimiento: activeTab === 'gastos' ? 'gasto' : '',
      tipo_ingreso: '',
      categoria_gasto: '',
      cargo: '',
      descripcion: '',
      persona_recibio: '',
      persona_gasto: '',
      cuenta_id: '',
      proveedor: ''
    });
    operationId.current = newId();
    setShowForm(true);
  };
  
  // Helper function to get date range based on filter type
  const getDateRange = (filter: DateFilterType): { start: Date; end: Date } | null => {
    const today = getMexicoCityDate();
    today.setHours(0, 0, 0, 0);
    const endOfToday = getMexicoCityDate();
    endOfToday.setHours(23, 59, 59, 999);
    
    switch (filter) {
      case 'today':
        return { start: today, end: endOfToday };
      case 'week': {
        const weekStart = new Date(today);
        const dayOfWeek = weekStart.getDay();
        weekStart.setDate(weekStart.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1)); // Start on Monday
        return { start: weekStart, end: endOfToday };
      }
      case 'month': {
        const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
        return { start: monthStart, end: endOfToday };
      }
      case 'custom': {
        return {
          start: new Date(`${customStartDate}T00:00:00`),
          end: new Date(`${customEndDate}T23:59:59`)
        };
      }
      case 'all':
      default:
        return null;
    }
  };
  
  const getFilterLabel = (filter: DateFilterType): string => {
    switch (filter) {
      case 'today': return 'Hoy';
      case 'week': return 'Esta Semana';
      case 'month': return 'Este Mes';
      case 'custom': return 'Personalizado';
      case 'all': return 'Todo';
      default: return '';
    }
  };

  useEffect(() => {
    fetchMovements();
    supabase.from('bank_accounts').select('id, banco, numero_cuenta, saldo').eq('activa', true).order('banco')
      .then(({ data }: any) => setBankAccounts(data || []));
    supabase.from('suppliers').select('id, name').order('name')
      .then(({ data }: any) => setSuppliers(data || []));
  }, []);

  const fetchMovements = async () => {
    try {
      const { data, error } = await supabase
        .from('cash_movements')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedMovements: CashMovement[] = data.map(item => ({
        id: item.id,
        fecha: item.fecha,
        tipo: item.tipo,
        monto: item.monto,
        cargo: item.cargo,
        numero_caja: item.numero_caja,
        descripcion: (item.descripcion || '').replace(/\|TOTAL:[\d.]+/, '').trim(),
        usuario: item.usuario,
        created_at: item.created_at,
        estatus: item.estatus !== false
      }));
      
      setMovements(formattedMovements);
    } catch (err) {
      console.error('Error fetching cash movements:', err);
      setMovements([]);
    } finally {
      setLoading(false);
    }
  };

  const downloadMovementTicket = (movement: CashMovement, personaRecibio?: string) => {
    const isVault = movement.tipo === 'caja_mayor';
    // Los ingresos se guardan con monto negativo y con "INGRESO:" al inicio del cargo.
    const isIncome = !isVault && ((movement.cargo || '').startsWith('INGRESO:') || movement.monto < 0);
    const tipoTexto = isVault ? 'MOVIMIENTO A BÓVEDA' : isIncome ? 'INGRESO DE EFECTIVO' : 'GASTO / SALIDA DE EFECTIVO';
    const now = new Date();
    const dateStr = getMexicoCityDateString().replace(/-/g, '');
    const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '');
    const cargo = movement.cargo || '';
    const monto = Math.abs(movement.monto).toLocaleString('es-MX', { minimumFractionDigits: 2 });
    // La descripción solo se imprime si no viene ya dentro del cargo.
    const descripcion = (movement.descripcion || '').trim();
    const showDescripcion = descripcion !== '' && !cargo.includes(descripcion);

    // Ticket compacto: sin renglones vacíos y del mismo ancho que los demás tickets.
    const ticketContent = [
      centerText('DURAN ERP - MOVIMIENTO DE EFECTIVO'),
      '='.repeat(TICKET_WIDTH),
      `TIPO: ${tipoTexto}`,
      `FECHA: ${formatDateMX(movement.fecha)}   HORA: ${new Date(movement.created_at).toLocaleTimeString('es-MX')}`,
      `CAJA: ${movement.numero_caja}`,
      `USUARIO: ${movement.usuario}`,
      '-'.repeat(TICKET_WIDTH),
      ...wrapText(`CARGO: ${cargo}`),
      `MONTO: $${monto}`,
      ...(showDescripcion ? wrapText(`DESCRIPCION: ${descripcion}`) : []),
      ...(isVault && personaRecibio ? wrapText(`RECIBIÓ: ${personaRecibio}`) : []),
      '='.repeat(TICKET_WIDTH),
      centerText('COMPROBANTE DE MOVIMIENTO')
    ].join('\n') + '\n';

    // Create and download .txt file with ffd suffix
    const blob = new Blob([ticketContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `movimiento_${dateStr}_${timeStr}_ffd.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCreateMovement = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await createMovement();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const createMovement = async () => {

    if (!hasOpenCashRegister || !currentCashRegister) {
      alert('Error: No hay una caja abierta. Debe abrir una caja antes de registrar movimientos.');
      return;
    }

    // Validation for gastos tab
    if (activeTab === 'gastos') {
      if (!newMovement.tipo_movimiento) {
        alert('Por favor seleccione el tipo de movimiento');
        return;
      }
      if (newMovement.tipo_movimiento === 'gasto' && !newMovement.categoria_gasto) {
        alert('Por favor seleccione la categoría de gasto');
        return;
      }
      if (newMovement.tipo_movimiento === 'deposito_bancario' && bankAccounts.length > 0 && !newMovement.cuenta_id) {
        alert('Por favor seleccione la cuenta donde se depositó');
        return;
      }
      if (newMovement.tipo_movimiento === 'pago_proveedor' && !newMovement.proveedor.trim()) {
        alert('Por favor seleccione el proveedor');
        return;
      }
      if (newMovement.monto <= 0) {
        alert('Por favor ingrese un monto válido');
        return;
      }
    } else if (activeTab === 'ingreso') {
      if (!newMovement.tipo_ingreso) {
        alert('Por favor seleccione el tipo de ingreso');
        return;
      }
      if (newMovement.monto <= 0) {
        alert('Por favor ingrese un monto válido');
        return;
      }
    } else {
      if (!newMovement.cargo.trim() || newMovement.monto <= 0) {
        alert('Por favor complete todos los campos requeridos');
        return;
      }
    }

    // Gastos y bóveda no pueden superar el efectivo que hay en la caja.
    if (activeTab !== 'ingreso') {
      const cashInfo = currentCashRegisterId ? await getRegisterCash(currentCashRegisterId) : null;
      if (cashInfo && newMovement.monto > cashInfo.expectedCash + 0.005) {
        const available = cashInfo.expectedCash.toLocaleString('es-MX', { minimumFractionDigits: 2 });
        alert(`No se puede registrar el movimiento.\n\nEl monto ($${newMovement.monto.toLocaleString('es-MX', { minimumFractionDigits: 2 })}) supera el efectivo disponible en caja ($${available}).`);
        return;
      }
    }

    // Determine tipo and cargo based on form
    let tipoMovimiento: string;
    let cargoFinal: string;
    let montoFinal: number = newMovement.monto;
    const account = newMovement.tipo_movimiento === 'deposito_bancario'
      ? bankAccounts.find(b => b.id === newMovement.cuenta_id)
      : undefined;
    
    if (activeTab === 'boveda') {
      tipoMovimiento = 'caja_mayor';
      cargoFinal = newMovement.cargo;
    } else if (activeTab === 'ingreso') {
      // Use 'otros' as the DB tipo since 'ingreso' is not in the DB constraint
      // But prefix cargo with "INGRESO:" to identify it as an income entry
      tipoMovimiento = 'otros';
      const tipoLabel = TIPOS_INGRESO.find(t => t.value === newMovement.tipo_ingreso)?.label || 'Ingreso';
      cargoFinal = `INGRESO: ${tipoLabel}` + (newMovement.descripcion ? ` - ${newMovement.descripcion}` : '');
      montoFinal = -newMovement.monto; // Negative because it INCREASES expected cash (opposite of expenses)
    } else {
      tipoMovimiento = newMovement.tipo_movimiento || 'gasto';
      // For gastos, use categoria as cargo; for others use tipo label + descripcion
      if (newMovement.tipo_movimiento === 'gasto') {
        // Con la persona que hizo el gasto: "ALMUERZOS-EMILIANO".
        cargoFinal = expenseConceptWithPerson(newMovement.categoria_gasto, newMovement.persona_gasto);
      } else {
        const tipoLabel = TIPOS_MOVIMIENTO.find(t => t.value === newMovement.tipo_movimiento)?.label || '';
        const detalle = account
          ? `${account.banco} ${account.numero_cuenta}`.trim()
          : newMovement.tipo_movimiento === 'pago_proveedor' ? newMovement.proveedor.trim() : '';
        cargoFinal = [tipoLabel, detalle, newMovement.descripcion.trim()].filter(Boolean).join(' - ');
      }
    }

    try {
      const { data, error } = await supabase
        .from('cash_movements')
        .insert({
          id: operationId.current,
          fecha: getMexicoCityDateString(),
          tipo: tipoMovimiento,
          monto: montoFinal,
          cargo: cargoFinal,
          numero_caja: currentCashRegister,
          descripcion: newMovement.descripcion,
          usuario: user?.name || 'Usuario POS',
          created_at: new Date().toISOString(),
          estatus: true
        })
        .select()
        .single();

      // 23505: esta misma operación ya quedó registrada (clic o reintento repetido).
      if (error?.code === '23505') {
        setShowForm(false);
        fetchMovements();
        return;
      }
      if (error) throw error;
      operationId.current = newId();

      const formattedMovement: CashMovement = {
        id: data.id,
        fecha: data.fecha,
        tipo: data.tipo,
        monto: data.monto,
        cargo: data.cargo,
        numero_caja: data.numero_caja,
        descripcion: data.descripcion,
        usuario: data.usuario,
        created_at: data.created_at,
        estatus: true
      };

      if (account) {
        const registered = await registerBankMovement({
          id: data.id,
          account,
          tipo: 'deposito',
          monto: montoFinal,
          concepto: `Depósito desde caja${newMovement.descripcion ? ` - ${newMovement.descripcion}` : ''}`,
          referencia: data.usuario
        });
        if (!registered) alert('El depósito salió de la caja, pero no se pudo registrar en Movimientos Bancarios. Captúrelo en el ERP.');
      }

      // Sync POS cash outflows to ERP expenses table (excluding traspaso_caja and deposito_bancario)
      if (
        activeTab === 'gastos' &&
        montoFinal > 0 &&
        tipoMovimiento !== 'traspaso_caja' &&
        tipoMovimiento !== 'deposito_bancario'
      ) {
        const expenseCategory =
          tipoMovimiento === 'gasto'
            ? (newMovement.categoria_gasto || 'Gasto de Caja')
            : getTipoLabel(tipoMovimiento, cargoFinal);
        const { error: expenseError } = await supabase
          .from('expenses')
          .insert({
            id: data.id, // mismo id que el movimiento: al cancelarlo también se quita el gasto
            concept: cargoFinal,
            amount: montoFinal,
            date: data.fecha,
            category: expenseCategory,
            bank_account: currentCashRegister,
            description: newMovement.descripcion || `Movimiento de caja (${currentCashRegister}) - ${cargoFinal}`,
            created_by: user?.id || null
          });
        if (expenseError) {
          console.error('Error syncing cash movement to ERP expenses:', expenseError);
          alert('El movimiento salió de la caja, pero no se pudo copiar al Registro de Gastos del ERP. Captúrelo ahí.');
        }
      }

      downloadMovementTicket(formattedMovement, activeTab === 'boveda' ? newMovement.persona_recibio : undefined);

      setMovements(prev => [formattedMovement, ...prev]);
      setNewMovement({
        monto: 0,
        tipo_movimiento: 'gasto',
        tipo_ingreso: '',
        categoria_gasto: '',
        cargo: '',
        descripcion: '',
        persona_recibio: '',
        persona_gasto: '',
        cuenta_id: '',
        proveedor: ''
      });
      setShowForm(false);
    } catch (err) {
      console.error('Error creating cash movement:', err);
      alert(`Error al registrar el ${activeTab === 'boveda' ? 'movimiento a bóveda' : 'movimiento'}`);
    }
  };

  const getTipoLabel = (tipo: string, cargo?: string) => {
    if (cargo?.startsWith('INGRESO:')) return 'Ingreso';
    if (cargo === 'Anticipo de Cliente') return 'Anticipo';
    switch (tipo) {
      case 'caja_mayor': return 'Bóveda';
      case 'deposito_bancario': return 'Depósito Bancario';
      case 'gasto': return 'Gasto';
      case 'pago_proveedor': return 'Pago Proveedor';
      case 'prestamo': return 'Préstamo';
      case 'traspaso_caja': return 'Traspaso Caja';
      case 'otros': return 'Otros';
      default: return tipo;
    }
  };

  const getTipoColor = (tipo: string, cargo?: string) => {
    if (cargo?.startsWith('INGRESO:')) return 'bg-green-100 text-green-800';
    if (cargo === 'Anticipo de Cliente') return 'bg-green-100 text-green-800';
    switch (tipo) {
      case 'caja_mayor': return 'bg-indigo-100 text-indigo-800';
      case 'deposito_bancario': return 'bg-green-100 text-green-800';
      case 'gasto': return 'bg-red-100 text-red-800';
      case 'pago_proveedor': return 'bg-orange-100 text-orange-800';
      case 'prestamo': return 'bg-purple-100 text-purple-800';
      case 'traspaso_caja': return 'bg-yellow-100 text-yellow-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const handleCancelMovement = async (movement: CashMovement) => {
    const isIncomeEntry = movement.cargo?.startsWith('INGRESO:') || movement.monto < 0;
    const isBoveda = movement.tipo === 'caja_mayor';
    const abonoRef = movement.cargo === 'Abono a Crédito' ? creditPaymentReference(movement.descripcion) : null;
    const tipoTexto = abonoRef ? 'abono a crédito' : isBoveda ? 'bóveda' : isIncomeEntry ? 'ingreso' : 'gasto';
    
    const accepted = await confirmDialog({
      title: 'Cancelar movimiento',
      message: `¿Está seguro de cancelar este movimiento de ${tipoTexto} por $${Math.abs(movement.monto).toLocaleString('es-MX')}?\n\nEsto revertirá el monto correspondiente y se moverá a la pestaña Cancelados.${abonoRef ? `\n\nEl abono ${abonoRef} se quitará de las ventas: volverán a quedar pendientes de pago y el saldo regresará al cliente.` : ''}`,
      confirmLabel: 'Sí, cancelar movimiento',
      cancelLabel: 'No',
      danger: true
    });
    if (!accepted || submittingRef.current) return;
    submittingRef.current = true;

    try {
      const { data: cancelled, error: updateError } = await supabase
        .from('cash_movements')
        .update({ estatus: false })
        .eq('id', movement.id)
        .neq('estatus', false)
        .select('id');

      if (updateError) throw updateError;
      if (!cancelled?.length) {
        alert('Este movimiento ya estaba cancelado.');
        fetchMovements();
        return;
      }

      // Un abono cancelado debe regresar la nota al cliente.
      let abonoNote = '';
      if (abonoRef) {
        const reversal = await reverseCreditPayment(abonoRef);
        abonoNote = reversal.sales
          ? `\n\nSe revirtió el abono ${abonoRef}: ${reversal.sales} venta(s) volvieron a pendiente por $${reversal.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}.`
            + (reversal.registerAdjusted ? '' : '\nLa caja donde se cobró ya está cerrada: ajuste el corte manualmente.')
            + (reversal.manualMethods.length ? `\nRevise a mano lo pagado con: ${reversal.manualMethods.join(', ')}.` : '')
          : `\n\nNo se encontraron pagos con el folio ${abonoRef}.`;
      }

      // El gasto del ERP y el movimiento del banco llevan el mismo id.
      await supabase.from('expenses').delete().eq('id', movement.id);
      if (movement.tipo === 'deposito_bancario') {
        await reverseBankMovement(movement.id, newId(), `Cancelación de ${movement.cargo}`);
      }

      setMovements(prev => prev.map(m => m.id === movement.id ? { ...m, estatus: false } : m));
      alert(`Movimiento de ${tipoTexto} cancelado y revertido exitosamente.${abonoNote}`);
    } catch (err) {
      console.error('Error cancelling movement:', err);
      alert('Error al cancelar el movimiento');
    } finally {
      submittingRef.current = false;
    }
  };

  // Apply date filter first - compare dates as strings (YYYY-MM-DD format) to avoid timezone issues
  const dateRange = getDateRange(dateFilter);
  const dateFilteredMovements = dateRange 
    ? movements.filter(m => {
        // fecha is already in YYYY-MM-DD format from Mexico timezone
        const movementDateStr = m.fecha;
        // Convert dateRange dates to YYYY-MM-DD strings for comparison
        const startStr = toDateString(dateRange.start);
        const endStr = toDateString(dateRange.end);
        return movementDateStr >= startStr && movementDateStr <= endStr;
      })
    : movements;
  
  // Helper to check if movement is an income entry (identified by INGRESO: prefix in cargo)
  const isIncome = (m: CashMovement) => m.cargo?.startsWith('INGRESO:') || m.monto < 0 || m.cargo === 'Anticipo de Cliente';
  
  // Then apply tab filter
  const filteredMovements = dateFilteredMovements.filter(m => {
    if (activeTab === 'cancelados') return m.estatus === false;
    if (activeTab === 'boveda') return m.tipo === 'caja_mayor' && m.estatus !== false;
    if (activeTab === 'ingreso') return isIncome(m) && m.tipo !== 'caja_mayor' && m.monto !== 0 && m.estatus !== false;
    // gastos tab includes all movement types except caja_mayor and ingresos; exclude zero-amount entries
    return m.tipo !== 'caja_mayor' && !isIncome(m) && m.monto !== 0 && m.estatus !== false;
  });

  // Calculate totals from date-filtered active movements (excluding cancelled)
  const activeMovements = dateFilteredMovements.filter(m => m.estatus !== false);
  const gastos = activeMovements.filter(m => m.tipo !== 'caja_mayor' && !isIncome(m) && m.monto > 0).reduce((sum, m) => sum + m.monto, 0);
  const boveda = activeMovements.filter(m => m.tipo === 'caja_mayor').reduce((sum, m) => sum + m.monto, 0);
  const ingresos = activeMovements.filter(m => isIncome(m) && m.tipo !== 'caja_mayor').reduce((sum, m) => sum + Math.abs(m.monto), 0);
  const balance = ingresos - gastos - boveda; // entradas menos salidas

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-6xl max-h-[95vh] overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-4 border-b border-orange-600">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <h2 className="text-white font-bold text-xl">Movimientos de Efectivo</h2>
              {hasOpenCashRegister ? (
                <span className="bg-white bg-opacity-20 text-white text-sm px-3 py-1 rounded-full">
                  {currentCashRegister}
                </span>
              ) : (
                <span className="bg-red-600 text-white text-sm px-3 py-1 rounded-full">
                  Sin caja abierta
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto max-h-[calc(95vh-120px)]">
          {/* Date Filter Section */}
          <div className="mb-6 bg-gray-50 rounded-lg p-4 border border-gray-200">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center mr-2">
                <Filter size={18} className="text-gray-500 mr-2" />
                <span className="text-sm font-medium text-gray-700">Filtrar por:</span>
              </div>
              
              <div className="flex flex-wrap gap-2">
                {(['today', 'week', 'month', 'all'] as DateFilterType[]).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => {
                      setDateFilter(filter);
                      setShowDatePicker(false);
                    }}
                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                      dateFilter === filter && !showDatePicker
                        ? 'bg-orange-500 text-white shadow-md'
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
                  className={`flex items-center px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    dateFilter === 'custom'
                      ? 'bg-blue-500 text-white shadow-md'
                      : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                  }`}
                >
                  <Calendar size={16} className="mr-2" />
                  Personalizado
                </button>
              </div>
              
              {/* Date Range Display */}
              {dateFilter !== 'all' && (
                <div className="ml-auto text-sm text-gray-600 bg-white px-3 py-1.5 rounded-lg border border-gray-200">
                  {dateFilter === 'custom' ? (
                    <span>
                      {formatDateMX(customStartDate)} - {formatDateMX(customEndDate)}
                    </span>
                  ) : (
                    <span>
                      {dateRange && (
                        <>
                          {formatDateMX(dateRange.start)} - {formatDateMX(dateRange.end)}
                        </>
                      )}
                    </span>
                  )}
                </div>
              )}
            </div>
            
            {/* Custom Date Picker */}
            {showDatePicker && dateFilter === 'custom' && (
              <div className="mt-4 p-4 bg-white rounded-lg border border-blue-200 shadow-sm">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Fecha Inicio</label>
                    <input
                      autoComplete="off"
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Fecha Fin</label>
                    <input
                      autoComplete="off"
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <button
                    onClick={() => setShowDatePicker(false)}
                    className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
                  >
                    Aplicar
                  </button>
                </div>
                
                {/* Quick date presets */}
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="text-xs text-gray-500 mr-2">Accesos rápidos:</span>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const yesterday = new Date(today);
                      yesterday.setDate(yesterday.getDate() - 1);
                      setCustomStartDate(toDateString(yesterday));
                      setCustomEndDate(toDateString(yesterday));
                    }}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-600 rounded hover:bg-gray-200"
                  >
                    Ayer
                  </button>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const lastWeek = new Date(today);
                      lastWeek.setDate(lastWeek.getDate() - 7);
                      setCustomStartDate(toDateString(lastWeek));
                      setCustomEndDate(toDateString(today));
                    }}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-600 rounded hover:bg-gray-200"
                  >
                    Últimos 7 días
                  </button>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const last30 = new Date(today);
                      last30.setDate(last30.getDate() - 30);
                      setCustomStartDate(toDateString(last30));
                      setCustomEndDate(toDateString(today));
                    }}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-600 rounded hover:bg-gray-200"
                  >
                    Últimos 30 días
                  </button>
                  <button
                    onClick={() => {
                      const today = new Date();
                      const firstDayLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
                      const lastDayLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
                      setCustomStartDate(toDateString(firstDayLastMonth));
                      setCustomEndDate(toDateString(lastDayLastMonth));
                    }}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-600 rounded hover:bg-gray-200"
                  >
                    Mes anterior
                  </button>
                </div>
              </div>
            )}
          </div>
          
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex items-center">
                <DollarSign className="h-8 w-8 text-blue-600 mr-3" />
                <div>
                  <div className="text-2xl font-bold text-blue-600">
                    {balance < 0 ? '-' : ''}${Math.abs(balance).toLocaleString('es-MX')}
                  </div>
                  <div className="text-sm text-blue-700">Entradas menos salidas</div>
                </div>
              </div>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-lg p-4">
              <div className="flex items-center">
                <Receipt className="h-8 w-8 text-red-600 mr-3" />
                <div>
                  <div className="text-2xl font-bold text-red-600">
                    ${gastos.toLocaleString('es-MX')}
                  </div>
                  <div className="text-sm text-red-700">Gastos y salidas</div>
                </div>
              </div>
            </div>

            <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4">
              <div className="flex items-center">
                <Vault className="h-8 w-8 text-indigo-600 mr-3" />
                <div>
                  <div className="text-2xl font-bold text-indigo-600">
                    ${boveda.toLocaleString('es-MX')}
                  </div>
                  <div className="text-sm text-indigo-700">Bóveda</div>
                </div>
              </div>
            </div>

            <div className="bg-green-50 border border-green-200 rounded-lg p-4">
              <div className="flex items-center">
                <TrendingUp className="h-8 w-8 text-green-600 mr-3" />
                <div>
                  <div className="text-2xl font-bold text-green-600">
                    ${ingresos.toLocaleString('es-MX')}
                  </div>
                  <div className="text-sm text-green-700">Ingresos</div>
                </div>
              </div>
            </div>

            <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
              <div className="flex items-center">
                <Calendar className="h-8 w-8 text-purple-600 mr-3" />
                <div>
                  <div className="text-2xl font-bold text-purple-600">{dateFilteredMovements.length}</div>
                  <div className="text-sm text-purple-700">Registros ({getFilterLabel(dateFilter)})</div>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex items-center space-x-1 mb-6 bg-gray-100 p-1 rounded-lg w-fit">
            <button
              onClick={() => setActiveTab('gastos')}
              className={`flex items-center space-x-2 px-6 py-3 rounded-lg font-medium transition ${
                activeTab === 'gastos'
                  ? 'bg-white text-red-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <Receipt size={18} />
              <span>Gastos</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'gastos' ? 'bg-red-100 text-red-700' : 'bg-gray-200 text-gray-600'
              }`}>
                {dateFilteredMovements.filter(m => m.tipo !== 'caja_mayor' && !isIncome(m) && m.estatus !== false).length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('boveda')}
              className={`flex items-center space-x-2 px-6 py-3 rounded-lg font-medium transition ${
                activeTab === 'boveda'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <Vault size={18} />
              <span>Bóveda</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'boveda' ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-200 text-gray-600'
              }`}>
                {dateFilteredMovements.filter(m => m.tipo === 'caja_mayor' && m.estatus !== false).length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('ingreso')}
              className={`flex items-center space-x-2 px-6 py-3 rounded-lg font-medium transition ${
                activeTab === 'ingreso'
                  ? 'bg-white text-green-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <TrendingUp size={18} />
              <span>Ingreso</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'ingreso' ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'
              }`}>
                {dateFilteredMovements.filter(m => isIncome(m) && m.tipo !== 'caja_mayor' && m.estatus !== false).length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('cancelados')}
              className={`flex items-center space-x-2 px-6 py-3 rounded-lg font-medium transition ${
                activeTab === 'cancelados'
                  ? 'bg-white text-gray-600 shadow-sm'
                  : 'text-gray-600 hover:text-gray-800'
              }`}
            >
              <Ban size={18} />
              <span>Cancelados</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'cancelados' ? 'bg-gray-200 text-gray-700' : 'bg-gray-200 text-gray-600'
              }`}>
                {dateFilteredMovements.filter(m => m.estatus === false).length}
              </span>
            </button>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-semibold text-gray-900">
              {activeTab === 'gastos' ? 'Historial de Gastos' : activeTab === 'boveda' ? 'Movimientos a Bóveda' : activeTab === 'ingreso' ? 'Historial de Ingresos' : 'Movimientos Cancelados'}
            </h3>
            {activeTab !== 'cancelados' && (
              <button
                onClick={openMovementForm}
                className={`flex items-center space-x-2 px-4 py-2 text-white rounded-lg hover:opacity-90 transition ${
                  activeTab === 'boveda' 
                    ? 'bg-gradient-to-r from-indigo-500 to-purple-500' 
                    : activeTab === 'ingreso'
                      ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                      : 'bg-gradient-to-r from-orange-500 to-red-500'
                }`}
              >
                <Plus size={16} />
                <span>{activeTab === 'boveda' ? 'Nuevo Movimiento a Bóveda' : activeTab === 'ingreso' ? 'Nuevo Ingreso' : 'Nuevo Gasto'}</span>
              </button>
            )}
          </div>

          {/* Movements Table */}
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
            <table className="w-full text-sm">
              <thead className={activeTab === 'boveda' ? 'bg-indigo-50' : activeTab === 'ingreso' ? 'bg-green-50' : activeTab === 'cancelados' ? 'bg-gray-100' : 'bg-gray-50'}>
                <tr>
                  <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Tipo</th>
                  <th className="text-right p-3 text-gray-700 font-semibold">Monto</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Cargo</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Caja</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Usuario</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Hora</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-gray-500">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
                    </td>
                  </tr>
                ) : filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-gray-500">
                      <div className="flex flex-col items-center">
                        {activeTab === 'boveda' ? (
                          <Vault className="h-12 w-12 text-gray-300 mb-2" />
                        ) : activeTab === 'ingreso' ? (
                          <TrendingUp className="h-12 w-12 text-gray-300 mb-2" />
                        ) : activeTab === 'cancelados' ? (
                          <Ban className="h-12 w-12 text-gray-300 mb-2" />
                        ) : (
                          <Receipt className="h-12 w-12 text-gray-300 mb-2" />
                        )}
                        <span>No hay {activeTab === 'boveda' ? 'movimientos a bóveda' : activeTab === 'ingreso' ? 'ingresos' : activeTab === 'cancelados' ? 'movimientos cancelados' : 'gastos'} registrados</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((movement, index) => (
                    <tr
                      key={movement.id}
                      className={`border-b border-gray-200 ${
                        index % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                      } hover:bg-orange-50 transition`}
                    >
                      <td className="p-3 text-gray-900">
                        {movement.fecha}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${getTipoColor(movement.tipo, movement.cargo)}`}>
                          {getTipoLabel(movement.tipo, movement.cargo)}
                        </span>
                      </td>
                      <td className={`p-3 text-right font-mono font-bold ${movement.cargo?.startsWith('INGRESO:') || movement.monto < 0 ? 'text-green-600' : 'text-red-600'}`}>
                        ${Math.abs(movement.monto).toLocaleString('es-MX')}
                      </td>
                      <td className="p-3 text-gray-900 font-medium">{movement.cargo}</td>
                      <td className="p-3 text-center font-mono text-blue-600">{movement.numero_caja}</td>
                      <td className="p-3 text-gray-700">{movement.usuario}</td>
                      <td className="p-3 text-center text-gray-600">
                        {new Date(movement.created_at).toLocaleTimeString('es-MX', { 
                          hour: '2-digit', 
                          minute: '2-digit' 
                        })}
                      </td>
                      <td className="p-3 text-center">
                        {movement.estatus !== false ? (
                          <button
                            onClick={() => handleCancelMovement(movement)}
                            className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition"
                            title="Cancelar movimiento"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        ) : (
                          <span className="text-xs text-gray-400 italic">Cancelado</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* New Movement Form Modal */}
        {showForm && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4">
              <div className={`p-4 rounded-t-lg ${
                activeTab === 'boveda' 
                  ? 'bg-gradient-to-r from-indigo-600 to-purple-600' 
                  : activeTab === 'ingreso'
                    ? 'bg-gradient-to-r from-green-600 to-emerald-600'
                    : 'bg-gradient-to-r from-orange-600 to-red-600'
              }`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    {activeTab === 'boveda' ? (
                      <Vault className="h-5 w-5 text-white" />
                    ) : activeTab === 'ingreso' ? (
                      <TrendingUp className="h-5 w-5 text-white" />
                    ) : (
                      <Receipt className="h-5 w-5 text-white" />
                    )}
                    <h3 className="text-white font-bold">
                      {activeTab === 'boveda' ? 'Registrar Movimiento a Bóveda' : activeTab === 'ingreso' ? 'Registrar Ingreso de Efectivo' : 'Registrar Gasto de Efectivo'}
                    </h3>
                  </div>
                  <button
                    onClick={() => setShowForm(false)}
                    className="text-white opacity-80 hover:opacity-100"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-4">
                <div className={`border rounded-lg p-3 mb-4 ${
                  activeTab === 'boveda' 
                    ? 'bg-indigo-50 border-indigo-200' 
                    : activeTab === 'ingreso'
                      ? 'bg-green-50 border-green-200'
                      : 'bg-yellow-50 border-yellow-200'
                }`}>
                  <div className="flex items-center">
                    {activeTab === 'boveda' ? (
                      <Vault className="h-5 w-5 mr-2 text-indigo-600" />
                    ) : activeTab === 'ingreso' ? (
                      <TrendingUp className="h-5 w-5 mr-2 text-green-600" />
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-yellow-600 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    )}
                    <span className={`text-sm font-medium ${
                      activeTab === 'boveda' ? 'text-indigo-800' : activeTab === 'ingreso' ? 'text-green-800' : 'text-yellow-800'
                    }`}>
                      {activeTab === 'boveda' 
                        ? `Este movimiento se registrará como salida de ${currentCashRegister} hacia la bóveda.`
                        : activeTab === 'ingreso'
                          ? 'Este ingreso aumentará el efectivo esperado en caja.'
                          : newMovement.tipo_movimiento === 'traspaso_caja'
                            ? 'Este traspaso NO se registra como gasto en el sistema contable.'
                            : newMovement.tipo_movimiento === 'deposito_bancario'
                              ? 'El dinero sale de la caja y entra a la cuenta de banco. NO es un gasto.'
                            : 'Este movimiento se registra como gasto en el sistema contable.'
                      }
                    </span>
                  </div>
                </div>

                {/* For gastos tab - show tipo and categoria selectors */}
                {activeTab === 'gastos' && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Tipo de Movimiento
                      </label>
                      <select
                        value={newMovement.tipo_movimiento}
                        onChange={(e) => setNewMovement(prev => ({ 
                          ...prev, 
                          tipo_movimiento: e.target.value as TipoMovimiento,
                          categoria_gasto: '', // Reset categoria when tipo changes
                          cuenta_id: '',
                          proveedor: ''
                        }))}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                        required
                      >
                        <option value="">Seleccione Tipo</option>
                        {TIPOS_MOVIMIENTO.map(tipo => (
                          <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
                        ))}
                      </select>
                    </div>

                    {/* Show categoria gasto only when tipo is 'gasto' */}
                    {newMovement.tipo_movimiento === 'gasto' && (
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Concepto de Gasto
                        </label>
                        <select
                          value={newMovement.categoria_gasto}
                          onChange={(e) => setNewMovement(prev => ({ ...prev, categoria_gasto: e.target.value }))}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                          required
                        >
                          <option value="">Seleccione Concepto</option>
                          {CATEGORIAS_GASTO.map(cat => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Quién hizo el gasto (opcional): en la lista sale "ALMUERZOS-EMILIANO". */}
                    {newMovement.tipo_movimiento === 'gasto' && (
                      <div>
                        <label htmlFor="mov-persona-gasto" className="block text-sm font-medium text-gray-700 mb-2">
                          Persona <span className="font-normal text-gray-400">(opcional)</span>
                        </label>
                        <input
                          id="mov-persona-gasto"
                          autoComplete="off"
                          type="text"
                          value={newMovement.persona_gasto}
                          onChange={(e) => setNewMovement(prev => ({ ...prev, persona_gasto: e.target.value }))}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg uppercase focus:outline-none focus:ring-2 focus:ring-orange-500"
                          placeholder="Nombre de quien hizo el gasto"
                        />
                        {newMovement.categoria_gasto && newMovement.persona_gasto.trim() && (
                          <p className="mt-1 text-xs text-gray-500">
                            Se guarda como: <span className="font-semibold">{expenseConceptWithPerson(newMovement.categoria_gasto, newMovement.persona_gasto)}</span>
                          </p>
                        )}
                      </div>
                    )}

                    {newMovement.tipo_movimiento === 'deposito_bancario' && bankAccounts.length > 0 && (
                      <div>
                        <label htmlFor="mov-cuenta" className="block text-sm font-medium text-gray-700 mb-2">
                          Cuenta donde se depositó
                        </label>
                        <select
                          id="mov-cuenta"
                          value={newMovement.cuenta_id}
                          onChange={(e) => setNewMovement(prev => ({ ...prev, cuenta_id: e.target.value }))}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                          required
                        >
                          <option value="">Seleccione Cuenta</option>
                          {bankAccounts.map(account => (
                            <option key={account.id} value={account.id}>{account.banco} - {account.numero_cuenta}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    {newMovement.tipo_movimiento === 'pago_proveedor' && (
                      <div>
                        <label htmlFor="mov-proveedor" className="block text-sm font-medium text-gray-700 mb-2">
                          Proveedor
                        </label>
                        {suppliers.length > 0 ? (
                          <select
                            id="mov-proveedor"
                            value={newMovement.proveedor}
                            onChange={(e) => setNewMovement(prev => ({ ...prev, proveedor: e.target.value }))}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                            required
                          >
                            <option value="">Seleccione Proveedor</option>
                            {suppliers.map(supplier => (
                              <option key={supplier.id} value={supplier.name}>{supplier.name}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            autoComplete="off"
                            id="mov-proveedor"
                            type="text"
                            value={newMovement.proveedor}
                            onChange={(e) => setNewMovement(prev => ({ ...prev, proveedor: e.target.value }))}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                            placeholder="Nombre del proveedor"
                          />
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* For ingreso tab - show tipo de ingreso selector */}
                {activeTab === 'ingreso' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Tipo de Movimiento
                    </label>
                    <select
                      value={newMovement.tipo_ingreso}
                      onChange={(e) => setNewMovement(prev => ({ 
                        ...prev, 
                        tipo_ingreso: e.target.value as TipoIngreso
                      }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                      required
                    >
                      <option value="">Seleccione Tipo</option>
                      {TIPOS_INGRESO.map(tipo => (
                        <option key={tipo.value} value={tipo.value}>{tipo.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Monto
                  </label>
                  <input
                    autoComplete="off"
                    type="number"
                    step="0.01"
                    value={newMovement.monto}
                    onChange={(e) => setNewMovement(prev => ({ ...prev, monto: parseFloat(e.target.value) || 0 }))}
                    className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 ${
                      activeTab === 'boveda' ? 'focus:ring-indigo-500' : activeTab === 'ingreso' ? 'focus:ring-green-500' : 'focus:ring-orange-500'
                    }`}
                    placeholder="0.00"
                    min="0"
                    required
                  />
                </div>

                {/* For boveda tab - show cargo field */}
                {activeTab === 'boveda' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Cargo / Concepto
                    </label>
                    <input
                      autoComplete="off"
                      type="text"
                      value={newMovement.cargo}
                      onChange={(e) => setNewMovement(prev => ({ ...prev, cargo: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Ej: Resguardo de ventas, Excedente de caja..."
                      required
                    />
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Descripción
                  </label>
                  <textarea
                    value={newMovement.descripcion}
                    onChange={(e) => setNewMovement(prev => ({ ...prev, descripcion: e.target.value }))}
                    className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 ${
                      activeTab === 'boveda' ? 'focus:ring-indigo-500' : activeTab === 'ingreso' ? 'focus:ring-green-500' : 'focus:ring-orange-500'
                    }`}
                    rows={2}
                    placeholder="Descripción adicional del movimiento..."
                  />
                </div>

                {activeTab === 'boveda' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Persona que Recibió
                    </label>
                    <input
                      autoComplete="off"
                      type="text"
                      value={newMovement.persona_recibio}
                      onChange={(e) => setNewMovement(prev => ({ ...prev, persona_recibio: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Nombre de quien recibe el efectivo en bóveda..."
                    />
                  </div>
                )}

                <div className="flex space-x-3">
                  <button
                    onClick={handleCreateMovement}
                    disabled={isSubmitting}
                    className={`flex-1 px-4 py-2 text-white rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed ${
                      activeTab === 'boveda' 
                        ? 'bg-gradient-to-r from-indigo-500 to-purple-500' 
                        : activeTab === 'ingreso'
                          ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                          : 'bg-gradient-to-r from-orange-500 to-red-500'
                    }`}
                  >
                    {isSubmitting
                      ? 'Guardando...'
                      : activeTab === 'boveda'
                        ? 'Registrar en Bóveda'
                        : activeTab === 'ingreso'
                          ? 'Registrar Ingreso'
                          : 'Registrar Gasto'}
                  </button>
                  <button
                    onClick={() => setShowForm(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
