import { useState, useEffect } from 'react';
import { X, Users, DollarSign, Eye, Download, FileSpreadsheet, Calendar } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useClients } from '../../hooks/useClients';
import { getMexicoCityDate, getMexicoCityDateString } from '../../utils/timezone';

interface ClienteCreditoData {
  id: string;
  nombre: string;
  credito_limite: number;
  credito_usado: number;
  credito_disponible: number;
  saldo_adeudo: number;
}

interface MovimientoCredito {
  fecha: string;
  tipo: 'COMPRA' | 'ABONO';
  referencia: string;
  monto: number;
  saldo_despues: number;
}

interface POSClientesCreditoModalProps {
  onClose: () => void;
}

export function POSClientesCreditoModal({ onClose }: POSClientesCreditoModalProps) {
  const { clients, loading: clientsLoading } = useClients();
  
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedCliente, setSelectedCliente] = useState<ClienteCreditoData | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoCredito[]>([]);
  const [loadingMovimientos, setLoadingMovimientos] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const getMexicoFirstDayOfMonth = () => {
    const mexicoDate = getMexicoCityDate();
    mexicoDate.setDate(1);
    mexicoDate.setHours(0, 0, 0, 0);
    return mexicoDate.toISOString().split('T')[0];
  };

  const clientesCreditoData: ClienteCreditoData[] = clients
    .filter(c => c.credit_limit > 0)
    .map(client => ({
      id: client.id,
      nombre: client.name,
      credito_limite: client.credit_limit || 0,
      credito_usado: client.balance || 0,
      credito_disponible: Math.max(0, (client.credit_limit || 0) - (client.balance || 0)),
      saldo_adeudo: client.balance || 0
    }));

  const clientesFiltrados = clientesCreditoData.filter(c =>
    c.nombre.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleViewDetail = async (cliente: ClienteCreditoData) => {
    setSelectedCliente(cliente);
    setShowDetailModal(true);
    setLoadingMovimientos(true);

    try {
      const firstDayOfMonth = getMexicoFirstDayOfMonth();
      const today = getMexicoCityDateString();

      const { data: ventasCredito, error: ventasError } = await supabase
        .from('sales')
        .select('id, date, ticket_number, total')
        .eq('client_id', cliente.id)
        .eq('payment_method', 'credit')
        .gte('date', firstDayOfMonth)
        .lte('date', today)
        .order('date', { ascending: true });

      if (ventasError) throw ventasError;

      const { data: abonos, error: abonosError } = await supabase
        .from('credit_payments')
        .select('id, payment_date, amount')
        .eq('client_id', cliente.id)
        .gte('payment_date', firstDayOfMonth)
        .lte('payment_date', today)
        .order('payment_date', { ascending: true });

      if (abonosError) throw abonosError;

      const movimientosList: MovimientoCredito[] = [];
      let saldoAcumulado = 0;

      (ventasCredito || []).forEach((venta: { id: string; date: string; ticket_number: string; total: number }) => {
        saldoAcumulado += venta.total;
        movimientosList.push({
          fecha: venta.date,
          tipo: 'COMPRA',
          referencia: venta.ticket_number || venta.id.slice(-8),
          monto: venta.total,
          saldo_despues: saldoAcumulado
        });
      });

      (abonos || []).forEach((abono: { id: string; payment_date: string; amount: number }) => {
        saldoAcumulado -= abono.amount;
        movimientosList.push({
          fecha: abono.payment_date,
          tipo: 'ABONO',
          referencia: `ABONO-${abono.id.slice(-6)}`,
          monto: abono.amount,
          saldo_despues: saldoAcumulado
        });
      });

      movimientosList.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
      
      setMovimientos(movimientosList);
    } catch (err) {
      console.error('Error fetching movimientos:', err);
      setMovimientos([]);
    } finally {
      setLoadingMovimientos(false);
    }
  };

  const totalCredito = clientesCreditoData.reduce((sum, c) => sum + c.credito_limite, 0);
  const totalUsado = clientesCreditoData.reduce((sum, c) => sum + c.credito_usado, 0);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-6xl max-h-[95vh] overflow-hidden">
        
        <div className="bg-gradient-to-r from-blue-600 to-blue-700 p-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <Users className="h-6 w-6 text-white" />
            <h2 className="text-white font-bold text-lg sm:text-xl">Clientes Crédito</h2>
          </div>
          <button
            onClick={onClose}
            className="text-white hover:bg-white/20 rounded-full p-1 transition"
          >
            <X size={24} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto max-h-[calc(95vh-80px)]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-blue-600" />
                <div>
                  <p className="text-xs text-gray-600">Clientes</p>
                  <p className="text-xl font-bold text-gray-800">{clientesCreditoData.length}</p>
                </div>
              </div>
            </div>
            <div className="bg-green-50 border border-green-200 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-green-600" />
                <div>
                  <p className="text-xs text-gray-600">Crédito Total</p>
                  <p className="text-lg font-bold text-green-600">${totalCredito.toLocaleString('es-MX')}</p>
                </div>
              </div>
            </div>
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-red-600" />
                <div>
                  <p className="text-xs text-gray-600">Crédito Usado</p>
                  <p className="text-lg font-bold text-red-600">${totalUsado.toLocaleString('es-MX')}</p>
                </div>
              </div>
            </div>
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-yellow-600" />
                <div>
                  <p className="text-xs text-gray-600">Periodo</p>
                  <p className="text-sm font-bold text-gray-800">1o mes - Hoy</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mb-4">
            <input
              type="text"
              placeholder="Buscar cliente..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full sm:w-64 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
          </div>

          {clientsLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left p-3 text-gray-700 font-semibold">Cliente</th>
                    <th className="text-right p-3 text-gray-700 font-semibold">Límite</th>
                    <th className="text-right p-3 text-gray-700 font-semibold">Usado</th>
                    <th className="text-right p-3 text-gray-700 font-semibold">Disponible</th>
                    <th className="text-right p-3 text-gray-700 font-semibold">Adeudo</th>
                    <th className="text-center p-3 text-gray-700 font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {clientesFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-gray-500">
                        No se encontraron clientes con crédito
                      </td>
                    </tr>
                  ) : (
                    clientesFiltrados.map((cliente, index) => (
                      <tr key={cliente.id} className={`border-b ${index % 2 === 0 ? 'bg-white' : 'bg-gray-50'} hover:bg-blue-50`}>
                        <td className="p-3 font-medium">{cliente.nombre}</td>
                        <td className="p-3 text-right font-mono">${cliente.credito_limite.toLocaleString('es-MX')}</td>
                        <td className="p-3 text-right font-mono text-red-600 font-semibold">${cliente.credito_usado.toLocaleString('es-MX')}</td>
                        <td className="p-3 text-right font-mono text-green-600">${cliente.credito_disponible.toLocaleString('es-MX')}</td>
                        <td className={`p-3 text-right font-mono font-bold ${cliente.saldo_adeudo > 0 ? 'text-red-600' : 'text-gray-600'}`}>
                          ${cliente.saldo_adeudo.toLocaleString('es-MX')}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            onClick={() => handleViewDetail(cliente)}
                            className="p-2 text-blue-600 hover:bg-blue-100 rounded-lg transition"
                            title="Ver detalle"
                          >
                            <Eye size={18} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showDetailModal && selectedCliente && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden">
            <div className="p-4 border-b bg-gradient-to-r from-blue-600 to-blue-700 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">{selectedCliente.nombre}</h3>
                <p className="text-blue-100 text-sm">Movimientos del 1o del mes hasta hoy</p>
              </div>
              <button
                onClick={() => setShowDetailModal(false)}
                className="p-2 hover:bg-blue-800 rounded-lg transition"
              >
                <X size={20} />
              </button>
            </div>
            
            <div className="p-4 overflow-y-auto max-h-[calc(90vh-100px)]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="text-xs text-gray-600">Límite</p>
                  <p className="text-lg font-bold">${selectedCliente.credito_limite.toLocaleString('es-MX')}</p>
                </div>
                <div className="bg-red-50 p-3 rounded-lg">
                  <p className="text-xs text-gray-600">Usado</p>
                  <p className="text-lg font-bold text-red-600">${selectedCliente.credito_usado.toLocaleString('es-MX')}</p>
                </div>
                <div className="bg-green-50 p-3 rounded-lg">
                  <p className="text-xs text-gray-600">Disponible</p>
                  <p className="text-lg font-bold text-green-600">${selectedCliente.credito_disponible.toLocaleString('es-MX')}</p>
                </div>
                <div className="bg-yellow-50 p-3 rounded-lg">
                  <p className="text-xs text-gray-600">Adeudo</p>
                  <p className="text-lg font-bold text-yellow-700">${selectedCliente.saldo_adeudo.toLocaleString('es-MX')}</p>
                </div>
              </div>

              <h4 className="font-semibold text-gray-700 mb-2">Movimientos del Mes</h4>
              
              {loadingMovimientos ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                </div>
              ) : movimientos.length === 0 ? (
                <p className="text-gray-500 text-center py-8">Sin movimientos en este periodo</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="text-left p-2 text-gray-600">Fecha</th>
                        <th className="text-left p-2 text-gray-600">Tipo</th>
                        <th className="text-left p-2 text-gray-600">Referencia</th>
                        <th className="text-right p-2 text-gray-600">Monto</th>
                        <th className="text-right p-2 text-gray-600">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movimientos.map((mov, index) => (
                        <tr key={index} className="border-b hover:bg-gray-50">
                          <td className="p-2">{mov.fecha}</td>
                          <td className="p-2">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                              mov.tipo === 'COMPRA' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                            }`}>
                              {mov.tipo}
                            </span>
                          </td>
                          <td className="p-2 font-mono text-xs">{mov.referencia}</td>
                          <td className={`p-2 text-right font-mono font-semibold ${
                            mov.tipo === 'COMPRA' ? 'text-red-600' : 'text-green-600'
                          }`}>
                            {mov.tipo === 'COMPRA' ? '+' : '-'}${mov.monto.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2 text-right font-mono font-bold">${mov.saldo_despues.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              
              <div className="mt-4 p-3 bg-gray-100 rounded-lg">
                <div className="flex justify-between text-sm">
                  <span>Total Compras:</span>
                  <span className="font-mono text-red-600 font-semibold">
                    ${movimientos.filter(m => m.tipo === 'COMPRA').reduce((sum, m) => sum + m.monto, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-sm mt-1">
                  <span>Total Abonos:</span>
                  <span className="font-mono text-green-600 font-semibold">
                    ${movimientos.filter(m => m.tipo === 'ABONO').reduce((sum, m) => sum + m.monto, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
