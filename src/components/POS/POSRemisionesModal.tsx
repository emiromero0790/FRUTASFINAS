import React, { useState, useEffect, useRef } from 'react';
import { X, FileText, Search, Truck, Printer, History, Calendar, Package, Check, Filter } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useSales } from '../../hooks/useSales';
import { getMexicoCityDate, getMexicoCityDateString, formatDateMX } from '../../utils/timezone';
import { saleFolio } from '../../utils/ids';

/** Crea la remisión con el mismo folio de la venta (REM-XXXXXX). Si otra venta ya
 *  usa esos 6 caracteres, se usa un folio más largo; si esta venta ya tiene
 *  remisión, se regresa su folio en `existing` y no se crea otra. */
const insertRemision = async (saleId: string, row: Record<string, any>) => {
  const attempt = (code: string) => supabase
    .from('remisiones')
    .insert({ ...row, folio: `VTA-${code}`, folio_remision: `REM-${code}` })
    .select()
    .single();
  let result = await attempt(saleFolio(saleId));
  if (result.error?.code === '23505') {
    const { data: found } = await supabase
      .from('remisiones').select('folio_remision').eq('sale_id', saleId).maybeSingle();
    if (found) return { data: null as any, error: null, existing: found.folio_remision as string };
    result = await attempt(saleId.replace(/-/g, '').slice(-10).toUpperCase());
  }
  return { data: result.data as any, error: result.error, existing: null as string | null };
};


interface Remision {
  id: string;
  folio: string;
  folio_remision: string;
  fecha: string;
  created_at?: string;
  importe: number;
  cliente: string;
  estatus: string;
  tipo_pago: string;
  forma_pago: string;
  caja: string;
  dev: string;
  factura: string;
  vendedor: string;
  cajero: string;
  observaciones: string;
  sale_id: string | null;
}

interface POSRemisionesModalProps {
  onClose: () => void;
}

type DateFilterType = 'today' | 'week' | 'month' | 'all' | 'custom';

export function POSRemisionesModal({ onClose }: POSRemisionesModalProps) {
  const { user } = useAuth();
  const { sales } = useSales();
  const [remisiones, setRemisiones] = useState<Remision[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  
  const [showHistorial, setShowHistorial] = useState(false);
  const [historialSearch, setHistorialSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tipoVentaFilter, setTipoVentaFilter] = useState('');
  
  const [historialDateFilter, setHistorialDateFilter] = useState<DateFilterType>('all');
  const [showHistorialDatePicker, setShowHistorialDatePicker] = useState(false);
  const [historialCustomStartDate, setHistorialCustomStartDate] = useState(getMexicoCityDateString());
  const [historialCustomEndDate, setHistorialCustomEndDate] = useState(getMexicoCityDateString());
  
  // States for main view date filters
  const [mainDateFilter, setMainDateFilter] = useState<DateFilterType>('all');
  const [showMainDatePicker, setShowMainDatePicker] = useState(false);
  const [mainCustomStartDate, setMainCustomStartDate] = useState(getMexicoCityDateString());
  const [mainCustomEndDate, setMainCustomEndDate] = useState(getMexicoCityDateString());
  
  // State for double-click detection
  const [lastClickTime, setLastClickTime] = useState<number>(0);
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);

  useEffect(() => {
    fetchRemisiones();
  }, []);

  const fetchRemisiones = async () => {
    try {
      const { data, error } = await supabase
        .from('remisiones')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedRemisiones: Remision[] = (data || []).map((remision: any) => ({
        id: remision.id,
        folio: remision.folio,
        folio_remision: remision.folio_remision,
        fecha: remision.fecha,
        created_at: remision.created_at,
        importe: remision.importe,
        cliente: remision.cliente,
        estatus: remision.estatus,
        tipo_pago: remision.tipo_pago,
        forma_pago: remision.forma_pago,
        caja: remision.caja,
        dev: remision.dev,
        factura: remision.factura,
        vendedor: remision.vendedor,
        cajero: remision.cajero,
        observaciones: remision.observaciones,
        sale_id: remision.sale_id || null
      }));
      
      setRemisiones(formattedRemisiones);
    } catch (err) {
      console.error('Error fetching remisiones:', err);
    } finally {
      setLoading(false);
    }
  };

  const handlePrintTicket = async (remision: Remision) => {
    let items: { product_name: string; quantity: number; total: number }[] = [];
    if (remision.sale_id) {
      const { data: saleItems, error: itemsError } = await supabase
        .from('sale_items')
        .select('product_name, quantity, total')
        .eq('sale_id', remision.sale_id);

      if (!itemsError && saleItems) {
        items = saleItems;
      }
    }

    const productsTableHtml = items.length > 0 ? `
          <div class="products-section">
            <div class="info-title">Detalle de Productos</div>
            <table class="products-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th style="text-align: center;">Cant.</th>
                  <th style="text-align: right;">Total</th>
                </tr>
              </thead>
              <tbody>
                ${items.map(item => `
                  <tr>
                    <td>${item.product_name}</td>
                    <td style="text-align: center;">${item.quantity}</td>
                    <td style="text-align: right;">$${item.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
    ` : '';

    const originalSaleTotal = items.reduce((sum, item) => sum + item.total, 0);
    const isCredito = remision.tipo_pago?.toLowerCase().includes('crédito') || remision.tipo_pago?.toLowerCase().includes('credito');
    const hasAbonos = isCredito && items.length > 0 && Math.abs(originalSaleTotal - remision.importe) > 0.5;
    const previousTotalHtml = hasAbonos ? `
          <div style="text-align: center; font-size: 14px; color: #6B7280; margin-bottom: 8px;">
            Total de la venta antes de abonos: <strong style="color:#374151;">$${originalSaleTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
          </div>
    ` : '';

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
        <head>
          <title>Remision_${remision.folio}</title>
          <style>
            body { font-family: Arial, sans-serif; font-size: 14px; margin: 40px; line-height: 1.6; color: #333; }
            .header { text-align: left; margin-bottom: 40px; border-bottom: 3px solid #3B82F6; padding-bottom: 20px; }
            .logo-section { display: block; margin-bottom: 25px; }
            .logo-section img { max-height: 120px; margin-bottom: 20px; }
            .company-name { font-size: 32px; font-weight: bold; color: #1F2937; }
            .document-title { font-size: 24px; font-weight: bold; color: #3B82F6; margin-bottom: 15px; }
            .document-info { display: flex; justify-content: space-between; margin-bottom: 30px; background-color: #F3F4F6; padding: 20px; border-radius: 8px; }
            .info-section { flex: 1; margin-right: 20px; }
            .info-title { font-weight: bold; color: #374151; margin-bottom: 10px; font-size: 16px; }
            .info-item { margin: 8px 0; display: flex; justify-content: space-between; }
            .info-label { color: #6B7280; font-weight: 500; }
            .info-value { font-weight: bold; color: #1F2937; }
            .products-section { margin: 20px 0; }
            .products-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            .products-table th { background-color: #3B82F6; color: white; padding: 10px 8px; text-align: left; font-weight: bold; font-size: 13px; }
            .products-table td { padding: 8px; border-bottom: 1px solid #E5E7EB; font-size: 13px; }
            .products-table tr:nth-child(even) { background-color: #F9FAFB; }
            .total-amount { font-size: 28px; font-weight: bold; color: #059669; text-align: center; margin: 20px 0; }
            .signature-section { display: flex; justify-content: space-between; margin-top: 60px; }
            .signature-box { text-align: center; width: 200px; }
            .signature-line { border-top: 2px solid #374151; margin-bottom: 10px; }
            .footer { text-align: center; margin-top: 50px; padding-top: 20px; border-top: 2px solid #E5E7EB; color: #6B7280; font-size: 12px; }
            @media print { body { margin: 20px; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="logo-section">
              <img src="https://raw.githubusercontent.com/Aquilini-0-0/Abarrotes/main/public/logoduran2.png" alt="DURAN" />
            </div>
            <div class="company-name">DURAN ERP</div>
            <div class="document-title">REMISIÓN DE ENTREGA</div>
            <div>Fecha de impresión: ${new Date().toLocaleString('es-MX')}</div>
          </div>
          <div class="document-info">
            <div class="info-section">
              <div class="info-title">Documento</div>
              <div class="info-item"><span class="info-label">Folio:</span><span class="info-value">${remision.folio}</span></div>
              <div class="info-item"><span class="info-label">Folio Remisión:</span><span class="info-value">${remision.folio_remision}</span></div>
              <div class="info-item"><span class="info-label">Fecha:</span><span class="info-value">${remision.fecha}${remision.created_at ? ' · ' + new Date(remision.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true }) : ''}</span></div>
            </div>
            <div class="info-section">
              <div class="info-title">Cliente</div>
              <div class="info-item"><span class="info-label">Nombre:</span><span class="info-value">${remision.cliente}</span></div>
              <div class="info-item"><span class="info-label">Tipo Pago:</span><span class="info-value">${remision.tipo_pago}</span></div>
            </div>
          </div>
          ${productsTableHtml}
          ${previousTotalHtml}
          <div class="total-amount">TOTAL: $${remision.importe.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          ${remision.observaciones ? `<div style="background:#FFFBEB;padding:15px;border-radius:8px;margin:20px 0;"><strong>Observaciones:</strong> ${remision.observaciones}</div>` : ''}
          <div class="signature-section">
            <div class="signature-box"><div class="signature-line"></div><div>ENTREGÓ</div></div>
            <div class="signature-box"><div class="signature-line"></div><div>RECIBIÓ</div></div>
          </div>
          <div class="footer"><div>SISTEMA ERP DURAN - Remisión de Entrega</div></div>
        </body>
        </html>
      `);
      printWindow.document.close();
      setTimeout(() => printWindow.print(), 250);
    }
  };

  const handleCreateRemision = async () => {
    if (!selectedSaleId) {
      alert('Por favor seleccione un pedido de la lista');
      return;
    }

    const selectedSale = sales.find(s => s.id === selectedSaleId);
    if (!selectedSale) {
      alert('Pedido no encontrado');
      return;
    }

    setSaving(true);

    try {
      const { data, error, existing } = await insertRemision(selectedSaleId, {
          sale_id: selectedSaleId,
          fecha: selectedSale.date,
          created_at: selectedSale.created_at || undefined,
          importe: selectedSale.total,
          cliente: selectedSale.client_name,
          estatus: 'CERRADA',
          tipo_pago: selectedSale.status === 'paid' ? 'Contado' : 'Crédito',
          forma_pago: selectedSale.status === 'paid' ? 'Efectivo' : 'Crédito',
          caja: 'CAJA-01',
          dev: 'NO',
          factura: selectedSale.status === 'paid' ? `FAC-${selectedSale.id.slice(-3)}` : 'Pendiente',
          vendedor: user?.name || 'Usuario',
          cajero: user?.name || 'Usuario',
          observaciones: (selectedSale as any).observations || ''
        });

      if (existing) {
        alert(`Esta venta ya tiene la remisión ${existing}. Búsquela en el historial.`);
        return;
      }
      if (error) throw error;

      // Supabase ignores created_at on INSERT — patch it immediately with the sale's timestamp
      const saleCreatedAt = selectedSale.created_at;
      if (saleCreatedAt) {
        await supabase.from('remisiones').update({ created_at: saleCreatedAt }).eq('id', data.id);
      }

      const newRemisionData: Remision = {
        id: data.id,
        folio: data.folio,
        folio_remision: data.folio_remision,
        fecha: data.fecha,
        created_at: saleCreatedAt || data.created_at,
        importe: data.importe,
        cliente: data.cliente,
        estatus: data.estatus,
        tipo_pago: data.tipo_pago,
        forma_pago: data.forma_pago,
        caja: data.caja,
        dev: data.dev,
        factura: data.factura,
        vendedor: data.vendedor,
        cajero: data.cajero,
        observaciones: data.observaciones,
        sale_id: data.sale_id || null
      };

      setRemisiones(prev => [newRemisionData, ...prev]);
      setSelectedSaleId(null);
      alert(`Remisión ${data.folio_remision} creada exitosamente`);
    } catch (err) {
      console.error('Error creating remision:', err);
      alert('Error al crear la remisión');
    } finally {
      setSaving(false);
    }
  };

  // Helper function to get date range for main filter
  const getMainDateRange = () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (mainDateFilter) {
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
          start: new Date(mainCustomStartDate), 
          end: new Date(new Date(mainCustomEndDate).getTime() + 24 * 60 * 60 * 1000) 
        };
      default:
        return null;
    }
  };

  const mainDateRange = getMainDateRange();

  const getMainFilterLabel = (filter: DateFilterType) => {
    switch (filter) {
      case 'today': return 'Hoy';
      case 'week': return 'Semana';
      case 'month': return 'Mes';
      case 'all': return 'Todo';
      case 'custom': return 'Rango';
    }
  };

  // Apply date filter to sales
  const dateFilteredSales = mainDateRange 
    ? sales.filter(sale => {
        const saleDate = new Date(sale.date);
        return saleDate >= mainDateRange.start && saleDate < mainDateRange.end;
      })
    : sales;

  const filteredSales = dateFilteredSales.filter(sale =>
    sale.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    sale.id.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Handle row click for selection and double-click for auto-create
  const handleRowClick = (saleId: string) => {
    const now = Date.now();
    const isDoubleClick = lastClickedId === saleId && now - lastClickTime < 300;
    
    if (isDoubleClick) {
      // Double-click: auto-create remision
      handleAutoCreateRemision(saleId);
    } else {
      // Single click: select to show details in right panel
      setSelectedSaleId(saleId);
    }
    
    setLastClickTime(now);
    setLastClickedId(saleId);
  };

  // Auto-create remision with double-click
  const handleAutoCreateRemision = async (saleId: string) => {
    const sale = sales.find(s => s.id === saleId);
    if (!sale) return;
    
    const saleObservations = (sale as any).observations || '';

    setSaving(true);

    try {
      const { data, error, existing } = await insertRemision(saleId, {
          sale_id: saleId,
          fecha: sale.date,
          created_at: sale.created_at || undefined,
          importe: sale.total,
          cliente: sale.client_name,
          estatus: 'CERRADA',
          tipo_pago: sale.status === 'paid' ? 'Contado' : 'Crédito',
          forma_pago: sale.status === 'paid' ? 'Efectivo' : 'Crédito',
          caja: 'CAJA-01',
          dev: 'NO',
          factura: sale.status === 'paid' ? `FAC-${sale.id.slice(-3)}` : 'Pendiente',
          vendedor: user?.name || 'Usuario',
          cajero: user?.name || 'Usuario',
          observaciones: saleObservations
        });

      if (existing) {
        alert(`Esta venta ya tiene la remisión ${existing}. Búsquela en el historial.`);
        return;
      }
      if (error) throw error;

      // Supabase ignores created_at on INSERT — patch it immediately with the sale's timestamp
      const saleCreatedAt = sale.created_at;
      if (saleCreatedAt) {
        await supabase.from('remisiones').update({ created_at: saleCreatedAt }).eq('id', data.id);
      }

      const newRemisionData: Remision = {
        id: data.id,
        folio: data.folio,
        folio_remision: data.folio_remision,
        fecha: data.fecha,
        created_at: saleCreatedAt || data.created_at,
        importe: data.importe,
        cliente: data.cliente,
        estatus: data.estatus,
        tipo_pago: data.tipo_pago,
        forma_pago: data.forma_pago,
        caja: data.caja,
        dev: data.dev,
        factura: data.factura,
        vendedor: data.vendedor,
        cajero: data.cajero,
        observaciones: data.observaciones,
        sale_id: data.sale_id || null
      };

      setRemisiones(prev => [newRemisionData, ...prev]);
      setSelectedSaleId(null);
      alert(`Remisión ${data.folio_remision} creada exitosamente`);
    } catch (err) {
      console.error('Error creating remision:', err);
      alert('Error al crear la remisión automáticamente');
    } finally {
      setSaving(false);
    }
  };

  const getHistorialDateRange = () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    switch (historialDateFilter) {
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
          start: new Date(historialCustomStartDate), 
          end: new Date(new Date(historialCustomEndDate).getTime() + 24 * 60 * 60 * 1000) 
        };
      default:
        return null;
    }
  };

  const historialDateRange = getHistorialDateRange();

  const dateFilteredRemisiones = remisiones.filter(remision => {
    if (!historialDateRange) return true;
    const remisionDate = new Date(remision.fecha);
    return remisionDate >= historialDateRange.start && remisionDate < historialDateRange.end;
  });

  const filteredRemisiones = dateFilteredRemisiones.filter(remision => {
    const matchesSearch = remision.cliente.toLowerCase().includes(historialSearch.toLowerCase()) ||
                         remision.folio.toLowerCase().includes(historialSearch.toLowerCase()) ||
                         remision.folio_remision.toLowerCase().includes(historialSearch.toLowerCase());
    const matchesStatus = !statusFilter || remision.estatus === statusFilter;
    const matchesTipoVenta = !tipoVentaFilter || remision.tipo_pago === tipoVentaFilter;
    return matchesSearch && matchesStatus && matchesTipoVenta;
  });

  const [selectedIdx, setSelectedIdx] = useState(0);
  const salesBodyRef = useRef<HTMLTableSectionElement>(null);
  const remisionesBodyRef = useRef<HTMLTableSectionElement>(null);
  const filteredSalesRef = useRef<typeof filteredSales>([]);
  const filteredRemisionesRef = useRef<typeof filteredRemisiones>([]);
  filteredSalesRef.current = filteredSales;
  filteredRemisionesRef.current = filteredRemisiones;

  // Reset idx on filter change
  useEffect(() => { setSelectedIdx(0); }, [filteredSales.length, filteredRemisiones.length, showHistorial]);

  // Auto-scroll
  useEffect(() => {
    const bodyRef = showHistorial ? remisionesBodyRef : salesBodyRef;
    if (!bodyRef.current) return;
    const row = bodyRef.current.querySelector(`[data-row-idx="${selectedIdx}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedIdx, showHistorial]);

  // Keyboard nav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const list = showHistorial ? filteredRemisionesRef.current : filteredSalesRef.current;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedIdx(prev => Math.min(prev + 1, list.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); setSelectedIdx(prev => Math.max(prev - 1, 0)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showHistorial]);

  const getHistorialFilterLabel = (filter: DateFilterType) => {
    switch (filter) {
      case 'today': return 'Hoy';
      case 'week': return 'Semana';
      case 'month': return 'Mes';
      case 'all': return 'Todo';
      case 'custom': return 'Personalizado';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status.toUpperCase()) {
      case 'CERRADA': return 'bg-green-100 text-green-800';
      case 'PENDIENTE': return 'bg-yellow-100 text-yellow-800';
      case 'CANCELADA': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const selectedSale = sales.find(s => s.id === selectedSaleId);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-7xl h-[95vh] overflow-hidden flex flex-col">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-3 sm:p-4 flex-shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <Truck className="text-white" size={24} />
              <div>
                <h2 className="text-white font-bold text-lg sm:text-xl">Crear Remisión</h2>
                <p className="text-orange-100 text-xs sm:text-sm">Seleccione un pedido para generar remisión</p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setShowHistorial(true)}
                className="flex items-center space-x-2 px-3 py-2 bg-white/20 text-white rounded-lg hover:bg-white/30 transition"
              >
                <History size={18} />
                <span className="hidden sm:inline">Historial</span>
                <span className="text-xs bg-white/30 px-2 py-0.5 rounded-full">{remisiones.length}</span>
              </button>
              <button onClick={onClose} className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition">
                <X size={20} />
              </button>
            </div>
          </div>
        </div>

        {/* Main Content - Two columns */}
        <div className="flex-1 flex overflow-hidden">
          
          {/* Left: Orders Table */}
          <div className="flex-1 flex flex-col border-r border-gray-200 overflow-hidden">
            {/* Search */}
            <div className="p-3 border-b border-gray-200 bg-gray-50">
              <div className="relative mb-3">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  autoComplete="off"
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  placeholder="Buscar pedido por cliente o folio..."
                />
              </div>
              
              {/* Date Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center mr-2">
                  <Filter size={14} className="text-gray-500 mr-1" />
                  <span className="text-xs font-medium text-gray-700">Filtrar:</span>
                </div>
                
                <div className="flex flex-wrap gap-1.5">
                  {(['today', 'week', 'month', 'all'] as DateFilterType[]).map((filter) => (
                    <button
                      key={filter}
                      onClick={() => {
                        setMainDateFilter(filter);
                        setShowMainDatePicker(false);
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                        mainDateFilter === filter && !showMainDatePicker
                          ? 'bg-orange-500 text-white shadow-sm'
                          : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      {getMainFilterLabel(filter)}
                    </button>
                  ))}
                  
                  <button
                    onClick={() => {
                      setMainDateFilter('custom');
                      setShowMainDatePicker(!showMainDatePicker);
                    }}
                    className={`flex items-center px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                      mainDateFilter === 'custom'
                        ? 'bg-blue-500 text-white shadow-sm'
                        : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    <Calendar size={12} className="mr-1" />
                    Rango
                  </button>
                </div>
              </div>
              
              {showMainDatePicker && mainDateFilter === 'custom' && (
                <div className="mt-2 p-2 bg-white rounded-lg border border-blue-200">
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Inicio</label>
                      <input
                        autoComplete="off"
                        type="date"
                        value={mainCustomStartDate}
                        onChange={(e) => setMainCustomStartDate(e.target.value)}
                        className="px-2 py-1 border border-gray-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Fin</label>
                      <input
                        autoComplete="off"
                        type="date"
                        value={mainCustomEndDate}
                        onChange={(e) => setMainCustomEndDate(e.target.value)}
                        className="px-2 py-1 border border-gray-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <button
                      onClick={() => setShowMainDatePicker(false)}
                      className="px-2.5 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors text-xs"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto">
              <table className="w-full text-sm">
                <thead className="bg-orange-100 sticky top-0">
                  <tr>
                    <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Folio</th>
                    <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold">Cliente</th>
                    <th className="text-left p-2 sm:p-3 text-gray-700 font-semibold hidden md:table-cell">Fecha</th>
                    <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold hidden sm:table-cell">Productos</th>
                    <th className="text-right p-2 sm:p-3 text-gray-700 font-semibold">Total</th>
                    <th className="text-center p-2 sm:p-3 text-gray-700 font-semibold">Estado</th>
                  </tr>
                </thead>
                <tbody ref={salesBodyRef}>
                  {filteredSales.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-gray-500">
                        <Package className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                        <p>No hay pedidos disponibles</p>
                      </td>
                    </tr>
                  ) : (
                    filteredSales.map((sale, index) => (
                      <React.Fragment key={sale.id}>
                        <tr
                          data-row-idx={index}
                          onClick={() => handleRowClick(sale.id)}
                          className={`border-b border-gray-100 cursor-pointer transition ${
                            selectedSaleId === sale.id 
                              ? 'bg-orange-100 border-l-4 border-l-orange-500' 
                              : index === selectedIdx && !showHistorial ? 'bg-blue-100 border-blue-300'
                              : index % 2 === 0 ? 'bg-white hover:bg-orange-50' : 'bg-gray-50 hover:bg-orange-50'
                          }`}
                          title="Clic: ver detalles | Doble-clic: crear remisión"
                        >
                          <td className="p-2 sm:p-3 font-mono text-orange-600 font-semibold">
                            #{sale.id.slice(-6).toUpperCase()}
                          </td>
                          <td className="p-2 sm:p-3 text-gray-900 font-medium">
                            {sale.client_name}
                          </td>
                          <td className="p-2 sm:p-3 text-gray-600 hidden md:table-cell">
                            <div>{formatDateMX(sale.date)}</div>
                            {sale.created_at && (
                              <div className="text-xs text-gray-400">
                                {new Date(sale.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })}
                              </div>
                            )}
                          </td>
                          <td className="p-2 sm:p-3 text-center hidden sm:table-cell">
                            <span className="bg-gray-100 text-gray-700 px-2 py-1 rounded-full text-xs">
                              {sale.items.length}
                            </span>
                          </td>
                          <td className="p-2 sm:p-3 text-right font-mono font-bold text-green-600">
                            ${sale.total.toLocaleString('es-MX')}
                          </td>
                          <td className="p-2 sm:p-3 text-center">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                              sale.status === 'paid' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                            }`}>
                              {sale.status === 'paid' ? 'Pagado' : 'Pendiente'}
                            </span>
                          </td>
                        </tr>
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer info */}
            <div className="p-2 bg-gray-50 border-t border-gray-200 text-xs text-gray-500 flex-shrink-0">
              {filteredSales.length} pedidos • <span className="font-medium">Clic: seleccionar</span> • <span className="font-medium text-orange-600">Doble-clic: crear remisión</span>
            </div>
          </div>

          {/* Right: Create Form */}
          <div className="w-80 lg:w-96 flex flex-col bg-gray-50 overflow-hidden">
            <div className="p-4 flex-shrink-0">
              <h3 className="font-bold text-gray-900 flex items-center mb-4">
                <FileText className="mr-2 text-orange-600" size={20} />
                Datos de Remisión
              </h3>
            </div>

            <div className="flex-1 overflow-auto px-4">
              {selectedSale ? (
                <div className="space-y-4">
                  {/* Selected Order Info */}
                  <div className="bg-white border border-orange-200 rounded-lg p-3 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-gray-500">Pedido Seleccionado</span>
                      <Check className="text-green-500" size={16} />
                    </div>
                    <div className="font-bold text-orange-600 text-lg">
                      #{selectedSale.id.slice(-6).toUpperCase()}
                    </div>
                    <div className="text-gray-900 font-medium mt-1">
                      {selectedSale.client_name}
                    </div>
                    <div className="flex justify-between items-center mt-2 pt-2 border-t border-gray-100">
                      <span className="text-sm text-gray-600">{selectedSale.items.length} productos</span>
                      <span className="text-lg font-bold text-green-600">
                        ${selectedSale.total.toLocaleString('es-MX')}
                      </span>
                    </div>
                  </div>

                  {/* Product Details */}
                  <div className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
                    <div className="bg-gray-100 px-3 py-2 border-b border-gray-200">
                      <span className="font-semibold text-gray-700 text-sm flex items-center">
                        <Package className="mr-2 text-orange-500" size={16} />
                        Detalle de Productos
                      </span>
                    </div>
                    {(selectedSale as any).observations && (
                      <div className="bg-yellow-50 border-b border-yellow-200 px-3 py-2 text-xs">
                        <span className="font-medium text-yellow-800">Obs: </span>
                        <span className="text-yellow-700">{(selectedSale as any).observations}</span>
                      </div>
                    )}
                    <div className="max-h-48 overflow-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-gray-50 sticky top-0">
                          <tr>
                            <th className="text-left p-2 font-medium text-gray-600">Producto</th>
                            <th className="text-center p-2 font-medium text-gray-600">Cant.</th>
                            <th className="text-right p-2 font-medium text-gray-600">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedSale.items.map((item, idx) => (
                            <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                              <td className="p-2 text-gray-800 truncate max-w-[120px]" title={item.product_name}>{item.product_name}</td>
                              <td className="p-2 text-center font-medium text-blue-600">{item.quantity}</td>
                              <td className="p-2 text-right font-medium text-green-600">${item.total.toLocaleString('es-MX')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Folio automático (solo lectura) */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Folio de Remisión
                    </label>
                    <input
                      autoComplete="off"
                      type="text"
                      value={selectedSaleId ? `REM-${saleFolio(selectedSaleId)}` : '—'}
                      readOnly
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-gray-100 text-gray-700 font-mono"
                    />
                    <p className="text-xs text-gray-500 mt-1">Folio generado automáticamente</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-gray-400">
                  <Truck className="h-16 w-16 mb-4 opacity-50" />
                  <p className="text-center">
                    Selecciona un pedido de la lista para crear una remisión
                  </p>
                </div>
              )}
            </div>

            {/* Create Button - Siempre activo */}
            <div className="p-4 border-t border-gray-200 flex-shrink-0">
              <button
                onClick={handleCreateRemision}
                disabled={saving}
                className="w-full px-4 py-3 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-lg hover:from-orange-600 hover:to-red-600 disabled:from-gray-300 disabled:to-gray-400 disabled:cursor-not-allowed transition font-semibold flex items-center justify-center"
              >
                {saving ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                    Procesando...
                  </>
                ) : (
                  <>
                    <Truck className="mr-2" size={18} />
                    Crear Remisión
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Historial Modal */}
      {showHistorial && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-500 to-blue-600 p-4 flex-shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <History className="text-white" size={24} />
                  <div>
                    <h3 className="text-white font-bold text-lg">Historial de Remisiones</h3>
                    <p className="text-blue-100 text-sm">{remisiones.length} remisiones registradas</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowHistorial(false)}
                  className="text-white hover:bg-white hover:text-blue-500 rounded-full p-1 transition"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Date Filters */}
            <div className="p-3 border-b border-gray-200 bg-gray-50">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="flex items-center mr-2">
                  <Filter size={16} className="text-gray-500 mr-2" />
                  <span className="text-sm font-medium text-gray-700">Filtrar:</span>
                </div>
                
                <div className="flex flex-wrap gap-2">
                  {(['today', 'week', 'month', 'all'] as DateFilterType[]).map((filter) => (
                    <button
                      key={filter}
                      onClick={() => {
                        setHistorialDateFilter(filter);
                        setShowHistorialDatePicker(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        historialDateFilter === filter && !showHistorialDatePicker
                          ? 'bg-blue-500 text-white shadow-sm'
                          : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      {getHistorialFilterLabel(filter)}
                    </button>
                  ))}
                  
                  <button
                    onClick={() => {
                      setHistorialDateFilter('custom');
                      setShowHistorialDatePicker(!showHistorialDatePicker);
                    }}
                    className={`flex items-center px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      historialDateFilter === 'custom'
                        ? 'bg-blue-500 text-white shadow-sm'
                        : 'bg-white text-gray-600 border border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    <Calendar size={14} className="mr-1" />
                    Rango
                  </button>
                </div>
              </div>
              
              {showHistorialDatePicker && historialDateFilter === 'custom' && (
                <div className="mb-3 p-3 bg-white rounded-lg border border-blue-200">
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Inicio</label>
                      <input
                        autoComplete="off"
                        type="date"
                        value={historialCustomStartDate}
                        onChange={(e) => setHistorialCustomStartDate(e.target.value)}
                        className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Fin</label>
                      <input
                        autoComplete="off"
                        type="date"
                        value={historialCustomEndDate}
                        onChange={(e) => setHistorialCustomEndDate(e.target.value)}
                        className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <button
                      onClick={() => setShowHistorialDatePicker(false)}
                      className="px-3 py-1.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors text-sm"
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              )}

              {/* Search and Status Filter */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-48">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                  <input
                    autoComplete="off"
                    type="text"
                    value={historialSearch}
                    onChange={(e) => setHistorialSearch(e.target.value)}
                    className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Buscar por cliente o folio..."
                  />
                </div>
                <select
                  value={tipoVentaFilter}
                  onChange={(e) => setTipoVentaFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Tipo de Venta</option>
                  <option value="Contado">Pagadas</option>
                  <option value="Crédito">A Crédito</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Todos los estados</option>
                  <option value="CERRADA">Cerradas</option>
                  <option value="PENDIENTE">Pendientes</option>
                  <option value="CANCELADA">Canceladas</option>
                </select>
              </div>
            </div>

            {/* Summary */}
            <div className="p-3 bg-blue-50 border-b border-blue-200 grid grid-cols-3 gap-3 flex-shrink-0">
              <div className="text-center">
                <div className="text-xl font-bold text-blue-600">{filteredRemisiones.length}</div>
                <div className="text-xs text-blue-700">Total</div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-green-600">
                  {filteredRemisiones.filter(r => r.estatus === 'CERRADA').length}
                </div>
                <div className="text-xs text-green-700">Cerradas</div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-yellow-600">
                  {filteredRemisiones.filter(r => r.estatus === 'PENDIENTE').length}
                </div>
                <div className="text-xs text-yellow-700">Pendientes</div>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-100 sticky top-0">
                  <tr>
                    <th className="text-left p-3 text-gray-700 font-semibold">Folio</th>
                    <th className="text-left p-3 text-gray-700 font-semibold">Folio Rem.</th>
                    <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                    <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                    <th className="text-right p-3 text-gray-700 font-semibold">Importe</th>
                    <th className="text-center p-3 text-gray-700 font-semibold">Tipo Venta</th>
                    <th className="text-center p-3 text-gray-700 font-semibold">Forma Pago</th>
                    <th className="text-center p-3 text-gray-700 font-semibold">Estado</th>
                    <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody ref={remisionesBodyRef}>
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-gray-500">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mx-auto"></div>
                      </td>
                    </tr>
                  ) : filteredRemisiones.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-gray-500">
                        <FileText className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                        <p>No se encontraron remisiones</p>
                      </td>
                    </tr>
                  ) : (
                    filteredRemisiones.map((remision, index) => (
                      <tr
                        key={remision.id}
                        data-row-idx={index}
                        className={`border-b border-gray-200 transition ${
                          index === selectedIdx && showHistorial ? 'bg-blue-100 border-blue-300' : index % 2 === 0 ? 'bg-white hover:bg-blue-50' : 'bg-gray-50 hover:bg-blue-50'
                        }`}
                      >
                        <td className="p-3 font-mono text-blue-600 font-semibold">
                          {remision.folio}
                        </td>
                        <td className="p-3 font-mono text-gray-900">
                          {remision.folio_remision}
                        </td>
                        <td className="p-3 text-gray-900 font-medium">
                          {remision.cliente}
                        </td>
                        <td className="p-3 text-gray-700">
                          <div>{formatDateMX(remision.fecha)}</div>
                          {remision.created_at && (
                            <div className="text-xs text-gray-400">
                              {new Date(remision.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-green-600">
                          ${remision.importe.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                            remision.tipo_pago === 'Contado' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                          }`}>
                            {remision.tipo_pago === 'Contado' ? 'Pagada' : 'Crédito'}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                            remision.forma_pago === 'Efectivo' ? 'bg-green-100 text-green-800' :
                            remision.forma_pago === 'Transferencia' ? 'bg-blue-100 text-blue-800' :
                            remision.forma_pago === 'Tarjeta' ? 'bg-purple-100 text-purple-800' :
                            remision.forma_pago === 'Vales' ? 'bg-orange-100 text-orange-800' :
                            remision.forma_pago === 'Mixto' ? 'bg-indigo-100 text-indigo-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {remision.forma_pago || 'N/A'}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(remision.estatus)}`}>
                            {remision.estatus}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center space-x-2">
                            <button
                              onClick={() => handlePrintTicket(remision)}
                              className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded transition"
                              title="Imprimir"
                            >
                              <Printer size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="p-3 bg-gray-50 border-t border-gray-200 flex justify-end flex-shrink-0">
              <button
                onClick={() => setShowHistorial(false)}
                className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
