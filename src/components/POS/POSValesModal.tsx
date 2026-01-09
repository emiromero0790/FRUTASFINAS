import React, { useState, useEffect } from 'react';
import { X, FileText, Search, Eye, Download, Plus, DollarSign, ShoppingCart, Calendar, Filter } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';

type DateFilterType = 'today' | 'week' | 'month' | 'all' | 'range';

interface Vale {
  id: string;
  folio_vale: string;
  folio_remision: string;
  fecha_expedicion: string;
  cliente: string;
  importe: number;
  disponible: number;
  estatus: 'HABILITADO' | 'USADO' | 'VENCIDO';
  tipo: string;
  factura: string;
  descripcion_devolucion?: string;
  venta_id?: string;
}

interface SaleResult {
  id: string;
  client_name: string;
  total: number;
  created_at: string;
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
  const [dateRangeStart, setDateRangeStart] = useState(new Date().toISOString().split('T')[0]);
  const [dateRangeEnd, setDateRangeEnd] = useState(new Date().toISOString().split('T')[0]);
  const [loading, setLoading] = useState(true);
  const [loadingClients, setLoadingClients] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [salesResults, setSalesResults] = useState<SaleResult[]>([]);
  const [salesSearchTerm, setSalesSearchTerm] = useState('');
  const [loadingSales, setLoadingSales] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleResult | null>(null);
  const [showSalesDropdown, setShowSalesDropdown] = useState(false);
  const [newVale, setNewVale] = useState({
    folio_remision: '',
    cliente_id: '',
    importe: 0,
    factura: '',
    descripcion_devolucion: '',
    venta_id: ''
  });

  useEffect(() => {
    fetchVales();
    fetchClients();
  }, []);

  useEffect(() => {
    if (showForm) {
      fetchInitialSales();
      setShowSalesDropdown(true);
    }
  }, [showForm]);

  const fetchVales = async () => {
    try {
      const { data, error } = await supabase
        .from('vales_devolucion')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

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
        factura: item.factura
      }));
      
      setVales(formattedVales);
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
        .select('id, client_name, total, created_at')
        .eq('status', 'paid')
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
        .select('id, client_name, total, created_at')
        .eq('status', 'paid')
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

  const handleSelectSale = (sale: SaleResult) => {
    setSelectedSale(sale);
    const selectedClient = clients.find(c => c.name === sale.client_name);
    setNewVale(prev => ({
      ...prev,
      venta_id: sale.id,
      folio_remision: sale.id.slice(-8).toUpperCase(),
      cliente_id: selectedClient?.id || '',
    }));
    setSalesSearchTerm('');
    setShowSalesDropdown(false);
  };

  const handleClearSale = () => {
    setSelectedSale(null);
    setNewVale(prev => ({
      ...prev,
      venta_id: '',
      folio_remision: '',
    }));
    setShowSalesDropdown(true);
    fetchInitialSales();
  };

  const handleCreateVale = async () => {
    if (!newVale.cliente_id.trim() || newVale.importe <= 0) {
      alert('Por favor complete todos los campos requeridos');
      return;
    }

    if (!newVale.descripcion_devolucion.trim()) {
      alert('Por favor ingrese la descripción de lo que se devuelve');
      return;
    }

    const selectedClient = clients.find(c => c.id === newVale.cliente_id);
    if (!selectedClient) {
      alert('Debe seleccionar un cliente válido');
      return;
    }

    try {
      const folio = `VAL-${Date.now().toString().slice(-6)}`;

      const insertData: any = {
        folio_vale: folio,
        folio_remision: newVale.folio_remision || selectedSale?.id.slice(-8).toUpperCase() || 'N/A',
        fecha_expedicion: new Date().toISOString().split('T')[0],
        cliente: selectedClient.name,
        importe: newVale.importe,
        disponible: newVale.importe,
        estatus: 'HABILITADO',
        tipo: 'Devolución',
        factura: newVale.factura || ''
      };

      const { data, error } = await supabase
        .from('vales_devolucion')
        .insert(insertData)
        .select()
        .single();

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
        descripcion_devolucion: newVale.descripcion_devolucion,
        venta_id: selectedSale?.id
      };

      downloadValeTicket(formattedVale);

      setVales(prev => [formattedVale, ...prev]);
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
      setShowForm(false);
      alert('Vale registrado exitosamente');
    } catch (err) {
      console.error('Error creating vale:', err);
      alert('Error al registrar el vale');
    }
  };

  const downloadValeTicket = (vale: Vale) => {
    const separator = '================================================';
    const separatorThin = '------------------------------------------------';
    const dateStr = new Date(vale.fecha_expedicion).toLocaleDateString('es-MX');
    const timeStr = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

    let ticketContent = `
${separator}
               FRUTAS FINAS DURAN
${separator}
         VALE POR DEVOLUCION
${separator}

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
DESCRIPCION DE LA DEVOLUCION:
${vale.descripcion_devolucion || 'Sin descripción'}
${separatorThin}

${separator}
              MONTO DEL VALE
             $${vale.importe.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
${separator}

AVISO IMPORTANTE:

Este vale es canjeable por productos del mismo
valor en el establecimiento emisor.

Valido unicamente en el lugar de expedicion y 
para el cliente a quien fue emitido.

CONSERVE ESTE COMPROBANTE
${separator}
      Documento sin valor fiscal
      Fecha de impresion: ${new Date().toLocaleDateString('es-MX')}
${separator}
`;

    const blob = new Blob([ticketContent.trim()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vale_devolucion_${vale.folio_vale}_ffd.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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

  const filteredVales = vales.filter(vale => {
    const matchesSearch = vale.cliente.toLowerCase().includes(searchTerm.toLowerCase()) ||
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

  const totalDisponible = filteredVales.reduce((sum, v) => sum + v.disponible, 0);
  const valesHabilitados = filteredVales.filter(v => v.estatus === 'HABILITADO').length;

  const getStatusColor = (estatus: string) => {
    switch (estatus) {
      case 'HABILITADO': return 'bg-green-100 text-green-800';
      case 'USADO': return 'bg-gray-100 text-gray-800';
      case 'VENCIDO': return 'bg-red-100 text-red-800';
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
                  <div className="text-xl font-bold text-yellow-600">{filteredVales.length}</div>
                  <div className="text-sm text-yellow-700">Total Vales</div>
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
                      type="date"
                      value={dateRangeStart}
                      onChange={(e) => setDateRangeStart(e.target.value)}
                      className="px-2 py-1 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">Fin</span>
                    <input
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
                </tr>
              </thead>
              <tbody>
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
                  filteredVales.map((vale, index) => (
                    <tr
                      key={vale.id}
                      className={`border-b border-gray-200 ${
                        index % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                      } hover:bg-orange-50 transition`}
                    >
                      <td className="p-3 font-mono text-orange-600 font-bold">{vale.folio_vale}</td>
                      <td className="p-3 font-mono text-blue-600">{vale.folio_remision}</td>
                      <td className="p-3 text-gray-700">
                        {new Date(vale.fecha_expedicion).toLocaleDateString('es-MX')}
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
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* New Vale Form Modal */}
        {showForm && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 max-h-[90vh] overflow-hidden">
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
                                <td className="px-3 py-2 text-gray-700">{new Date(sale.created_at).toLocaleDateString('es-MX')}</td>
                                <td className="px-3 py-2 text-right text-green-600 font-medium">${sale.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                                <td className="px-3 py-2 text-gray-800">{sale.client_name}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                  {selectedSale && (
                    <div className="mt-2 p-2 bg-green-50 border border-green-200 rounded-lg">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="text-xs text-green-600 font-medium">Venta seleccionada:</div>
                          <div className="text-sm text-green-800 font-medium">{selectedSale.id.slice(-8).toUpperCase()}</div>
                          <div className="text-sm text-green-700">{selectedSale.client_name} - ${selectedSale.total.toFixed(2)}</div>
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
                    {clients.map(client => (
                      <option key={client.id} value={client.id}>
                        {client.name} {client.rfc ? `- ${client.rfc}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Descripción de lo que se devuelve *
                  </label>
                  <textarea
                    value={newVale.descripcion_devolucion}
                    onChange={(e) => setNewVale(prev => ({ ...prev, descripcion_devolucion: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="Ej: 2 cajas de manzana en mal estado, 1 caja de naranja..."
                    rows={3}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Importe del Vale *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={newVale.importe}
                    onChange={(e) => setNewVale(prev => ({ ...prev, importe: parseFloat(e.target.value) || 0 }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                    placeholder="0.00"
                    min="0"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Factura (opcional)
                  </label>
                  <input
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
                    className="flex-1 px-4 py-2 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-lg hover:opacity-90"
                  >
                    Crear Vale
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