import { useState, useEffect } from 'react';
import { X, Search, DollarSign, Calendar, User, Plus, Eye, Trash2, Receipt, Printer, Filter, History, CreditCard, CheckCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Advance {
  id: string;
  client_id: string;
  client_name: string;
  amount: number;
  remaining_amount: number;
  date: string;
  description: string;
  status: 'active' | 'partial' | 'applied' | 'cancelled';
  applied_to_sales: { sale_id: string; amount: number; date: string }[];
  cash_register_id?: string;
  created_by: string;
  ticket_number: string;
}

interface POSAdvancesModalProps {
  onClose: () => void;
  cashRegisterId?: string;
  isCashRegisterOpen?: boolean;
}

type TabType = 'historial' | 'nuevo';
type DateFilterType = 'today' | 'week' | 'month' | 'all' | 'custom';

export function POSAdvancesModal({ onClose, cashRegisterId, isCashRegisterOpen = false }: POSAdvancesModalProps) {
  const [advances, setAdvances] = useState<Advance[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('historial');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  const [dateFilter, setDateFilter] = useState<DateFilterType>('all');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customStartDate, setCustomStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [customEndDate, setCustomEndDate] = useState(new Date().toISOString().split('T')[0]);

  const [newAdvance, setNewAdvance] = useState({
    client_id: '',
    amount: 0,
    description: ''
  });

  const [showTicket, setShowTicket] = useState(false);
  const [lastCreatedAdvance, setLastCreatedAdvance] = useState<Advance | null>(null);

  useEffect(() => {
    fetchAdvances();
    fetchClients();
  }, []);

  const fetchAdvances = async () => {
    try {
      setLoading(true);
      const { data: cashMovements, error } = await supabase
        .from('cash_movements')
        .select(`
          *,
          clients:client_id (name)
        `)
        .eq('concepto', 'anticipo')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedAdvances: Advance[] = (cashMovements || []).map((mov: any) => ({
        id: mov.id,
        client_id: mov.client_id || '',
        client_name: mov.clients?.name || mov.descripcion?.split(' - ')[0] || 'Cliente General',
        amount: Math.abs(mov.monto),
        remaining_amount: Math.abs(mov.monto),
        date: mov.created_at,
        description: mov.descripcion || '',
        status: mov.status === 'cancelled' ? 'cancelled' : 'active',
        applied_to_sales: [],
        cash_register_id: mov.cash_register_id,
        created_by: mov.usuario || 'Sistema',
        ticket_number: `ANT-${mov.id?.slice(-6)?.toUpperCase() || '000000'}`
      }));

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

  const generateTicketNumber = () => {
    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `ANT-${year}${month}${day}-${random}`;
  };

  const handleCreateAdvance = async () => {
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

    setSaving(true);
    try {
      const ticketNumber = generateTicketNumber();
      
      const { data: movement, error } = await supabase
        .from('cash_movements')
        .insert({
          cash_register_id: cashRegisterId,
          tipo: 'entrada',
          monto: newAdvance.amount,
          concepto: 'anticipo',
          descripcion: `${client.name} - ${newAdvance.description || 'Anticipo de cliente'}`,
          client_id: newAdvance.client_id,
          usuario: 'Sistema',
          metodo_pago: 'efectivo'
        })
        .select()
        .single();

      if (error) throw error;

      const createdAdvance: Advance = {
        id: movement.id,
        client_id: newAdvance.client_id,
        client_name: client.name,
        amount: newAdvance.amount,
        remaining_amount: newAdvance.amount,
        date: new Date().toISOString(),
        description: newAdvance.description || 'Anticipo de cliente',
        status: 'active',
        applied_to_sales: [],
        cash_register_id: cashRegisterId,
        created_by: 'Sistema',
        ticket_number: ticketNumber
      };

      setLastCreatedAdvance(createdAdvance);
      setAdvances(prev => [createdAdvance, ...prev]);
      
      setNewAdvance({
        client_id: '',
        amount: 0,
        description: ''
      });
      
      setShowTicket(true);
    } catch (err) {
      console.error('Error creating advance:', err);
      alert('Error al registrar el anticipo');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelAdvance = async (advanceId: string) => {
    if (!confirm('¿Está seguro de cancelar este anticipo? Esta acción no se puede deshacer.')) {
      return;
    }

    try {
      const { error } = await supabase
        .from('cash_movements')
        .update({ status: 'cancelled' })
        .eq('id', advanceId);

      if (error) throw error;

      setAdvances(prev => prev.map(adv => 
        adv.id === advanceId ? { ...adv, status: 'cancelled' } : adv
      ));
      
      alert('Anticipo cancelado correctamente');
    } catch (err) {
      console.error('Error cancelling advance:', err);
      alert('Error al cancelar el anticipo');
    }
  };

  const printTicket = () => {
    if (!lastCreatedAdvance) return;
    
    const ticketContent = `
      <html>
        <head>
          <title>Ticket de Anticipo</title>
          <style>
            body { font-family: 'Courier New', monospace; width: 80mm; margin: 0 auto; padding: 10px; }
            .header { text-align: center; border-bottom: 2px dashed #000; padding-bottom: 10px; margin-bottom: 10px; }
            .title { font-size: 18px; font-weight: bold; }
            .subtitle { font-size: 12px; color: #666; }
            .info { margin: 15px 0; }
            .row { display: flex; justify-content: space-between; margin: 5px 0; font-size: 12px; }
            .total { font-size: 20px; font-weight: bold; text-align: center; margin: 20px 0; padding: 10px; border: 2px solid #000; }
            .footer { text-align: center; font-size: 10px; margin-top: 20px; border-top: 1px dashed #000; padding-top: 10px; }
            @media print { body { width: 80mm; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="title">DURAN ERP</div>
            <div class="subtitle">Comprobante de Anticipo</div>
          </div>
          <div class="info">
            <div class="row"><span>Folio:</span><span>${lastCreatedAdvance.ticket_number}</span></div>
            <div class="row"><span>Fecha:</span><span>${new Date().toLocaleDateString('es-MX')}</span></div>
            <div class="row"><span>Hora:</span><span>${new Date().toLocaleTimeString('es-MX')}</span></div>
          </div>
          <div class="info">
            <div class="row"><span>Cliente:</span></div>
            <div style="font-weight: bold; font-size: 14px;">${lastCreatedAdvance.client_name}</div>
          </div>
          <div class="info">
            <div class="row"><span>Concepto:</span></div>
            <div>${lastCreatedAdvance.description}</div>
          </div>
          <div class="total">
            ANTICIPO: $${lastCreatedAdvance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
          </div>
          <div class="footer">
            <p>Este documento es un comprobante de anticipo.</p>
            <p>Conserve este ticket para futuras referencias.</p>
            <p>Gracias por su preferencia</p>
          </div>
        </body>
      </html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(ticketContent);
      printWindow.document.close();
      printWindow.print();
    }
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

  const filteredAdvances = dateFilteredAdvances.filter(advance => {
    const matchesSearch = advance.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         advance.ticket_number.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || advance.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalActiveAdvances = dateFilteredAdvances.filter(a => a.status === 'active').reduce((sum, a) => sum + a.amount, 0);
  const appliedAdvances = dateFilteredAdvances.filter(a => a.status === 'applied' || a.status === 'partial').reduce((sum, a) => sum + a.amount, 0);
  const activeCount = dateFilteredAdvances.filter(a => a.status === 'active').length;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-800';
      case 'partial': return 'bg-yellow-100 text-yellow-800';
      case 'applied': return 'bg-blue-100 text-blue-800';
      case 'cancelled': return 'bg-red-100 text-red-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'active': return 'Disponible';
      case 'partial': return 'Parcial';
      case 'applied': return 'Aplicado';
      case 'cancelled': return 'Cancelado';
      default: return status;
    }
  };

  const getFilterLabel = (filter: DateFilterType) => {
    switch (filter) {
      case 'today': return 'Hoy';
      case 'week': return 'Semana';
      case 'month': return 'Mes';
      case 'all': return 'Todo';
      case 'custom': return 'Personalizado';
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-2xl lg:max-w-6xl max-h-[95vh] overflow-hidden">
        
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-3 sm:p-4 border-b border-orange-600">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <CreditCard className="text-white" size={24} />
              <div>
                <h2 className="text-white font-bold text-sm sm:text-lg lg:text-xl">Anticipos de Clientes</h2>
                <p className="text-orange-100 text-xs sm:text-sm">Gestión de prepagos y abonos</p>
              </div>
            </div>
            <button onClick={onClose} className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition flex-shrink-0">
              <X size={20} className="sm:w-6 sm:h-6" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex items-center space-x-2 mt-4">
            <button
              onClick={() => setActiveTab('historial')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'historial'
                  ? 'bg-white text-orange-600 shadow-md'
                  : 'bg-white/20 text-white hover:bg-white/30'
              }`}
            >
              <History size={16} />
              <span>Historial</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                activeTab === 'historial' ? 'bg-orange-100 text-orange-700' : 'bg-white/30 text-white'
              }`}>
                {advances.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('nuevo')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-lg font-medium transition ${
                activeTab === 'nuevo'
                  ? 'bg-white text-green-600 shadow-md'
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
              {/* Date Filter Section */}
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
                            ? 'bg-orange-500 text-white shadow-sm'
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
                          type="date"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                          className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 mb-1">Fin</label>
                        <input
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
                        ${totalActiveAdvances.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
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
                        ${appliedAdvances.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs sm:text-sm text-blue-700">Anticipos Aplicados</div>
                    </div>
                  </div>
                </div>

                <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 shadow-sm">
                  <div className="flex items-center">
                    <User className="h-6 w-6 sm:h-8 sm:w-8 text-purple-600 mr-2" />
                    <div>
                      <div className="text-lg sm:text-2xl font-bold text-purple-600">{activeCount}</div>
                      <div className="text-xs sm:text-sm text-purple-700">Activos ({getFilterLabel(dateFilter)})</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 space-y-2 sm:space-y-0">
                <div className="flex flex-col sm:flex-row items-start sm:items-center space-y-2 sm:space-y-0 sm:space-x-3 w-full sm:w-auto">
                  <div className="relative w-full sm:w-auto">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 w-full sm:w-64"
                      placeholder="Buscar por cliente o folio..."
                    />
                  </div>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 w-full sm:w-auto"
                  >
                    <option value="">Todos los estados</option>
                    <option value="active">Disponibles</option>
                    <option value="partial">Parciales</option>
                    <option value="applied">Aplicados</option>
                    <option value="cancelled">Cancelados</option>
                  </select>
                </div>
              </div>

              {/* Table */}
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[700px]">
                    <thead className="bg-gradient-to-r from-orange-100 to-red-100 sticky top-0">
                      <tr>
                        <th className="text-left p-3 text-gray-700 font-semibold">Folio</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                        <th className="text-right p-3 text-gray-700 font-semibold">Monto</th>
                        <th className="text-right p-3 text-gray-700 font-semibold">Disponible</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Estado</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-gray-500">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto"></div>
                          </td>
                        </tr>
                      ) : filteredAdvances.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-gray-500">
                            <Receipt className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                            <p>No se encontraron anticipos</p>
                          </td>
                        </tr>
                      ) : (
                        filteredAdvances.map((advance, index) => (
                          <tr
                            key={advance.id}
                            className={`border-b border-gray-200 ${
                              index % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                            } hover:bg-orange-50 transition`}
                          >
                            <td className="p-3 font-mono text-orange-600 font-semibold">
                              {advance.ticket_number}
                            </td>
                            <td className="p-3 text-gray-900 font-medium">
                              {advance.client_name}
                            </td>
                            <td className="p-3 text-gray-700">
                              {new Date(advance.date).toLocaleDateString('es-MX')}
                              <div className="text-xs text-gray-500">
                                {new Date(advance.date).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-gray-900">
                              ${advance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-green-600">
                              ${advance.remaining_amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(advance.status)}`}>
                                {getStatusText(advance.status)}
                              </span>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center justify-center space-x-2">
                                <button
                                  className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded transition"
                                  title="Ver detalles"
                                >
                                  <Eye size={16} />
                                </button>
                                <button
                                  className="p-1.5 text-orange-600 hover:text-orange-800 hover:bg-orange-100 rounded transition"
                                  title="Imprimir ticket"
                                >
                                  <Printer size={16} />
                                </button>
                                {advance.status === 'active' && (
                                  <button
                                    onClick={() => handleCancelAdvance(advance.id)}
                                    className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-100 rounded transition"
                                    title="Cancelar"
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
                  <div className="flex items-center text-yellow-800">
                    <svg className="h-5 w-5 mr-2" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                    <span className="font-medium">La caja debe estar abierta para registrar anticipos</span>
                  </div>
                </div>
              )}

              <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
                <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center">
                  <Plus className="mr-2 text-green-600" size={20} />
                  Registrar Nuevo Anticipo
                </h3>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Cliente <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={newAdvance.client_id}
                      onChange={(e) => setNewAdvance(prev => ({ ...prev, client_id: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm"
                      disabled={!isCashRegisterOpen}
                    >
                      <option value="">Seleccionar cliente...</option>
                      {clients.map(client => (
                        <option key={client.id} value={client.id}>
                          {client.name} {client.phone ? `- ${client.phone}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Monto del Anticipo <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-gray-500 font-medium">$</span>
                      <input
                        type="number"
                        step="0.01"
                        value={newAdvance.amount || ''}
                        onChange={(e) => setNewAdvance(prev => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))}
                        className="w-full pl-8 pr-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-lg font-semibold"
                        placeholder="0.00"
                        min="0"
                        disabled={!isCashRegisterOpen}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Descripción / Concepto
                    </label>
                    <textarea
                      value={newAdvance.description}
                      onChange={(e) => setNewAdvance(prev => ({ ...prev, description: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-sm"
                      rows={3}
                      placeholder="Ej: Anticipo para compra de mercancía..."
                      disabled={!isCashRegisterOpen}
                    />
                  </div>

                  <div className="pt-4 border-t border-gray-200">
                    <button
                      onClick={handleCreateAdvance}
                      disabled={!isCashRegisterOpen || saving || !newAdvance.client_id || newAdvance.amount <= 0}
                      className="w-full px-4 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-lg hover:from-green-600 hover:to-green-700 disabled:from-gray-300 disabled:to-gray-400 disabled:cursor-not-allowed transition font-semibold text-lg flex items-center justify-center"
                    >
                      {saving ? (
                        <>
                          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                          Procesando...
                        </>
                      ) : (
                        <>
                          <DollarSign className="mr-2" size={20} />
                          Registrar Anticipo
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Info Card */}
              <div className="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                <h4 className="font-medium text-blue-800 mb-2">Información</h4>
                <ul className="text-sm text-blue-700 space-y-1">
                  <li>• El anticipo se registrará como entrada en caja</li>
                  <li>• Se generará un ticket/comprobante automáticamente</li>
                  <li>• El anticipo quedará disponible para aplicar en ventas futuras</li>
                  <li>• Puede aplicarse parcial o totalmente</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Ticket Modal */}
      {showTicket && lastCreatedAdvance && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-gradient-to-r from-green-500 to-green-600 p-4">
              <div className="flex items-center justify-between text-white">
                <h3 className="font-bold flex items-center">
                  <CheckCircle className="mr-2" size={20} />
                  Anticipo Registrado
                </h3>
                <button
                  onClick={() => setShowTicket(false)}
                  className="hover:bg-white/20 rounded-full p-1 transition"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="p-6 text-center">
              <div className="text-4xl font-bold text-green-600 mb-2">
                ${lastCreatedAdvance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
              </div>
              <div className="text-gray-600 mb-4">
                <div className="font-medium">{lastCreatedAdvance.client_name}</div>
                <div className="text-sm">{lastCreatedAdvance.ticket_number}</div>
              </div>

              <div className="flex space-x-3">
                <button
                  onClick={printTicket}
                  className="flex-1 px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 transition flex items-center justify-center"
                >
                  <Printer size={18} className="mr-2" />
                  Imprimir
                </button>
                <button
                  onClick={() => {
                    setShowTicket(false);
                    setActiveTab('historial');
                  }}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
