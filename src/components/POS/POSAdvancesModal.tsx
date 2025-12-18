import { useState, useEffect } from 'react';
import { X, Search, DollarSign, Calendar, User, Plus, Trash2, Filter, History, CheckCircle, Download, Eye } from 'lucide-react';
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

export function POSAdvancesModal({ onClose, isCashRegisterOpen = false }: POSAdvancesModalProps) {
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
        .select('*')
        .eq('cargo', 'Anticipo de Cliente')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const formattedAdvances: Advance[] = (cashMovements || []).map((mov: any) => ({
        id: mov.id,
        client_id: '',
        client_name: mov.descripcion?.split(' - ')[0] || 'Cliente General',
        amount: Math.abs(mov.monto),
        remaining_amount: Math.abs(mov.monto),
        date: mov.created_at,
        description: mov.descripcion || '',
        status: mov.tipo === 'cancelado' ? 'cancelled' : 'active',
        created_by: mov.usuario || 'Sistema',
        ticket_number: `ANT-${mov.id?.toString().slice(-6)?.toUpperCase() || '000000'}`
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
          tipo: 'otros',
          monto: newAdvance.amount,
          cargo: 'Anticipo de Cliente',
          descripcion: `${client.name} - ${newAdvance.description || 'Anticipo recibido'}`,
          usuario: 'Sistema',
          numero_caja: 'CAJA-01',
          fecha: new Date().toISOString().split('T')[0]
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
    if (!confirm('¿Está seguro de cancelar este anticipo?')) {
      return;
    }

    try {
      const { error } = await supabase
        .from('cash_movements')
        .update({ tipo: 'cancelado' })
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

  const downloadAdvanceTicket = (advance: Advance, salesUsed?: Array<{id: string, date: string, amount: number}>) => {
    const now = new Date();
    const dateStr = now.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const timeStr = now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    
    let ticketContent = `
            FRUTAS FINAS
              Duran
              
BODEGA - Caja:1                     ${dateStr} ${timeStr}
PEPINO 18-19, CENTRAL DE ABASTOS, MORELIA
MORELIA
MORELIA, MICHOACAN CP 58118
TEL. 4433336812 Y 4434270991 WHATS: 4437334131
EMAIL: administracion@duranfrutasfinas.com

ANTICIPO ${advance.ticket_number}

(${advance.client_id?.slice(-3) || '000'}) ${advance.client_name}
`;

    if (salesUsed && salesUsed.length > 0) {
      ticketContent += `
REMISION ID              FECHA           MONTO
------------------------------------------------
`;
      salesUsed.forEach(sale => {
        const saleDate = new Date(sale.date).toLocaleDateString('es-MX', { 
          day: '2-digit', month: '2-digit', year: '2-digit', 
          hour: '2-digit', minute: '2-digit' 
        });
        ticketContent += `${sale.id.slice(-6).padEnd(20)} ${saleDate.padEnd(15)} ${sale.amount.toFixed(2)}\n`;
      });
      ticketContent += `------------------------------------------------\n`;
    }

    ticketContent += `
Este documento avala la cantidad de $${advance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })} pesos, por
concepto de ANTICIPO.
Valido unicamente en el lugar de expedicion y para el
cliente a quien fue emitido.

Documento sin valor legal ni fiscal.
`;

    const blob = new Blob([ticketContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anticipo_${advance.ticket_number}_ffd.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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

  const filteredAdvances = dateFilteredAdvances.filter(advance => {
    const matchesSearch = advance.client_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         advance.ticket_number.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = !statusFilter || advance.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalActive = dateFilteredAdvances.filter(a => a.status === 'active').reduce((sum, a) => sum + a.amount, 0);
  const totalApplied = dateFilteredAdvances.filter(a => a.status === 'applied').reduce((sum, a) => sum + a.amount, 0);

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
                  <table className="w-full text-sm min-w-[600px]">
                    <thead className="bg-gradient-to-r from-green-100 to-emerald-100 sticky top-0">
                      <tr>
                        <th className="text-left p-3 text-gray-700 font-semibold">Ticket</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                        <th className="text-left p-3 text-gray-700 font-semibold">Fecha</th>
                        <th className="text-right p-3 text-gray-700 font-semibold">Monto</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Estado</th>
                        <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-gray-500">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500 mx-auto"></div>
                          </td>
                        </tr>
                      ) : filteredAdvances.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-gray-500">
                            <DollarSign className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                            <p>No se encontraron anticipos</p>
                          </td>
                        </tr>
                      ) : (
                        filteredAdvances.map((advance, index) => (
                          <tr
                            key={advance.id}
                            className={`border-b border-gray-200 ${
                              index % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                            } hover:bg-green-50 transition`}
                          >
                            <td className="p-3 font-mono text-green-600 font-semibold">
                              {advance.ticket_number}
                            </td>
                            <td className="p-3 text-gray-900 font-medium">
                              {advance.client_name}
                            </td>
                            <td className="p-3 text-gray-700">
                              {new Date(advance.date).toLocaleDateString('es-MX')}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-green-600">
                              ${advance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(advance.status)}`}>
                                {getStatusLabel(advance.status)}
                              </span>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center justify-center space-x-2">
                                <button
                                  onClick={() => downloadAdvanceTicket(advance)}
                                  className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded transition"
                                  title="Descargar ticket"
                                >
                                  <Download size={16} />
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
                  <p className="text-yellow-800 font-medium">La caja debe estar abierta para registrar anticipos</p>
                </div>
              )}

              <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
                <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center">
                  <Plus className="mr-2 text-green-600" size={20} />
                  Registrar Nuevo Anticipo
                </h3>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Cliente <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={newAdvance.client_id}
                      onChange={(e) => setNewAdvance(prev => ({ ...prev, client_id: e.target.value }))}
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500"
                      disabled={!isCashRegisterOpen}
                    >
                      <option value="">Seleccionar cliente...</option>
                      {clients.map(client => (
                        <option key={client.id} value={client.id}>{client.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Monto <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-gray-500">$</span>
                      <input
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
                    onClick={handleCreateAdvance}
                    disabled={saving || !isCashRegisterOpen || !newAdvance.client_id || newAdvance.amount <= 0}
                    className="w-full px-4 py-3 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-lg hover:from-green-600 hover:to-emerald-600 disabled:from-gray-300 disabled:to-gray-400 disabled:cursor-not-allowed transition font-semibold text-lg flex items-center justify-center"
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
                  ${lastCreatedAdvance.amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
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
    </div>
  );
}
