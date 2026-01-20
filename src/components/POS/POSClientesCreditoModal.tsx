import { useState, useMemo } from 'react';
import { X, Users, DollarSign, Eye, Download, FileSpreadsheet, Calendar, FileText } from 'lucide-react';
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
    const year = mexicoDate.getFullYear();
    const month = String(mexicoDate.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  };

  const clientesCreditoData: ClienteCreditoData[] = useMemo(() => {
    return clients
      .filter(c => c.credit_limit > 0)
      .map(client => ({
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
      // Get end of current month instead of just today
      const mexicoDate = getMexicoCityDate();
      const lastDayOfMonth = new Date(mexicoDate.getFullYear(), mexicoDate.getMonth() + 1, 0);
      const endOfMonth = `${lastDayOfMonth.getFullYear()}-${String(lastDayOfMonth.getMonth() + 1).padStart(2, '0')}-${String(lastDayOfMonth.getDate()).padStart(2, '0')}`;

      // Fetch ALL credit sales for the month - credit sales have status 'pending' or have remaining_balance set
      // First get sales with status pending (current credit sales)
      const { data: pendingSales, error: pendingError } = await supabase
        .from('sales')
        .select('id, date, total, remaining_balance, amount_paid, status')
        .eq('client_id', cliente.id)
        .eq('status', 'pending')
        .gte('date', firstDayOfMonth)
        .lte('date', endOfMonth + 'T23:59:59')
        .order('date', { ascending: true });

      if (pendingError) throw pendingError;

      // Also get paid sales that have credit_payments (they were originally credit)
      const { data: paidCreditSales, error: paidError } = await supabase
        .from('sales')
        .select('id, date, total, remaining_balance, amount_paid, status')
        .eq('client_id', cliente.id)
        .eq('status', 'paid')
        .gt('amount_paid', 0)
        .gte('date', firstDayOfMonth)
        .lte('date', endOfMonth + 'T23:59:59')
        .order('date', { ascending: true });

      if (paidError) throw paidError;

      // Combine and dedupe - we want credit sales (pending ones + paid ones that had payments)
      const allSalesMap = new Map();
      (pendingSales || []).forEach(s => allSalesMap.set(s.id, s));
      
      // For paid sales, only include those that have associated payments (they were credit sales with abonos)
      for (const sale of (paidCreditSales || [])) {
        const { data: salePayments } = await supabase
          .from('payments')
          .select('id')
          .eq('sale_id', sale.id)
          .limit(1);
        
        if (salePayments && salePayments.length > 0) {
          allSalesMap.set(sale.id, sale);
        }
      }
      
      const ventasCredito = Array.from(allSalesMap.values());

      // Get all payments for this client's sales in the month (abonos)
      const saleIds = ventasCredito.map((s: { id: string }) => s.id);
      let abonos: { id: string; date: string; amount: number; sale_id: string }[] = [];
      
      if (saleIds.length > 0) {
        const { data: paymentsData, error: abonosError } = await supabase
          .from('payments')
          .select('id, date, amount, sale_id')
          .in('sale_id', saleIds)
          .order('date', { ascending: true });
        
        if (abonosError) throw abonosError;
        abonos = paymentsData || [];
      }

      const movimientosList: MovimientoCredito[] = [];
      let saldoAcumulado = 0;

      // Use the full sale total for COMPRA entries, not remaining_balance
      (ventasCredito || []).forEach((venta: { id: string; date: string; total: number; remaining_balance: number; amount_paid: number; status: string }) => {
        saldoAcumulado += venta.total;
        movimientosList.push({
          fecha: venta.date.split('T')[0],
          tipo: 'COMPRA',
          referencia: `VENTA-${venta.id.slice(-8)}`,
          monto: venta.total,
          saldo_despues: saldoAcumulado
        });
      });

      (abonos || []).forEach((abono: { id: string; date: string; amount: number; sale_id: string }) => {
        saldoAcumulado -= abono.amount;
        movimientosList.push({
          fecha: abono.date.split('T')[0],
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
          <div class="info-row"><strong>Periodo:</strong> ${firstDayOfMonth} al ${today}</div>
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
                <td>${m.fecha}</td>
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
          <div>Sistema ERP DURAN - Periodo: ${firstDayOfMonth} al ${today}</div>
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

    csvContent += `\nTOTALES,${totalCredito.toFixed(2)},${totalUsado.toFixed(2)},${totalDisponible.toFixed(2)},${totalUsado.toFixed(2)}\n`;

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `resumen_clientes_credito_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleGenerateClientePDF = async (cliente: ClienteCreditoData, e: React.MouseEvent) => {
    e.stopPropagation();
    await handleViewDetail(cliente);
    setTimeout(() => {
      generateClientePDF(cliente);
    }, 500);
  };

  const handleGenerateClienteExcel = async (cliente: ClienteCreditoData, e: React.MouseEvent) => {
    e.stopPropagation();
    await handleViewDetail(cliente);
    setTimeout(() => {
      generateClienteExcel(cliente);
    }, 500);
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

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <input
              type="text"
              placeholder="Buscar cliente..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full sm:w-64 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
            <div className="flex gap-2">
              <button
                onClick={generateResumenPDF}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition text-sm"
              >
                <Download size={16} />
                <span>PDF</span>
              </button>
              <button
                onClick={generateResumenExcel}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition text-sm"
              >
                <FileSpreadsheet size={16} />
                <span>Excel</span>
              </button>
            </div>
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
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => handleViewDetail(cliente)}
                              className="p-2 text-blue-600 hover:bg-blue-100 rounded-lg transition"
                              title="Ver detalle"
                            >
                              <Eye size={16} />
                            </button>
                            <button
                              onClick={(e) => handleGenerateClientePDF(cliente, e)}
                              className="p-2 text-red-600 hover:bg-red-100 rounded-lg transition"
                              title="Generar PDF"
                            >
                              <FileText size={16} />
                            </button>
                            <button
                              onClick={(e) => handleGenerateClienteExcel(cliente, e)}
                              className="p-2 text-green-600 hover:bg-green-100 rounded-lg transition"
                              title="Generar Excel"
                            >
                              <FileSpreadsheet size={16} />
                            </button>
                          </div>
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
                <p className="text-blue-100 text-sm">Movimientos del mes actual</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => generateClientePDF(selectedCliente)}
                  className="p-2 bg-red-500 hover:bg-red-600 rounded-lg transition"
                  title="Generar PDF"
                >
                  <Download size={18} />
                </button>
                <button
                  onClick={() => generateClienteExcel(selectedCliente)}
                  className="p-2 bg-green-500 hover:bg-green-600 rounded-lg transition"
                  title="Generar Excel"
                >
                  <FileSpreadsheet size={18} />
                </button>
                <button
                  onClick={() => setShowDetailModal(false)}
                  className="p-2 hover:bg-blue-800 rounded-lg transition"
                >
                  <X size={20} />
                </button>
              </div>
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
