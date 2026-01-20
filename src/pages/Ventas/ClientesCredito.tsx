import { useState, useMemo } from 'react';
import { DataTable } from '../../components/Common/DataTable';
import { useClients } from '../../hooks/useClients';
import { supabase } from '../../lib/supabase';
import { Users, DollarSign, Download, FileSpreadsheet, Eye, X, Calendar } from 'lucide-react';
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

export function ClientesCredito() {
  const { clients, loading: clientsLoading } = useClients();
  
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedCliente, setSelectedCliente] = useState<ClienteCreditoData | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoCredito[]>([]);
  const [loadingMovimientos, setLoadingMovimientos] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const loading = clientsLoading;

  const getMexicoFirstDayOfMonth = () => {
    const mexicoDate = getMexicoCityDate();
    mexicoDate.setDate(1);
    mexicoDate.setHours(0, 0, 0, 0);
    const year = mexicoDate.getFullYear();
    const month = String(mexicoDate.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  };

  const clientesCreditoData: ClienteCreditoData[] = useMemo(() => {
    return clients.map(client => ({
      id: client.id,
      nombre: client.name,
      credito_limite: client.credit_limit || 0,
      credito_usado: client.balance || 0,
      credito_disponible: Math.max(0, (client.credit_limit || 0) - (client.balance || 0)),
      saldo_adeudo: client.balance || 0
    }));
  }, [clients]);

  const clientesFiltrados = useMemo(() => {
    return clientesCreditoData.filter(c => 
      c.nombre.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [clientesCreditoData, searchTerm]);

  const handleViewDetail = async (cliente: ClienteCreditoData) => {
    setSelectedCliente(cliente);
    setShowDetailModal(true);
    setLoadingMovimientos(true);

    try {
      const firstDayOfMonth = getMexicoFirstDayOfMonth();
      const today = getMexicoCityDateString();

      const { data: ventasCredito, error: ventasError } = await supabase
        .from('sales')
        .select('id, date, ticket_number, total, amount_paid, remaining_balance')
        .eq('client_id', cliente.id)
        .eq('payment_method', 'credit')
        .gte('date', firstDayOfMonth)
        .lte('date', today)
        .order('date', { ascending: true });

      if (ventasError) throw ventasError;

      const { data: abonos, error: abonosError } = await supabase
        .from('credit_payments')
        .select('id, payment_date, amount, sale_id')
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

  const generateClientePDF = (cliente: ClienteCreditoData) => {
    const firstDayOfMonth = getMexicoFirstDayOfMonth();
    const today = getMexicoCityDateString();
    
    const totalCompras = movimientos.filter(m => m.tipo === 'COMPRA').reduce((sum, m) => sum + m.monto, 0);
    const totalAbonos = movimientos.filter(m => m.tipo === 'ABONO').reduce((sum, m) => sum + m.monto, 0);

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Estado de Cuenta - ${cliente.nombre}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; font-size: 12px; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #3B82F6; padding-bottom: 10px; }
          .title { font-size: 20px; font-weight: bold; color: #1F2937; }
          .subtitle { font-size: 14px; color: #6B7280; margin-top: 5px; }
          .client-info { background-color: #F3F4F6; padding: 15px; border-radius: 8px; margin-bottom: 15px; }
          .info-row { display: flex; justify-content: space-between; margin-bottom: 5px; }
          table { width: 100%; border-collapse: collapse; margin-top: 15px; }
          th { background-color: #3B82F6; color: white; padding: 10px 8px; text-align: left; font-size: 11px; }
          td { padding: 8px; border-bottom: 1px solid #E5E7EB; font-size: 11px; }
          tr:nth-child(even) { background-color: #F9FAFB; }
          .compra { color: #DC2626; }
          .abono { color: #059669; }
          .summary { background-color: #EFF6FF; padding: 15px; border-radius: 8px; margin-top: 20px; }
          .footer { margin-top: 20px; text-align: center; font-size: 10px; color: #6B7280; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">ESTADO DE CUENTA DE CREDITO</div>
          <div class="subtitle">Sistema ERP DURAN</div>
        </div>
        
        <div class="client-info">
          <div class="info-row"><strong>Cliente:</strong> ${cliente.nombre}</div>
          <div class="info-row"><strong>Periodo:</strong> ${new Date(firstDayOfMonth).toLocaleDateString('es-MX')} al ${new Date(today).toLocaleDateString('es-MX')}</div>
          <div class="info-row"><strong>Limite de Credito:</strong> $${cliente.credito_limite.toFixed(2)}</div>
          <div class="info-row"><strong>Saldo Actual:</strong> $${cliente.saldo_adeudo.toFixed(2)}</div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Tipo</th>
              <th>Referencia</th>
              <th>Monto</th>
              <th>Saldo</th>
            </tr>
          </thead>
          <tbody>
            ${movimientos.map(m => `
              <tr>
                <td>${new Date(m.fecha).toLocaleDateString('es-MX')}</td>
                <td class="${m.tipo === 'COMPRA' ? 'compra' : 'abono'}">${m.tipo}</td>
                <td>${m.referencia}</td>
                <td class="${m.tipo === 'COMPRA' ? 'compra' : 'abono'}">
                  ${m.tipo === 'COMPRA' ? '+' : '-'}$${m.monto.toFixed(2)}
                </td>
                <td>$${m.saldo_despues.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        
        <div class="summary">
          <div class="info-row"><strong>Total Compras:</strong> <span class="compra">$${totalCompras.toFixed(2)}</span></div>
          <div class="info-row"><strong>Total Abonos:</strong> <span class="abono">$${totalAbonos.toFixed(2)}</span></div>
          <div class="info-row"><strong>Saldo Final:</strong> $${cliente.saldo_adeudo.toFixed(2)}</div>
        </div>
        
        <div class="footer">
          Generado el ${new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })}
        </div>
      </body>
      </html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(htmlContent);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const generateClienteExcel = (cliente: ClienteCreditoData) => {
    const firstDayOfMonth = getMexicoFirstDayOfMonth();
    const today = getMexicoCityDateString();
    
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += `ESTADO DE CUENTA DE CREDITO\n`;
    csvContent += `Cliente:,${cliente.nombre}\n`;
    csvContent += `Periodo:,${firstDayOfMonth} al ${today}\n`;
    csvContent += `Limite Credito:,$${cliente.credito_limite.toFixed(2)}\n`;
    csvContent += `Saldo Actual:,$${cliente.saldo_adeudo.toFixed(2)}\n\n`;
    csvContent += `Fecha,Tipo,Referencia,Monto,Saldo\n`;
    
    movimientos.forEach(m => {
      csvContent += `${m.fecha},${m.tipo},${m.referencia},${m.tipo === 'COMPRA' ? '' : '-'}${m.monto.toFixed(2)},${m.saldo_despues.toFixed(2)}\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `estado_cuenta_${cliente.nombre.replace(/\s+/g, '_')}_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const generateResumenPDF = () => {
    const today = getMexicoCityDateString();
    const firstDayOfMonth = getMexicoFirstDayOfMonth();
    
    const totalCredito = clientesFiltrados.reduce((sum, c) => sum + c.credito_limite, 0);
    const totalUsado = clientesFiltrados.reduce((sum, c) => sum + c.credito_usado, 0);
    const totalDisponible = clientesFiltrados.reduce((sum, c) => sum + c.credito_disponible, 0);

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Resumen Clientes Credito</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; font-size: 11px; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #3B82F6; padding-bottom: 10px; }
          .title { font-size: 20px; font-weight: bold; color: #1F2937; }
          .summary { background-color: #EFF6FF; padding: 15px; border-radius: 8px; margin-bottom: 20px; display: flex; justify-content: space-around; }
          .summary-item { text-align: center; }
          .summary-value { font-size: 18px; font-weight: bold; color: #3B82F6; }
          table { width: 100%; border-collapse: collapse; }
          th { background-color: #3B82F6; color: white; padding: 8px 6px; text-align: left; font-size: 10px; }
          td { padding: 6px; border-bottom: 1px solid #E5E7EB; font-size: 10px; }
          tr:nth-child(even) { background-color: #F9FAFB; }
          .footer { margin-top: 20px; text-align: center; font-size: 10px; color: #6B7280; }
          .debt { color: #DC2626; font-weight: bold; }
          .available { color: #059669; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">RESUMEN CLIENTES CON CREDITO</div>
          <div>Sistema ERP DURAN - Periodo: ${new Date(firstDayOfMonth).toLocaleDateString('es-MX')} al ${new Date(today).toLocaleDateString('es-MX')}</div>
        </div>
        
        <div class="summary">
          <div class="summary-item">
            <div>Total Clientes</div>
            <div class="summary-value">${clientesFiltrados.length}</div>
          </div>
          <div class="summary-item">
            <div>Credito Total</div>
            <div class="summary-value">$${totalCredito.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          </div>
          <div class="summary-item">
            <div>Credito Usado</div>
            <div class="summary-value debt">$${totalUsado.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          </div>
          <div class="summary-item">
            <div>Credito Disponible</div>
            <div class="summary-value available">$${totalDisponible.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          </div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Limite Credito</th>
              <th>Credito Usado</th>
              <th>Credito Disponible</th>
              <th>Saldo Adeudo</th>
            </tr>
          </thead>
          <tbody>
            ${clientesFiltrados.map(c => `
              <tr>
                <td>${c.nombre}</td>
                <td>$${c.credito_limite.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                <td class="debt">$${c.credito_usado.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                <td class="available">$${c.credito_disponible.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                <td class="debt">$${c.saldo_adeudo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        
        <div class="footer">
          Generado el ${new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })}
        </div>
      </body>
      </html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(htmlContent);
      printWindow.document.close();
      printWindow.print();
    }
  };

  const generateResumenExcel = () => {
    const today = getMexicoCityDateString();
    const firstDayOfMonth = getMexicoFirstDayOfMonth();
    
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += `RESUMEN CLIENTES CON CREDITO\n`;
    csvContent += `Periodo:,${firstDayOfMonth} al ${today}\n\n`;
    csvContent += `Cliente,Limite Credito,Credito Usado,Credito Disponible,Saldo Adeudo\n`;
    
    clientesFiltrados.forEach(c => {
      csvContent += `"${c.nombre}",${c.credito_limite.toFixed(2)},${c.credito_usado.toFixed(2)},${c.credito_disponible.toFixed(2)},${c.saldo_adeudo.toFixed(2)}\n`;
    });

    const totalCredito = clientesFiltrados.reduce((sum, c) => sum + c.credito_limite, 0);
    const totalUsado = clientesFiltrados.reduce((sum, c) => sum + c.credito_usado, 0);
    const totalDisponible = clientesFiltrados.reduce((sum, c) => sum + c.credito_disponible, 0);
    const totalAdeudo = clientesFiltrados.reduce((sum, c) => sum + c.saldo_adeudo, 0);
    
    csvContent += `\nTOTALES,${totalCredito.toFixed(2)},${totalUsado.toFixed(2)},${totalDisponible.toFixed(2)},${totalAdeudo.toFixed(2)}\n`;

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `resumen_clientes_credito_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const columns = [
    { 
      key: 'nombre', 
      label: 'Cliente',
      render: (value: string) => <span className="font-medium">{value}</span>
    },
    { 
      key: 'credito_limite', 
      label: 'Limite Credito',
      render: (value: number) => <span className="font-mono">${value.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
    },
    { 
      key: 'credito_usado', 
      label: 'Credito Usado',
      render: (value: number) => <span className="font-mono text-red-600 font-semibold">${value.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
    },
    { 
      key: 'credito_disponible', 
      label: 'Credito Disponible',
      render: (value: number) => <span className="font-mono text-green-600">${value.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
    },
    { 
      key: 'saldo_adeudo', 
      label: 'Saldo Adeudo',
      render: (value: number) => <span className={`font-mono font-bold ${value > 0 ? 'text-red-600' : 'text-gray-600'}`}>${value.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
    },
    {
      key: 'actions',
      label: 'Acciones',
      render: (_: unknown, row: ClienteCreditoData) => (
        <button
          onClick={() => handleViewDetail(row)}
          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
          title="Ver detalle"
        >
          <Eye size={18} />
        </button>
      )
    }
  ];

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Clientes Credito</h1>
          <p className="text-gray-600">Historial de credito y pagos de clientes</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={generateResumenPDF}
            className="flex items-center px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
          >
            <Download size={18} className="mr-2" />
            PDF Resumen
          </button>
          <button
            onClick={generateResumenExcel}
            className="flex items-center px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
          >
            <FileSpreadsheet size={18} className="mr-2" />
            Excel Resumen
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center">
            <div className="p-3 bg-blue-100 rounded-lg">
              <Users className="h-6 w-6 text-blue-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm text-gray-600">Total Clientes</p>
              <p className="text-2xl font-bold text-gray-800">{clientesCreditoData.length}</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center">
            <div className="p-3 bg-green-100 rounded-lg">
              <DollarSign className="h-6 w-6 text-green-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm text-gray-600">Credito Total</p>
              <p className="text-2xl font-bold text-green-600">
                ${clientesCreditoData.reduce((sum, c) => sum + c.credito_limite, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
              </p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center">
            <div className="p-3 bg-red-100 rounded-lg">
              <DollarSign className="h-6 w-6 text-red-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm text-gray-600">Credito Usado</p>
              <p className="text-2xl font-bold text-red-600">
                ${clientesCreditoData.reduce((sum, c) => sum + c.credito_usado, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
              </p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center">
            <div className="p-3 bg-yellow-100 rounded-lg">
              <Calendar className="h-6 w-6 text-yellow-600" />
            </div>
            <div className="ml-4">
              <p className="text-sm text-gray-600">Periodo</p>
              <p className="text-sm font-bold text-gray-800">1o del mes - Hoy</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="mb-4">
          <input
            type="text"
            placeholder="Buscar cliente..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full sm:w-64 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={clientesFiltrados}
            title="Clientes con Credito"
          />
        )}
      </div>

      {showDetailModal && selectedCliente && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden">
            <div className="p-6 border-b bg-gradient-to-r from-blue-600 to-blue-700 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold">{selectedCliente.nombre}</h3>
                <p className="text-blue-100 text-sm">Estado de cuenta del 1o del mes hasta hoy</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => generateClientePDF(selectedCliente)}
                  className="p-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                  title="Descargar PDF"
                >
                  <Download size={20} />
                </button>
                <button
                  onClick={() => generateClienteExcel(selectedCliente)}
                  className="p-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors"
                  title="Descargar Excel"
                >
                  <FileSpreadsheet size={20} />
                </button>
                <button
                  onClick={() => setShowDetailModal(false)}
                  className="p-2 hover:bg-blue-800 rounded-lg transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            
            <div className="p-6 overflow-y-auto max-h-[calc(90vh-120px)]">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="bg-gray-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Limite Credito</p>
                  <p className="text-xl font-bold text-gray-800">${selectedCliente.credito_limite.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-red-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Credito Usado</p>
                  <p className="text-xl font-bold text-red-600">${selectedCliente.credito_usado.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-green-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Credito Disponible</p>
                  <p className="text-xl font-bold text-green-600">${selectedCliente.credito_disponible.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</p>
                </div>
                <div className="bg-blue-50 p-4 rounded-lg">
                  <p className="text-sm text-gray-600">Saldo Adeudo</p>
                  <p className="text-xl font-bold text-blue-600">${selectedCliente.saldo_adeudo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</p>
                </div>
              </div>

              <h4 className="text-lg font-semibold text-gray-800 mb-4">Movimientos del Periodo</h4>
              
              {loadingMovimientos ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                  <span className="ml-3 text-gray-600">Cargando movimientos...</span>
                </div>
              ) : movimientos.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  No hay movimientos en este periodo
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">Fecha</th>
                        <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">Tipo</th>
                        <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">Referencia</th>
                        <th className="px-4 py-3 text-right text-sm font-semibold text-gray-700">Monto</th>
                        <th className="px-4 py-3 text-right text-sm font-semibold text-gray-700">Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movimientos.map((mov, idx) => (
                        <tr key={idx} className="border-b hover:bg-gray-50">
                          <td className="px-4 py-3 text-sm">{new Date(mov.fecha).toLocaleDateString('es-MX')}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${mov.tipo === 'COMPRA' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                              {mov.tipo}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-sm font-mono">{mov.referencia}</td>
                          <td className={`px-4 py-3 text-sm font-mono text-right ${mov.tipo === 'COMPRA' ? 'text-red-600' : 'text-green-600'}`}>
                            {mov.tipo === 'COMPRA' ? '+' : '-'}${mov.monto.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-sm font-mono text-right font-semibold">${mov.saldo_despues.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
