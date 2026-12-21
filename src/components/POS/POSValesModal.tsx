import { useState, useEffect, useRef, Fragment } from 'react';
import { X, FileText, Search, Plus, DollarSign, ShoppingCart, Calendar, Filter, Trash2, ChevronDown, ChevronRight, Package, Printer } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { formatDateMX, getMexicoCityDateString } from '../../utils/timezone';
import { summarizeReturns } from '../../utils/returns';
import { writeWithOptional } from '../../utils/tolerantWrite';
import { newId, saleFolio as folioOf } from '../../utils/ids';
import { confirmDialog } from '../Common/AppDialogs';
import { compactTicket } from '../../utils/ticketItems';
import { matchesSearchWords } from '../../utils/textSearch';
import { valeReprintLines, valeTicketLineText, ValeTicketLine } from '../../utils/valeTicket';
import { cashReturnRow, CASH_RETURN_PREFIX } from '../../utils/cashReturns';

type DateFilterType = 'today' | 'week' | 'month' | 'all' | 'range';

interface Vale {
  id: string;
  folio_vale: string;
  folio_remision: string;
  fecha_expedicion: string;
  cliente: string;
  importe: number;
  disponible: number;
  estatus: 'HABILITADO' | 'USADO' | 'VENCIDO' | 'EFECTIVO';
  tipo: string;
  factura: string;
  descripcion_devolucion?: string;
  /** Devolución en efectivo (movimiento de caja, no es un vale). */
  esEfectivo?: boolean;
  /** Devolución en efectivo: lo entregado y lo abonado a la deuda. */
  efectivo?: number;
  abono?: number;
  venta_id?: string;
  /** Productos devueltos guardados en el vale (para reimprimir el ticket). */
  productos?: Array<{ product_id: string; product_name: string; quantity: number }> | null;
  created_at?: string;
}

interface SaleResult {
  id: string;
  client_name: string;
  total: number;
  created_at: string;
  status: string;
  remaining_balance: number;
  amount_paid: number;
}

interface SaleItem {
  id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  price: number;
  total: number;
  return_quantity: number;
  /** Cantidad ya devuelta en vales o efectivo anteriores. */
  returned_quantity?: number;
  /** Cantidad que todavía se puede devolver. */
  available_quantity?: number;
}

/** Productos de una venta con lo que ya se devolvió de cada uno. */
async function loadReturnState(saleId: string): Promise<{ items: SaleItem[]; returnedAmount: number }> {
  const folio = saleId.slice(-8).toUpperCase();
  const [{ data: items, error }, { data: prevVales, error: valesError }, { data: prevCashReturns, error: cashError }] = await Promise.all([
    supabase.from('sale_items').select('id, product_id, product_name, quantity, price, total').eq('sale_id', saleId),
    supabase.from('vales_devolucion').select('*').eq('folio_remision', folio),
    supabase.from('cash_movements').select('monto, descripcion')
      .ilike('cargo', 'DEVOLUCION EFECTIVO:%')
      .ilike('descripcion', `%Venta: ${folio}%`)
      .neq('estatus', false)
  ]);
  if (error || valesError || cashError) throw error || valesError || cashError;

  const records = [
    ...(prevVales || []).map((v: any) => ({ productos: v.productos, importe: Number(v.importe) || 0 })),
    ...(prevCashReturns || []).map((m: any) => ({ texto: m.descripcion, importe: Number(m.monto) || 0 }))
  ];
  const rows = (items || []).map((item: any) => ({ ...item, quantity: Number(item.quantity), price: Number(item.price) }));
  const summary = summarizeReturns(rows, records);
  const returnedAmount = records.reduce((sum, r) => sum + r.importe, 0)
    // Una devolución en efectivo a crédito guarda en monto solo lo entregado; el resto fue abono.
    + (prevCashReturns || []).reduce((sum: number, m: any) => {
      const abono = parseFloat(m.descripcion?.match(/Abono: \$([\d.]+)/)?.[1] || '0');
      return sum + abono;
    }, 0);

  return {
    items: rows.map((item: any, i: number) => ({
      ...item,
      return_quantity: 0,
      returned_quantity: summary.returned[i],
      available_quantity: summary.available[i]
    })),
    returnedAmount: parseFloat(returnedAmount.toFixed(2))
  };
}

interface POSValesModalProps {
  onClose: () => void;
}

export function POSValesModal({ onClose }: POSValesModalProps) {
  const { user } = useAuth();
  const [vales, setVales] = useState<Vale[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterType>('all');
  const [dateRangeStart, setDateRangeStart] = useState(getMexicoCityDateString());
  const [dateRangeEnd, setDateRangeEnd] = useState(getMexicoCityDateString());
  const [loading, setLoading] = useState(true);
  const [loadingClients, setLoadingClients] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [salesResults, setSalesResults] = useState<SaleResult[]>([]);
  const [salesSearchTerm, setSalesSearchTerm] = useState('');
  const [loadingSales, setLoadingSales] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleResult | null>(null);
  const [showSalesDropdown, setShowSalesDropdown] = useState(false);
  const [saleItems, setSaleItems] = useState<SaleItem[]>([]);
  const [loadingSaleItems, setLoadingSaleItems] = useState(false);
  const [returnType, setReturnType] = useState<'vale' | 'efectivo'>('vale');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [alreadyReturnedAmount, setAlreadyReturnedAmount] = useState(0);
  const [currentCashRegister, setCurrentCashRegister] = useState<string | null>(null);
  const [newVale, setNewVale] = useState({
    folio_remision: '',
    cliente_id: '',
    importe: 0,
    factura: '',
    descripcion_devolucion: '',
    venta_id: ''
  });
  const [expandedValeId, setExpandedValeId] = useState<string | null>(null);
  const [reprintingValeId, setReprintingValeId] = useState<string | null>(null);
  const [expandedValeItems, setExpandedValeItems] = useState<{ [valeId: string]: SaleItem[] | 'loading' | 'not_found' }>({});

  useEffect(() => {
    fetchVales();
    fetchClients();
    fetchCurrentCashRegister();
  }, []);

  const fetchCurrentCashRegister = async () => {
    if (!user?.id) return;
    try {
      const { data } = await supabase
        .from('cash_registers')
        .select('id')
        .eq('user_id', user.id)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        setCurrentCashRegister(`CAJA-${data.id.toString().padStart(2, '0')}`);
      }
    } catch (err) {
      console.error('Error fetching cash register:', err);
    }
  };

  useEffect(() => {
    if (showForm) {
      fetchInitialSales();
      setShowSalesDropdown(true);
    }
  }, [showForm]);

  const handleDeleteVale = async (vale: Vale) => {
    const isHabilitado = vale.estatus === 'HABILITADO';
    const confirmMsg = isHabilitado
      ? `⚠️ Este vale está HABILITADO con saldo disponible de $${vale.disponible.toLocaleString('es-MX')}.\n\n¿Está seguro de eliminar el vale ${vale.folio_vale} del cliente ${vale.cliente}? Esta acción no se puede deshacer.`
      : `¿Eliminar el vale ${vale.folio_vale} del cliente ${vale.cliente}? Esta acción no se puede deshacer.`;

    if (!(await confirmDialog({ title: 'Eliminar vale', message: confirmMsg, confirmLabel: 'Eliminar', danger: true }))) return;

    try {
      const { error } = await supabase
        .from('vales_devolucion')
        .delete()
        .eq('id', vale.id);

      if (error) throw error;

      console.log('✅ Vale eliminado:', vale.folio_vale);
      fetchVales();
    } catch (err) {
      console.error('Error eliminando vale:', err);
      alert('Error al eliminar el vale. Por favor intente de nuevo.');
    }
  };

  const fetchVales = async () => {
    try {
      const [{ data, error }, { data: cashReturns, error: cashError }] = await Promise.all([
        supabase
          .from('vales_devolucion')
          .select('*')
          .order('created_at', { ascending: false }),
        // Las devoluciones en efectivo no son vales: también se muestran en el historial.
        supabase
          .from('cash_movements')
          .select('id, cargo, descripcion, monto, fecha, created_at, usuario')
          .ilike('cargo', `${CASH_RETURN_PREFIX}%`)
          .neq('estatus', false)
          .order('created_at', { ascending: false })
      ]);

      if (error) throw error;
      if (cashError) console.error('Error fetching cash returns:', cashError);

      const formattedVales: Vale[] = data.map(item => ({
        id: item.id,
        folio_vale: item.folio_vale,
        folio_remision: item.folio_remision,
        fecha_expedicion: item.fecha_expedicion,
        cliente: item.cliente,
        importe: item.importe,
        disponible: item.disponible,
        estatus: item.estatus,
        tipo: item.tipo,
        factura: item.factura,
        productos: Array.isArray(item.productos) ? item.productos : null,
        created_at: item.created_at
      }));
      const cashRows: Vale[] = (cashReturns || []).map((movement: any) => cashReturnRow(movement));

      setVales([...formattedVales, ...cashRows].sort((a, b) =>
        new Date(b.created_at || b.fecha_expedicion).getTime() - new Date(a.created_at || a.fecha_expedicion).getTime()));
    } catch (err) {
      console.error('Error fetching vales:', err);
      setVales([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchClients = async () => {
    try {
      setLoadingClients(true);
      const { data, error } = await supabase
        .from('clients')
        .select('id, name, rfc')
        .order('name');

      if (error) throw error;
      setClients(data || []);
    } catch (err) {
      console.error('Error fetching clients:', err);
      setClients([]);
    } finally {
      setLoadingClients(false);
    }
  };

  const fetchInitialSales = async () => {
    setLoadingSales(true);
    try {
      const { data, error } = await supabase
        .from('sales')
        .select('id, client_name, total, created_at, status, remaining_balance, amount_paid')
        .in('status', ['paid', 'pending'])
        .order('created_at', { ascending: false })
        .limit(15);

      if (error) throw error;
      setSalesResults(data || []);
    } catch (err) {
      console.error('Error fetching initial sales:', err);
      setSalesResults([]);
    } finally {
      setLoadingSales(false);
    }
  };

  const searchSales = async (term: string) => {
    if (term.length < 2) {
      fetchInitialSales();
      return;
    }

    setLoadingSales(true);
    try {
      const { data, error } = await supabase
        .from('sales')
        .select('id, client_name, total, created_at, status, remaining_balance, amount_paid')
        .in('status', ['paid', 'pending'])
        .ilike('client_name', `%${term}%`)
        .order('created_at', { ascending: false })
        .limit(15);

      if (error) throw error;
      setSalesResults(data || []);
      setShowSalesDropdown(true);
    } catch (err) {
      console.error('Error searching sales:', err);
      setSalesResults([]);
    } finally {
      setLoadingSales(false);
    }
  };

  const handleSelectSale = async (sale: SaleResult) => {
    setSelectedSale(sale);
    const isGeneralClient = !sale.client_name || sale.client_name.trim().toLowerCase() === 'cliente general';
    const selectedClient = isGeneralClient
      ? { id: 'general', name: 'Cliente General' }
      : clients.find(c => c.name === sale.client_name);
    setNewVale(prev => ({
      ...prev,
      venta_id: sale.id,
      folio_remision: sale.id.slice(-8).toUpperCase(),
      cliente_id: selectedClient?.id || '',
    }));
    setSalesSearchTerm('');
    setShowSalesDropdown(false);

    setLoadingSaleItems(true);
    setAlreadyReturnedAmount(0);
    try {
      const state = await loadReturnState(sale.id);
      setAlreadyReturnedAmount(state.returnedAmount);
      setSaleItems(state.items);
    } catch (err) {
      console.error('Error fetching sale items:', err);
      alert('No se pudieron leer los productos de la venta.');
    } finally {
      setLoadingSaleItems(false);
    }
  };

  const handleClearSale = () => {
    setSelectedSale(null);
    setNewVale(prev => ({
      ...prev,
      venta_id: '',
      folio_remision: '',
    }));
    setSaleItems([]);
    setShowSalesDropdown(true);
    fetchInitialSales();
  };

  const returnTotal = saleItems.reduce((sum, item) => sum + (item.return_quantity * item.price), 0);
  const hasReturnItems = saleItems.some(item => item.return_quantity > 0);
  const returnDescription = saleItems
    .filter(item => item.return_quantity > 0)
    .map(item => `${item.return_quantity} x ${item.product_name}`)
    .join(', ');

  const handleCreateVale = async () => {
    if (submittingRef.current) return;

    if (!newVale.cliente_id.trim()) {
      alert('Por favor seleccione un cliente');
      return;
    }

    if (!hasReturnItems) {
      alert('Por favor seleccione al menos un producto para devolver');
      return;
    }

    const selectedClient = newVale.cliente_id === 'general'
      ? { id: 'general', name: 'Cliente General', rfc: 'XAXX010101000' }
      : clients.find(c => c.id === newVale.cliente_id);
    if (!selectedClient) {
      alert('Debe seleccionar un cliente válido');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const saleFolio = selectedSale?.id.slice(-8).toUpperCase() || 'N/A';
      // Se vuelve a leer lo devuelto: otra caja pudo haber hecho una devolución de esta venta.
      if (selectedSale) {
        const state = await loadReturnState(selectedSale.id);
        setAlreadyReturnedAmount(state.returnedAmount);
        const over = saleItems.find(item => {
          const fresh = state.items.find(f => f.id === item.id);
          return item.return_quantity > (fresh?.available_quantity ?? 0) + 0.0005;
        });
        if (over) {
          const fresh = state.items.find(f => f.id === over.id);
          alert(`No se puede devolver ${over.return_quantity} de ${over.product_name}: ya se devolvieron ${fresh?.returned_quantity ?? over.quantity} de ${over.quantity}.`);
          setSaleItems(prev => prev.map(item => {
            const f = state.items.find(x => x.id === item.id);
            return f ? { ...f, return_quantity: Math.min(item.return_quantity, f.available_quantity ?? item.return_quantity) } : item;
          }));
          return;
        }
        const maxAllowed = Math.max(0, parseFloat((selectedSale.total - state.returnedAmount).toFixed(2)));
        if (returnTotal > maxAllowed + 0.01) {
          alert(
            maxAllowed <= 0
              ? `Esta venta (${saleFolio}) ya fue devuelta en su totalidad ($${state.returnedAmount.toFixed(2)}).`
              : `El monto a devolver ($${returnTotal.toFixed(2)}) supera el saldo devolvible de esta venta ($${maxAllowed.toFixed(2)} disponibles; ya devuelto: $${state.returnedAmount.toFixed(2)}).`
          );
          return;
        }
      }
      // En una venta a crédito, la devolución primero baja la deuda; solo el resto se entrega.
      const isCreditSale = !!selectedSale && selectedSale.status === 'pending' && selectedSale.remaining_balance > 0;
      const abonoAmount = isCreditSale ? Math.min(returnTotal, selectedSale!.remaining_balance) : 0;
      const returnedProducts = saleItems
        .filter(item => item.return_quantity > 0)
        .map(item => ({ product_id: item.product_id, product_name: item.product_name, quantity: item.return_quantity }));

      if (returnType === 'efectivo') {
        const cashOut = parseFloat((returnTotal - abonoAmount).toFixed(2));
        const { error: movError } = await supabase
          .from('cash_movements')
          .insert({
            fecha: getMexicoCityDateString(),
            tipo: 'otros',
            monto: cashOut,
            cargo: `DEVOLUCION EFECTIVO: ${selectedClient.name} - ${returnDescription}`,
            numero_caja: currentCashRegister || 'CAJA-01',
            descripcion: `Devolución en efectivo. Venta: ${saleFolio}.${abonoAmount > 0 ? ` Abono: $${abonoAmount.toFixed(2)}.` : ''} Productos: ${returnDescription}`,
            usuario: user?.name || 'Usuario POS',
            created_at: new Date().toISOString()
          });

        if (movError) throw movError;

        // Venta a crédito: la devolución baja la deuda antes de entregar efectivo.
        if (isCreditSale && selectedSale && abonoAmount > 0) {
          const newAmountPaid = (selectedSale.amount_paid || 0) + abonoAmount;
          const newRemainingBalance = Math.max(0, selectedSale.remaining_balance - abonoAmount);
          const newStatus = newRemainingBalance <= 0 ? 'paid' : 'pending';

          await supabase
            .from('sales')
            .update({
              amount_paid: newAmountPaid,
              remaining_balance: newRemainingBalance,
              status: newStatus
            })
            .eq('id', selectedSale.id);

          await supabase
            .from('payments')
            .insert({
              sale_id: selectedSale.id,
              amount: abonoAmount,
              payment_method: 'devolucion',
              reference: `DEV-${folioOf(newId())}`,
              created_by: user?.id
            });

          if (selectedClient.id !== 'general') {
            const { data: latestClient } = await supabase
              .from('clients')
              .select('balance')
              .eq('id', selectedClient.id)
              .single();
            if (latestClient) {
              const newClientBalance = Math.max(0, latestClient.balance - abonoAmount);
              await supabase
                .from('clients')
                .update({ balance: newClientBalance })
                .eq('id', selectedClient.id);
            }
          }
        }

        const refundTicket = generateRefundTicket(selectedClient.name, cashOut, returnDescription);
        downloadTicket(refundTicket, `Devolucion_Efectivo_${selectedClient.name.replace(/\s+/g, '_')}_${Date.now()}_ffd.txt`);

        alert(abonoAmount > 0
          ? `Devolución registrada: $${abonoAmount.toFixed(2)} se abonaron a la venta a crédito${cashOut > 0 ? ` y se entregan $${cashOut.toFixed(2)} en efectivo` : '. No se entrega efectivo'}.`
          : `Devolución en efectivo registrada: $${returnTotal.toFixed(2)}`);
        // Aparece en el historial junto a los vales.
        fetchVales();
      } else {
        const folio = `VAL-${folioOf(newId())}`;

        const insertData: any = {
          folio_vale: folio,
          folio_remision: newVale.folio_remision || selectedSale?.id.slice(-8).toUpperCase() || 'N/A',
          fecha_expedicion: getMexicoCityDateString(),
          cliente: selectedClient.name,
          importe: returnTotal,
          disponible: returnTotal,
          estatus: 'HABILITADO',
          tipo: 'Devolución',
          factura: newVale.factura || ''
        };

        const { data, error } = await writeWithOptional(
          extra => supabase.from('vales_devolucion').insert({ ...insertData, ...extra }).select().single(),
          { productos: returnedProducts }
        );

        if (error) throw error;

        const formattedVale: Vale = {
          id: data.id,
          folio_vale: data.folio_vale,
          folio_remision: data.folio_remision,
          fecha_expedicion: data.fecha_expedicion,
          cliente: data.cliente,
          importe: data.importe,
          disponible: data.disponible,
          estatus: data.estatus,
          tipo: data.tipo,
          factura: data.factura,
          descripcion_devolucion: returnDescription,
          venta_id: selectedSale?.id,
          productos: returnedProducts,
          created_at: data.created_at
        };

        downloadValeTicket(formattedVale);

        setVales(prev => [formattedVale, ...prev]);

        // If credit sale, apply vale amount as abono
        if (isCreditSale && selectedSale && abonoAmount > 0) {
          const newAmountPaid = (selectedSale.amount_paid || 0) + abonoAmount;
          const newRemainingBalance = Math.max(0, selectedSale.remaining_balance - abonoAmount);
          const newStatus = newRemainingBalance <= 0 ? 'paid' : 'pending';

          await supabase
            .from('sales')
            .update({
              amount_paid: newAmountPaid,
              remaining_balance: newRemainingBalance,
              status: newStatus
            })
            .eq('id', selectedSale.id);

          await supabase
            .from('payments')
            .insert({
              sale_id: selectedSale.id,
              amount: abonoAmount,
              payment_method: 'vale',
              reference: folio,
              created_by: user?.id
            });

          const clientRecord = clients.find(c => c.id === newVale.cliente_id);
          if (clientRecord) {
            const { data: latestClient } = await supabase
              .from('clients')
              .select('balance')
              .eq('id', clientRecord.id)
              .single();
            if (latestClient) {
              const newClientBalance = Math.max(0, latestClient.balance - abonoAmount);
              await supabase
                .from('clients')
                .update({ balance: newClientBalance })
                .eq('id', clientRecord.id);
            }
          }

          // Lo que sobra después de pagar la deuda se queda disponible en el vale.
          const leftover = parseFloat((returnTotal - abonoAmount).toFixed(2));
          formattedVale.disponible = leftover;
          formattedVale.estatus = leftover > 0 ? 'HABILITADO' : 'USADO';
          await supabase
            .from('vales_devolucion')
            .update({ disponible: leftover, estatus: formattedVale.estatus })
            .eq('id', formattedVale.id);
          setVales(prev => prev.map(v => v.id === formattedVale.id ? { ...formattedVale } : v));

          alert(`Vale registrado y aplicado como abono de $${abonoAmount.toFixed(2)} a la venta a crédito. Saldo restante de la venta: $${newRemainingBalance.toFixed(2)}${leftover > 0 ? `. El vale conserva $${leftover.toFixed(2)}.` : ''}`);
        } else {
          alert('Vale registrado exitosamente');
        }
      }

      setNewVale({
        folio_remision: '',
        cliente_id: '',
        importe: 0,
        factura: '',
        descripcion_devolucion: '',
        venta_id: ''
      });
      setSelectedSale(null);
      setSalesSearchTerm('');
      setSaleItems([]);
      setReturnType('vale');
      setShowForm(false);
    } catch (err) {
      console.error('Error creating vale/refund:', err);
      alert('Error al procesar la devolución');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  /** Descarga el ticket del vale para imprimirlo. Al crearlo, los productos son
   *  los que se están devolviendo; al reimprimir llegan en options.lines. */
  const downloadValeTicket = (vale: Vale, options: { lines?: ValeTicketLine[]; reprint?: boolean } = {}) => {
    const separator = '================================================';
    const separatorThin = '------------------------------------------------';
    const dateStr = formatDateMX(vale.fecha_expedicion);
    const timeStr = (options.reprint && vale.created_at ? new Date(vale.created_at) : new Date())
      .toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    const lines: ValeTicketLine[] = options.lines ?? saleItems
      .filter(i => i.return_quantity > 0)
      .map(i => ({ quantity: i.return_quantity, product_name: i.product_name, price: i.price }));

    let ticketContent = `
${separator}
               FRUTAS FINAS DURAN
${separator}
         VALE POR DEVOLUCION
${options.reprint ? '  *** REIMPRESION - NO ES EL TICKET ORIGINAL ***\n' : ''}${separator}

ESTABLECIMIENTO: BODEGA PRINCIPAL
DIRECCION: PEPINO 18-19, CENTRAL DE ABASTOS
           MORELIA, MICHOACAN CP 58118

TELEFONOS: 443-333-6812 / 443-427-0991
WHATSAPP:  443-733-4131

${separatorThin}
FECHA: ${dateStr}                    HORA: ${timeStr}
FOLIO VALE: ${vale.folio_vale}
${separatorThin}

CLIENTE: ${vale.cliente}
`;

    if (vale.venta_id || vale.folio_remision) {
      ticketContent += `VENTA ORIGEN: ${vale.folio_remision}\n`;
    }

    ticketContent += `
${separatorThin}
PRODUCTOS DEVUELTOS:
${lines.length > 0
  ? lines.map(valeTicketLineText).join('\n')
  : vale.descripcion_devolucion || 'Sin descripción'}
${separatorThin}

${separator}
              MONTO DEL VALE
             $${vale.importe.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
${separator}${options.reprint ? `
ESTATUS: ${vale.estatus}
DISPONIBLE: $${Number(vale.disponible || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
${separator}` : ''}

AVISO IMPORTANTE:

Este vale es canjeable por productos del mismo
valor en el establecimiento emisor.

Valido unicamente en el lugar de expedicion y 
para el cliente a quien fue emitido.

CONSERVE ESTE COMPROBANTE
${separator}
      Documento sin valor fiscal
      Fecha de impresion: ${formatDateMX(new Date())}
${separator}
`;

    const blob = new Blob([compactTicket(ticketContent.trim())], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // Cada reimpresión con nombre distinto: el navegador no le agrega " (1)" y el
    // archivo sigue terminando en _ffd.txt.
    a.download = options.reprint
      ? `Reimpresion_vale_devolucion_${vale.folio_vale}_${Date.now().toString().slice(-6)}_ffd.txt`
      : `vale_devolucion_${vale.folio_vale}_ffd.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const generateRefundTicket = (clientName: string, amount: number, description: string): string => {
    const separator = '================================================';
    const separatorThin = '------------------------------------------------';
    const dateStr = formatDateMX(new Date());
    const timeStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    const refNumber = `DEV-${Date.now().toString().slice(-8)}`;

    return `
${separator}
               FRUTAS FINAS DURAN
${separator}
      DEVOLUCION EN EFECTIVO
${separator}

ESTABLECIMIENTO: BODEGA PRINCIPAL
DIRECCION: PEPINO 18-19, CENTRAL DE ABASTOS
           MORELIA, MICHOACAN CP 58118

TELEFONOS: 443-333-6812 / 443-427-0991
WHATSAPP:  443-733-4131

${separatorThin}
FECHA: ${dateStr}                    HORA: ${timeStr}
REF: ${refNumber}
VENTA ORIGEN: ${selectedSale?.id.slice(-8).toUpperCase() || 'N/A'}
${separatorThin}

CLIENTE: ${clientName}

PRODUCTOS DEVUELTOS:
${saleItems.filter(i => i.return_quantity > 0).map(i => 
  `  ${i.return_quantity} x ${i.product_name} @ $${i.price.toFixed(2)} = $${(i.return_quantity * i.price).toFixed(2)}`
).join('\n')}

${separator}
          TOTAL DEVUELTO EN EFECTIVO
             $${amount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
${separator}

Atendio: ${user?.name || 'Usuario POS'}

${separator}
      Documento sin valor fiscal
      Fecha de impresion: ${dateStr}
${separator}
`.trim();
  };

  const downloadTicket = (rawContent: string, fileName: string) => {
    const content = compactTicket(rawContent);
    const blob = new Blob([content + '\n\x0C'], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    supabase.storage
      .from('Tickets')
      .upload(fileName, new Blob([content + '\n\x0C'], { type: 'text/plain;charset=utf-8' }), {
        contentType: 'text/plain;charset=utf-8',
        upsert: true
      })
      .then(({ error }) => {
        if (error) console.error('Error uploading ticket:', error);
      });
  };

  const handleMarkAsUsed = async (valeId: string) => {
    if (!confirm('¿Está seguro de marcar este vale como usado?')) {
      return;
    }

    try {
      const { error } = await supabase
        .from('vales_devolucion')
        .update({
          estatus: 'USADO',
          disponible: 0
        })
        .eq('id', valeId);

      if (error) throw error;

      setVales(prev => prev.map(vale => 
        vale.id === valeId 
          ? { ...vale, estatus: 'USADO' as const, disponible: 0 }
          : vale
      ));

      alert('Vale marcado como usado');
    } catch (err) {
      console.error('Error marking vale as used:', err);
      alert('Error al marcar el vale como usado');
    }
  };
  const isValidFolioRemision = (folio: string): boolean => {
    return /^[0-9A-F]{8}$/.test(folio.toUpperCase());
  };

  /** Productos de la venta de donde salió el vale, o null si no se encuentra. */
  const findOriginSaleItems = async (vale: Vale) => {
    if (!isValidFolioRemision(vale.folio_remision)) return null;
    const folio = vale.folio_remision.toLowerCase();

    const { data: salesByClient, error: clientError } = await supabase
      .from('sales')
      .select('id')
      .ilike('client_name', vale.cliente)
      .in('status', ['paid', 'pending', 'cancelled']);

    let matchingSale = salesByClient?.find(s => s.id.toLowerCase().endsWith(folio));

    if (!matchingSale && !clientError) {
      const { data: recentSales } = await supabase
        .from('sales')
        .select('id')
        .gte('created_at', `${vale.fecha_expedicion}T00:00:00`)
        .lte('created_at', `${vale.fecha_expedicion}T23:59:59`);
      matchingSale = recentSales?.find(s => s.id.toLowerCase().endsWith(folio));
    }

    if (!matchingSale) return null;

    const { data: itemsData, error: itemsError } = await supabase
      .from('sale_items')
      .select('id, product_id, product_name, quantity, price, total')
      .eq('sale_id', matchingSale.id);

    if (itemsError || !itemsData || itemsData.length === 0) return null;
    return itemsData;
  };

  /** Vuelve a imprimir el ticket de un vale ya hecho (marcado como REIMPRESION). */
  const handleReprintVale = async (vale: Vale) => {
    if (reprintingValeId) return;
    setReprintingValeId(vale.id);
    try {
      let originItems: Awaited<ReturnType<typeof findOriginSaleItems>> = null;
      try {
        originItems = await findOriginSaleItems(vale);
      } catch (err) {
        // Sin la venta origen se imprime igual, solo sin precios.
        console.error('Error buscando la venta del vale:', err);
      }
      downloadValeTicket(vale, { reprint: true, lines: valeReprintLines(vale.productos, originItems) });
    } finally {
      setReprintingValeId(null);
    }
  };

  const handleValeRowClick = async (vale: Vale) => {
    if (expandedValeId === vale.id) {
      setExpandedValeId(null);
      return;
    }

    setExpandedValeId(vale.id);

    if (expandedValeItems[vale.id] && expandedValeItems[vale.id] !== 'not_found') return;

    if (!isValidFolioRemision(vale.folio_remision)) {
      setExpandedValeItems(prev => ({ ...prev, [vale.id]: 'not_found' }));
      return;
    }

    setExpandedValeItems(prev => ({ ...prev, [vale.id]: 'loading' }));

    try {
      const itemsData = await findOriginSaleItems(vale);

      if (!itemsData) {
        setExpandedValeItems(prev => ({ ...prev, [vale.id]: 'not_found' }));
        return;
      }

      setExpandedValeItems(prev => ({
        ...prev,
        [vale.id]: itemsData.map(item => ({ ...item, return_quantity: 0 }))
      }));
    } catch (err) {
      console.error('Error fetching vale products:', err);
      setExpandedValeItems(prev => ({ ...prev, [vale.id]: 'not_found' }));
    }
  };

  const getDateRange = (filter: DateFilterType): { start: Date; end: Date } | null => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (filter) {
      case 'today':
        return { start: today, end: new Date(today.getTime() + 24 * 60 * 60 * 1000) };
      case 'week': {
        const startOfWeek = new Date(today);
        startOfWeek.setDate(today.getDate() - today.getDay());
        const endOfWeek = new Date(startOfWeek);
        endOfWeek.setDate(startOfWeek.getDate() + 7);
        return { start: startOfWeek, end: endOfWeek };
      }
      case 'month': {
        const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
        return { start: startOfMonth, end: endOfMonth };
      }
      case 'range': {
        const start = new Date(dateRangeStart);
        const end = new Date(dateRangeEnd);
        end.setDate(end.getDate() + 1);
        return { start, end };
      }
      case 'all':
      default:
        return null;
    }
  };

  const [selectedValeIdx, setSelectedValeIdx] = useState(0);
  const valesBodyRef = useRef<HTMLTableSectionElement>(null);
  const filteredValesRef = useRef<Vale[]>([]);

  const filteredVales = vales.filter(vale => {
    const matchesSearch = matchesSearchWords(vale.cliente, searchTerm) ||
                         vale.folio_vale.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         vale.folio_remision.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || vale.estatus === statusFilter;
    
    const dateRange = getDateRange(dateFilter);
    let matchesDate = true;
    if (dateRange) {
      const valeDate = new Date(vale.fecha_expedicion);
      matchesDate = valeDate >= dateRange.start && valeDate < dateRange.end;
    }
    
    return matchesSearch && matchesStatus && matchesDate;
  });
  filteredValesRef.current = filteredVales;

  // Reset idx on filter change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSelectedValeIdx(0); }, [filteredVales.length, searchTerm, statusFilter]);

  // Auto-scroll
  useEffect(() => {
    if (!valesBodyRef.current) return;
    const row = valesBodyRef.current.querySelector(`[data-vale-idx="${selectedValeIdx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedValeIdx]);

  // Keyboard nav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showForm) return;
      const list = filteredValesRef.current;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedValeIdx(prev => Math.min(prev + 1, list.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedValeIdx(prev => Math.max(prev - 1, 0)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showForm]);

  const totalDisponible = filteredVales.reduce((sum, v) => sum + v.disponible, 0);
  const valesHabilitados = filteredVales.filter(v => v.estatus === 'HABILITADO').length;
  const devolucionesEfectivo = filteredVales.filter(v => v.esEfectivo);

  const getStatusColor = (estatus: string) => {
    switch (estatus) {
      case 'HABILITADO': return 'bg-green-100 text-green-800';
      case 'USADO': return 'bg-gray-100 text-gray-800';
      case 'VENCIDO': return 'bg-red-100 text-red-800';
      case 'EFECTIVO': return 'bg-purple-100 text-purple-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-6xl max-h-[95vh] overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-4 border-b border-orange-600">
          <div className="flex items-center justify-between">
            <h2 className="text-white font-bold text-xl">Vales por Devolución</h2>
            <button
              onClick={onClose}
              className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto max-h-[calc(95vh-120px)]">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-green-50 border border-green-200 rounded-lg p-4">
              <div className="flex items-center">
                <FileText className="h-6 w-6 text-green-600 mr-3" />
                <div>
                  <div className="text-xl font-bold text-green-600">{valesHabilitados}</div>
                  <div className="text-sm text-green-700">Vales Habilitados</div>
                </div>
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex items-center">
                <DollarSign className="h-6 w-6 text-blue-600 mr-3" />
                <div>
                  <div className="text-xl font-bold text-blue-600">
                    ${totalDisponible.toLocaleString('es-MX')}
                  </div>
                  <div className="text-sm text-blue-700">Total Disponible</div>
                </div>
              </div>
            </div>

            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
              <div className="flex items-center">
                <FileText className="h-6 w-6 text-yellow-600 mr-3" />
                <div>
                  <div className="text-xl font-bold text-yellow-600">{filteredVales.length - devolucionesEfectivo.length}</div>
                  <div className="text-sm text-yellow-700">Total Vales</div>
                  {devolucionesEfectivo.length > 0 && (
                    <div className="text-xs text-yellow-700">
                      + {devolucionesEfectivo.length} devoluci{devolucionesEfectivo.length === 1 ? 'ón' : 'ones'} en efectivo
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Date Filters */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 mb-6">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-gray-600">
                <Filter size={16} />
                <span className="font-medium text-sm">Filtrar:</span>
              </div>
              
              <div className="flex flex-wrap gap-2">
                {[
                  { value: 'today', label: 'Hoy' },
                  { value: 'week', label: 'Semana' },
                  { value: 'month', label: 'Mes' },
                  { value: 'all', label: 'Todo' },
                ].map(option => (
                  <button
                    key={option.value}
                    onClick={() => setDateFilter(option.value as DateFilterType)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                      dateFilter === option.value
                        ? 'bg-gray-700 text-white'
                        : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
                <button
                  onClick={() => setDateFilter('range')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1 transition ${
                    dateFilter === 'range'
                      ? 'bg-blue-500 text-white'
                      : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <Calendar size={14} />
                  Rango
                </button>
              </div>

              {dateFilter === 'range' && (
                <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg p-2 ml-2">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">Inicio</span>
                    <input
                      autoComplete="off"
                      type="date"
                      value={dateRangeStart}
                      onChange={(e) => setDateRangeStart(e.target.value)}
                      className="px-2 py-1 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">Fin</span>
                    <input
                      autoComplete="off"
                      type="date"
                      value={dateRangeEnd}
                      onChange={(e) => setDateRangeEnd(e.target.value)}
                      className="px-2 py-1 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Search and Status Filters */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center space-x-4">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  autoComplete="off"
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  placeholder="Buscar cliente, folio..."
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                <option value="">Todos los estados</option>
                <option value="HABILITADO">Habilitado</option>
                <option value="USADO">Usado</option>
                <option value="VENCIDO">Vencido</option>
                <option value="EFECTIVO">Devolución en efectivo</option>
              </select>
            </div>

            <button
              onClick={() => setShowForm(true)}
              className="flex items-center space-x-2 px-4 py-2 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-lg hover:opacity-90"
            >
              <Plus size={16} />
              <span>Nuevo Vale</span>
            </button>
          </div>

          {/* Table */}
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow overflow-x-auto">
            <table className="w-full text-sm min-w-[1000px]">
              <thead className="bg-gradient-to-r from-orange-100 to-red-100">
                <tr>
                  <th className="text-left p-3 text-gray-700 font-semibold">Folio Vale</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Folio Remisión</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Fecha Expedición</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                  <th className="text-right p-3 text-gray-700 font-semibold">Importe</th>
                  <th className="text-right p-3 text-gray-700 font-semibold">Disponible</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Estatus</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Tipo</th>
                  <th className="text-left p-3 text-gray-700 font-semibold">Factura</th>
                  <th className="text-center p-3 text-gray-700 font-semibold">Acc.</th>
                </tr>
              </thead>
              <tbody ref={valesBodyRef}>
                {loading ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-gray-500">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
                    </td>
                  </tr>
                ) : filteredVales.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-gray-500">
                      No se encontraron vales
                    </td>
                  </tr>
                ) : (
                  filteredVales.map((vale, index) => {
                    const isExpanded = expandedValeId === vale.id;
                    const valeItems = expandedValeItems[vale.id];
                    const rowBg = index % 2 === 0 ? 'bg-white' : 'bg-gray-50';
                    return (
                      <Fragment key={vale.id}>
                        <tr
                          data-vale-idx={index}
                          className={`border-b border-gray-200 transition ${index === selectedValeIdx ? 'bg-blue-100 border-blue-300' : rowBg}`}
                        >
                          <td className="p-3 font-mono text-orange-600 font-bold">{vale.folio_vale}</td>
                          <td className="p-3 font-mono text-blue-600">{vale.folio_remision}</td>
                          <td className="p-3 text-gray-700">
                            {formatDateMX(vale.fecha_expedicion)}
                          </td>
                          <td className="p-3 text-gray-900 font-medium">{vale.cliente}</td>
                          <td className="p-3 text-right font-mono text-gray-900">
                            ${vale.importe.toLocaleString('es-MX')}
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-green-600">
                            ${vale.disponible.toLocaleString('es-MX')}
                          </td>
                          <td className="p-3 text-center">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(vale.estatus)}`}>
                              {vale.estatus}
                            </span>
                          </td>
                          <td className="p-3 text-center text-gray-700">{vale.tipo}</td>
                          <td className="p-3 text-gray-700">{vale.factura}</td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => handleValeRowClick(vale)}
                                className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                                  isExpanded
                                    ? 'bg-orange-500 text-white hover:bg-orange-600'
                                    : 'bg-orange-100 text-orange-700 hover:bg-orange-200 border border-orange-300'
                                }`}
                                title="Ver productos de la devolución"
                              >
                                <Package size={12} />
                                {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                              </button>
                              {!vale.esEfectivo && (<>
                              <button
                                onClick={() => handleReprintVale(vale)}
                                disabled={reprintingValeId === vale.id}
                                className="text-blue-600 hover:text-blue-800 hover:bg-blue-50 p-1.5 rounded transition-colors disabled:opacity-50"
                                title="Reimprimir ticket del vale"
                                aria-label="Reimprimir ticket del vale"
                              >
                                <Printer size={15} />
                              </button>
                              <button
                                onClick={() => handleDeleteVale(vale)}
                                className="text-red-500 hover:text-red-700 hover:bg-red-50 p-1.5 rounded transition-colors"
                                title="Eliminar vale"
                              >
                                <Trash2 size={15} />
                              </button>
                              </>)}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr key={`${vale.id}-products`} className="border-b border-orange-200">
                            <td colSpan={10} className="px-6 py-3 bg-orange-50">
                              <div className="flex items-center gap-2 mb-2">
                                <Package size={14} className="text-orange-600" />
                                <span className="text-sm font-semibold text-orange-700">Productos de la venta origen ({vale.folio_remision})</span>
                              </div>
                              {vale.esEfectivo && (
                                <p className="text-sm text-purple-800 mb-2">
                                  Devolución en efectivo: {vale.descripcion_devolucion || 'sin detalle'}.
                                  {' '}Entregado: ${(vale.efectivo || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                  {(vale.abono || 0) > 0 && <> · Abonado a la deuda: ${(vale.abono || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</>}
                                </p>
                              )}
                              {valeItems === 'loading' && (
                                <div className="flex items-center gap-2 text-gray-500 text-sm py-1">
                                  <div className="animate-spin h-4 w-4 border-2 border-orange-400 border-t-transparent rounded-full"></div>
                                  Buscando productos...
                                </div>
                              )}
                              {valeItems === 'not_found' && (
                                <p className="text-sm text-gray-500 italic py-1">
                                  No se encontraron productos para este folio de remisión.
                                </p>
                              )}
                              {Array.isArray(valeItems) && valeItems.length > 0 && (
                                <table className="w-full text-sm mt-1">
                                  <thead>
                                    <tr className="text-xs text-gray-500 uppercase border-b border-orange-200">
                                      <th className="text-left pb-1 pr-4">Producto</th>
                                      <th className="text-right pb-1 pr-4">Cantidad</th>
                                      <th className="text-right pb-1 pr-4">Precio Unit.</th>
                                      <th className="text-right pb-1">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {valeItems.map(item => (
                                      <tr key={item.id} className="border-b border-orange-100 last:border-0">
                                        <td className="py-1 pr-4 text-gray-800 font-medium">{item.product_name}</td>
                                        <td className="py-1 pr-4 text-right text-gray-700">
                                          {Number.isInteger(item.quantity) ? item.quantity : item.quantity.toFixed(3)}
                                        </td>
                                        <td className="py-1 pr-4 text-right text-gray-700">
                                          ${item.price.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                        </td>
                                        <td className="py-1 text-right font-semibold text-gray-900">
                                          ${item.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* New Vale Form Modal */}
        {showForm && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60">
            <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-hidden">
              <div className=" bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-4 rounded-t-lg">
                <div className="flex items-center justify-between">
                  <h3 className="text-white font-bold">Nuevo Vale por Devolución</h3>
                  <button
                    onClick={() => {
                      setShowForm(false);
                      setSelectedSale(null);
                      setSalesSearchTerm('');
                    }}
                    className="text-orange-100 hover:text-white"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto max-h-[calc(90vh-180px)]">
                <div className="relative">
                  <label className="block text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                    <ShoppingCart size={16} />
                    Buscar Venta Origen
                  </label>
                  <input
                    autoComplete="off"
                    type="text"
                    value={salesSearchTerm}
                    onChange={(e) => {
                      setSalesSearchTerm(e.target.value);
                      searchSales(e.target.value);
                    }}
                    onFocus={() => salesResults.length > 0 && setShowSalesDropdown(true)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="Buscar por cliente o folio de venta..."
                  />
                  {loadingSales && (
                    <div className="absolute right-3 top-9">
                      <div className="animate-spin h-4 w-4 border-2 border-orange-500 border-t-transparent rounded-full"></div>
                    </div>
                  )}
                  {showSalesDropdown && (
                    <div className="mt-2 bg-white border border-gray-300 rounded-lg shadow-lg max-h-64 overflow-auto">
                      {loadingSales ? (
                        <div className="p-4 text-center text-gray-500">
                          <div className="animate-spin h-5 w-5 border-2 border-orange-500 border-t-transparent rounded-full mx-auto mb-2"></div>
                          Cargando ventas...
                        </div>
                      ) : salesResults.length === 0 ? (
                        <div className="p-4 text-center text-gray-500">
                          No se encontraron ventas pagadas
                        </div>
                      ) : (
                        <table className="w-full text-sm">
                          <thead className="bg-gray-100 sticky top-0">
                            <tr>
                              <th className="text-left px-3 py-2 text-gray-600 font-medium">Folio</th>
                              <th className="text-left px-3 py-2 text-gray-600 font-medium">Fecha</th>
                              <th className="text-right px-3 py-2 text-gray-600 font-medium">Importe</th>
                              <th className="text-left px-3 py-2 text-gray-600 font-medium">Cliente</th>
                              <th className="text-center px-3 py-2 text-gray-600 font-medium">Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {salesResults.map(sale => (
                              <tr
                                key={sale.id}
                                onClick={() => handleSelectSale(sale)}
                                className="hover:bg-orange-50 cursor-pointer border-b border-gray-100 last:border-0"
                              >
                                <td className="px-3 py-2 font-mono text-blue-600">{sale.id.slice(-8).toUpperCase()}</td>
                                <td className="px-3 py-2 text-gray-700">{formatDateMX(sale.created_at)}</td>
                                <td className="px-3 py-2 text-right text-green-600 font-medium">${sale.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                <td className="px-3 py-2 text-gray-800">{sale.client_name}</td>
                                <td className="px-3 py-2 text-center">
                                  {sale.status === 'pending' ? (
                                    <span className="px-2 py-0.5 bg-yellow-100 text-yellow-700 rounded-full text-xs font-medium">Crédito</span>
                                  ) : (
                                    <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded-full text-xs font-medium">Pagada</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                  {selectedSale && (
                    <div className={`mt-2 p-2 rounded-lg border ${selectedSale.status === 'pending' ? 'bg-yellow-50 border-yellow-200' : 'bg-green-50 border-green-200'}`}>
                      <div className="flex justify-between items-start">
                        <div>
                          <div className={`text-xs font-medium ${selectedSale.status === 'pending' ? 'text-yellow-600' : 'text-green-600'}`}>
                            Venta seleccionada {selectedSale.status === 'pending' ? '(Crédito)' : '(Pagada)'}:
                          </div>
                          <div className={`text-sm font-medium ${selectedSale.status === 'pending' ? 'text-yellow-800' : 'text-green-800'}`}>{selectedSale.id.slice(-8).toUpperCase()}</div>
                          <div className={`text-sm ${selectedSale.status === 'pending' ? 'text-yellow-700' : 'text-green-700'}`}>
                            {selectedSale.client_name}
                          </div>
                          {(() => {
                            const paid = selectedSale.amount_paid || 0;
                            const remaining = Math.max(0, selectedSale.total - paid);
                            return (
                              <div className="text-xs mt-1 space-y-0.5">
                                <div className="flex justify-between">
                                  <span className="text-gray-500">Monto Original:</span>
                                  <span className="font-medium">${selectedSale.total.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-gray-500">Abonado:</span>
                                  <span className="font-medium text-green-600">${paid.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-gray-500">Restante por pagar:</span>
                                  <span className={`font-bold ${remaining > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                    ${remaining.toFixed(2)}
                                  </span>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                        <button
                          onClick={handleClearSale}
                          className="text-green-600 hover:text-green-800 text-xs underline"
                        >
                          Cambiar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Cliente *
                  </label>
                  <select
                    value={newVale.cliente_id}
                    onChange={(e) => setNewVale(prev => ({ ...prev, cliente_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    disabled={loadingClients}
                    required
                  >
                    <option value="">
                      {loadingClients ? 'Cargando clientes...' : 'Seleccionar cliente'}
                    </option>
                    <option value="general">
                      Cliente General - XAXX010101000
                    </option>
                    {clients.map(client => (
                      <option key={client.id} value={client.id}>
                        {client.name} {client.rfc ? `- ${client.rfc}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedSale && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-sm font-medium text-gray-700">
                        Productos a Devolver
                      </label>
                      <button
                        onClick={() => {
                          setSaleItems(prev => prev.map(item => ({ ...item, return_quantity: item.available_quantity ?? item.quantity })));
                        }}
                        className="text-xs px-3 py-1 bg-red-100 text-red-700 rounded-full hover:bg-red-200 transition font-medium"
                      >
                        Devolver Todo
                      </button>
                    </div>

                    {loadingSaleItems ? (
                      <div className="flex items-center justify-center py-4">
                        <div className="animate-spin h-5 w-5 border-2 border-orange-500 border-t-transparent rounded-full"></div>
                        <span className="ml-2 text-sm text-gray-500">Cargando productos...</span>
                      </div>
                    ) : saleItems.length === 0 ? (
                      <p className="text-sm text-gray-500 py-2">No se encontraron productos en esta venta</p>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {saleItems.map((item, index) => (
                          <div key={item.id} className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-800 truncate">{item.product_name}</p>
                              <p className="text-xs text-gray-500">
                                Comprados: {item.quantity} | Precio: ${item.price.toFixed(2)}
                              </p>
                              {(item.returned_quantity ?? 0) > 0 && (
                                <p className={`text-xs font-medium ${item.available_quantity ? 'text-amber-700' : 'text-red-600'}`}>
                                  Ya devuelto: {item.returned_quantity}{item.available_quantity ? ` · Puede devolver: ${item.available_quantity}` : ' · No queda nada por devolver'}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => {
                                  setSaleItems(prev => prev.map((si, i) => 
                                    i === index ? { ...si, return_quantity: Math.max(0, si.return_quantity - 1) } : si
                                  ));
                                }}
                                className="w-7 h-7 flex items-center justify-center bg-gray-200 hover:bg-gray-300 rounded text-gray-700 font-bold text-sm"
                              >
                                -
                              </button>
                              <input
                                autoComplete="off"
                                type="number"
                                min="0"
                                max={item.available_quantity ?? item.quantity}
                                step="any"
                                value={item.return_quantity}
                                disabled={(item.available_quantity ?? item.quantity) <= 0}
                                aria-label={`Cantidad a devolver de ${item.product_name}`}
                                onChange={(e) => {
                                  const val = Math.min(Math.max(0, parseFloat(e.target.value) || 0), item.available_quantity ?? item.quantity);
                                  setSaleItems(prev => prev.map((si, i) => 
                                    i === index ? { ...si, return_quantity: val } : si
                                  ));
                                }}
                                className="w-16 text-center border border-gray-300 rounded py-1 text-sm"
                              />
                              <button
                                onClick={() => {
                                  setSaleItems(prev => prev.map((si, i) => 
                                    i === index ? { ...si, return_quantity: Math.min(si.available_quantity ?? si.quantity, si.return_quantity + 1) } : si
                                  ));
                                }}
                                className="w-7 h-7 flex items-center justify-center bg-orange-200 hover:bg-orange-300 rounded text-orange-700 font-bold text-sm"
                              >
                                +
                              </button>
                            </div>
                            {item.return_quantity > 0 && (
                              <span className="text-sm font-bold text-red-600 min-w-[70px] text-right">
                                -${(item.return_quantity * item.price).toFixed(2)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {returnTotal > 0 && (
                      <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg">
                        <div className="flex justify-between items-center">
                          <span className="text-sm font-medium text-red-700">Total Devolución:</span>
                          <span className="text-lg font-bold text-red-700">${returnTotal.toFixed(2)}</span>
                        </div>
                        <p className="text-xs text-red-500 mt-1">{returnDescription}</p>
                      </div>
                    )}

                    {returnTotal > 0 && (
                      <div className="mt-3">
                        <label className="block text-sm font-medium text-gray-700 mb-2">Tipo de Devolución</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => setReturnType('vale')}
                            className={`p-3 rounded-lg border-2 text-center transition ${
                              returnType === 'vale' 
                                ? 'border-orange-500 bg-orange-50 text-orange-700' 
                                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                            }`}
                          >
                            <FileText size={20} className="mx-auto mb-1" />
                            <span className="text-sm font-medium block">Vale de Devolución</span>
                            <span className="text-xs opacity-75">Para usar en compra futura</span>
                          </button>
                          <button
                            onClick={() => setReturnType('efectivo')}
                            className={`p-3 rounded-lg border-2 text-center transition ${
                              returnType === 'efectivo' 
                                ? 'border-green-500 bg-green-50 text-green-700' 
                                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                            }`}
                          >
                            <DollarSign size={20} className="mx-auto mb-1" />
                            <span className="text-sm font-medium block">Efectivo</span>
                            <span className="text-xs opacity-75">Devolver dinero al cliente</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Factura (opcional)
                  </label>
                  <input
                    autoComplete="off"
                    type="text"
                    value={newVale.factura}
                    onChange={(e) => setNewVale(prev => ({ ...prev, factura: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="FAC-001"
                  />
                </div>

                <div className="flex space-x-3">
                  <button
                    onClick={handleCreateVale}
                    disabled={isSubmitting || !hasReturnItems || !newVale.cliente_id}
                    className={`flex-1 px-4 py-3 text-white rounded-lg font-medium transition ${
                      isSubmitting || !hasReturnItems || !newVale.cliente_id 
                        ? 'bg-gray-300 cursor-not-allowed' 
                        : returnType === 'efectivo'
                          ? 'bg-gradient-to-r from-green-500 to-green-600 hover:opacity-90'
                          : 'bg-gradient-to-r from-orange-500 to-red-500 hover:opacity-90'
                    }`}
                  >
                    {isSubmitting
                      ? 'Procesando...'
                      : returnType === 'efectivo'
                        ? 'Devolver en Efectivo'
                        : 'Crear Vale de Devolución'}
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