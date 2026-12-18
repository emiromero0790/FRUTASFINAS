import { useState, useMemo, useEffect, useRef } from 'react';
import { X, Users, DollarSign, Eye, Download, FileSpreadsheet, Calendar, Filter, Printer } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useClients } from '../../hooks/useClients';
import { getMexicoCityDate, getMexicoCityDateString } from '../../utils/timezone';
import { matchesSearchWords } from '../../utils/textSearch';

interface AbonoTicketFile {
  name: string;
  created_at: string;
  monto?: number;
}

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

interface VentaCreditoRow {
  folio: string;
  fecha: string;
  total: number;
  abonos: number;
  saldo: number;
  status: 'pending' | 'partial' | 'paid';
}

interface POSClientesCreditoModalProps {
  onClose: () => void;
}

export function POSClientesCreditoModal({ onClose }: POSClientesCreditoModalProps) {
  const { clients, loading: clientsLoading } = useClients();


  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedCliente, setSelectedCliente] = useState<ClienteCreditoData | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoCredito[]>([]);
  const [ventasCredito, setVentasCredito] = useState<VentaCreditoRow[]>([]);
  const [loadingMovimientos, setLoadingMovimientos] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showOnlyPendingSaldo, setShowOnlyPendingSaldo] = useState(false);
  
  // Abono tickets modal states
  const [showTicketsModal, setShowTicketsModal] = useState(false);
  const [ticketsCliente, setTicketsCliente] = useState<ClienteCreditoData | null>(null);
  const [abonoTickets, setAbonoTickets] = useState<AbonoTicketFile[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketFechaInicio, setTicketFechaInicio] = useState<string>('');
  const [ticketFechaFin, setTicketFechaFin] = useState<string>('');
  const [previewTicketContent, setPreviewTicketContent] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  
  // Date filter states
  const [fechaInicio, setFechaInicio] = useState<string>('');
  const [fechaFin, setFechaFin] = useState<string>('');
  
  // Filtered sales based on date range and showOnlyPendingSaldo toggle
  const ventasCreditoFiltradas = useMemo(() => {
    let filtered = ventasCredito;
    
    // Apply date filter if set
    if (fechaInicio || fechaFin) {
      filtered = filtered.filter(v => {
        // Parse the date from DD/MM/YY HH:MM format
        const parts = v.fecha.split(' ')[0].split('/');
        const day = parseInt(parts[0]);
        const month = parseInt(parts[1]) - 1;
        const year = 2000 + parseInt(parts[2]);
        const ventaDate = new Date(year, month, day);
        
        if (fechaInicio) {
          const startDate = new Date(fechaInicio);
          if (ventaDate < startDate) return false;
        }
        if (fechaFin) {
          const endDate = new Date(fechaFin);
          endDate.setHours(23, 59, 59);
          if (ventaDate > endDate) return false;
        }
        return true;
      });
    }
    
    // Apply pending filter
    if (showOnlyPendingSaldo) {
      filtered = filtered.filter(v => v.saldo > 0);
    }
    
    return filtered;
  }, [ventasCredito, showOnlyPendingSaldo, fechaInicio, fechaFin]);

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
      .filter(c => c.credit_limit > 0 || (Number(c.balance) || 0) > 0)
      .map(client => {
        const saldo = Number(client.balance) || 0;
        return {
          id: client.id,
          nombre: client.name,
          credito_limite: client.credit_limit || 0,
          credito_usado: saldo,
          credito_disponible: Math.max(0, (client.credit_limit || 0) - saldo),
          saldo_adeudo: saldo
        };
      });
  }, [clients]);

  const [showOnlyWithDebt, setShowOnlyWithDebt] = useState(false);
  const [selectedClientIndex, setSelectedClientIndex] = useState(0);
  const tableBodyRef = useRef<HTMLTableSectionElement>(null);

  const clientesFiltrados = useMemo(() => {
    return clientesCreditoData.filter(c => {
      const matchesSearch = matchesSearchWords(c.nombre, searchTerm);
      const matchesDebt = !showOnlyWithDebt || c.saldo_adeudo > 0;
      return matchesSearch && matchesDebt;
    });
  }, [clientesCreditoData, searchTerm, showOnlyWithDebt]);

  // Reset selection when list changes
  useEffect(() => { setSelectedClientIndex(0); }, [clientesFiltrados.length, searchTerm]);

  // Auto-scroll selected row into view
  useEffect(() => {
    if (!tableBodyRef.current) return;
    const row = tableBodyRef.current.querySelector(`[data-index="${selectedClientIndex}"]`);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedClientIndex]);

  // Arrow key navigation for client list
  useEffect(() => {
    if (showDetailModal || showTicketsModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSelectedClientIndex(prev => Math.min(prev + 1, clientesFiltrados.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSelectedClientIndex(prev => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter' && clientesFiltrados[selectedClientIndex]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        handleViewDetail(clientesFiltrados[selectedClientIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [clientesFiltrados, selectedClientIndex, showDetailModal, showTicketsModal]);

  const handleViewDetail = async (cliente: ClienteCreditoData) => {
    setSelectedCliente(cliente);
    setShowDetailModal(true);
    setLoadingMovimientos(true);
    // Reset filters when opening
    setFechaInicio('');
    setFechaFin('');
    setShowOnlyPendingSaldo(false);

    try {
      // Use the same logic as the "Ventas a Crédito" modal:
      // Read amount_paid and remaining_balance directly from the sales table.
      // This is faster (single query), consistent, and avoids discrepancies
      // that arise from summing the payments table separately.
      // Filter by client_name (same strategy as the credit payments modal which groups by name).
      // Filtering by clients.id can fail when sales.client_id was stored with a different UUID.
      const [pendingResult, paidResult] = await Promise.all([
        supabase
          .from('sales')
          .select('id, date, created_at, total, remaining_balance, amount_paid, status')
          .eq('client_name', cliente.nombre)
          .eq('status', 'pending')
          .order('date', { ascending: true }),
        supabase
          .from('sales')
          .select('id, date, created_at, total, remaining_balance, amount_paid, status')
          .eq('client_name', cliente.nombre)
          .eq('status', 'paid')
          .gt('amount_paid', 0)
          .order('date', { ascending: true })
      ]);

      if (pendingResult.error) throw pendingResult.error;

      // Merge: pending sales + paid credit sales (for history)
      const allSalesMap = new Map<string, typeof pendingResult.data[0]>();
      (pendingResult.data || []).forEach(s => allSalesMap.set(s.id, s));
      (paidResult.data || []).forEach(s => allSalesMap.set(s.id, s));

      const ventasCreditoData = Array.from(allSalesMap.values())
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      // ── Auto-correction: ensure remaining_balance = total - amount_paid ──
      // If there's a discrepancy, fix it in the database silently before displaying.
      const correctionPromises: Promise<unknown>[] = [];
      for (const venta of ventasCreditoData) {
        const total      = Number(venta.total)      || 0;
        const amtPaid    = Number(venta.amount_paid) || 0;
        const remBalance = Number(venta.remaining_balance) ?? null;
        const expected   = Math.max(0, parseFloat((total - amtPaid).toFixed(2)));
        const current    = remBalance !== null ? parseFloat(remBalance.toFixed(2)) : null;

        if (current === null || Math.abs(current - expected) > 0.009) {
          console.warn(`⚠️ remaining_balance mismatch on sale ${venta.id}: stored=${current}, expected=${expected} (total=${total} - amtPaid=${amtPaid}). Fixing…`);
          correctionPromises.push(
            supabase
              .from('sales')
              .update({ remaining_balance: expected })
              .eq('id', venta.id)
              .then(({ error }) => {
                if (error) {
                  console.error(`❌ Failed to fix remaining_balance for sale ${venta.id}:`, error);
                } else {
                  console.log(`✅ Fixed remaining_balance for sale ${venta.id}: ${current} → ${expected}`);
                  // Also fix the in-memory value so the table renders correctly
                  venta.remaining_balance = expected;
                }
              })
          );
        }
      }
      if (correctionPromises.length > 0) {
        await Promise.all(correctionPromises);
      }
      // ── End auto-correction ──

      // Build rows — same fields as the credit payments modal
      const ventasRows: VentaCreditoRow[] = ventasCreditoData.map(venta => {
        const totalVenta = Number(venta.total) || 0;
        const amountPaid  = Math.min(Number(venta.amount_paid) || 0, totalVenta);
        const saldoVenta  = Math.max(0, Number(venta.remaining_balance) || 0);

        // Derive status the same way as POSCreditPaymentsModal
        const rowStatus: VentaCreditoRow['status'] =
          saldoVenta === 0 ? 'paid' :
          amountPaid > 0   ? 'partial' : 'pending';

        // Format folio as R + last 6 digits
        const folio = `R${venta.id.slice(-6).toUpperCase()}`;

        // Format date as DD/MM/YY — parse components directly to avoid UTC midnight off-by-one
        const [fy, fm, fd] = venta.date.split('-').map(Number);
        const timeStr = venta.created_at
          ? new Date(venta.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })
          : '';
        const fechaFormatted = `${String(fd).padStart(2, '0')}/${String(fm).padStart(2, '0')}/${String(fy).slice(-2)}${timeStr ? `|${timeStr}` : ''}`;

        return { folio, fecha: fechaFormatted, total: totalVenta, abonos: amountPaid, saldo: saldoVenta, status: rowStatus };
      });

      setVentasCredito(ventasRows);

      // Build movimientos list for PDF/Excel from the already-computed ventasRows.
      // Each sale generates a COMPRA entry; if it has abonos, an ABONO entry follows.
      const movimientosList: MovimientoCredito[] = [];
      let saldoMov = 0;

      ventasRows.forEach(row => {
        saldoMov += row.total;
        movimientosList.push({
          fecha: row.fecha.split(' ')[0],
          tipo: 'COMPRA',
          referencia: row.folio,
          monto: row.total,
          saldo_despues: saldoMov
        });
        if (row.abonos > 0) {
          saldoMov -= row.abonos;
          movimientosList.push({
            fecha: row.fecha.split(' ')[0],
            tipo: 'ABONO',
            referencia: `ABONO-${row.folio}`,
            monto: row.abonos,
            saldo_despues: saldoMov
          });
        }
      });

      setMovimientos(movimientosList);
    } catch (err) {
      console.error('Error fetching movimientos:', err);
      setMovimientos([]);
      setVentasCredito([]);
    } finally {
      setLoadingMovimientos(false);
    }
  };

  const handleViewAbonoTickets = async (cliente: ClienteCreditoData) => {
    setTicketsCliente(cliente);
    setShowTicketsModal(true);
    setLoadingTickets(true);
    setAbonoTickets([]);
    
    try {
      const prefix = `Ticket_Abono_${cliente.nombre.replace(/\s+/g, '_')}`;
      const { data, error } = await supabase.storage
        .from('Tickets')
        .list('', {
          search: prefix,
          sortBy: { column: 'created_at', order: 'desc' }
        });
      
      if (error) {
        console.error('Error listing abono tickets:', error);
        return;
      }
      
      const filtered = (data || []).filter(f => f.name.startsWith(prefix));
      const ticketFiles: AbonoTicketFile[] = filtered.map(f => ({ name: f.name, created_at: f.created_at || '' }));
      setAbonoTickets(ticketFiles);
      
      const montoPromises = ticketFiles.map(async (ticket) => {
        try {
          const { data: fileData } = await supabase.storage.from('Tickets').download(ticket.name);
          if (fileData) {
            const text = await fileData.text();
            const match = text.match(/TOTAL ABONADO:\s*\$?([\d,]+\.?\d*)/);
            if (match) return { name: ticket.name, monto: parseFloat(match[1].replace(',', '')) };
          }
        } catch {}
        return { name: ticket.name, monto: undefined };
      });
      
      const results = await Promise.all(montoPromises);
      setAbonoTickets(prev => prev.map(t => {
        const found = results.find(r => r.name === t.name);
        return found?.monto !== undefined ? { ...t, monto: found.monto } : t;
      }));
    } catch (err) {
      console.error('Error fetching abono tickets:', err);
    } finally {
      setLoadingTickets(false);
    }
  };

  const handleDownloadAbonoTicket = async (fileName: string) => {
    try {
      const { data, error } = await supabase.storage
        .from('Tickets')
        .download(fileName);
      
      if (error || !data) {
        alert('No se pudo descargar el ticket');
        return;
      }
      
      const url = window.URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Error downloading abono ticket:', err);
      alert('Error al descargar el ticket');
    }
  };

  const handlePreviewAbonoTicket = async (fileName: string) => {
    setLoadingPreview(true);
    setPreviewTicketContent(null);
    try {
      const { data, error } = await supabase.storage.from('Tickets').download(fileName);
      if (error || !data) {
        alert('No se pudo cargar el ticket');
        return;
      }
      const text = await data.text();
      const cleaned = text.replace(/\x0C/g, '').trim();
      setPreviewTicketContent(cleaned);
    } catch (err) {
      console.error('Error previewing abono ticket:', err);
      alert('Error al visualizar el ticket');
    } finally {
      setLoadingPreview(false);
    }
  };

  const getTicketTimestamp = (fileName: string): number => {
    const match = fileName.match(/_(\d{13})(?:_ffd)?\.txt$/);
    return match ? parseInt(match[1]) : 0;
  };

  const formatTicketDate = (fileName: string) => {
    const ts = getTicketTimestamp(fileName);
    if (ts > 0) {
      return new Date(ts).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
    }
    return 'Fecha desconocida';
  };

  const getTicketRef = (fileName: string) => {
    const match = fileName.match(/(ABN-\d+)/);
    return match ? match[1] : '';
  };

  const filteredAbonoTickets = useMemo(() => {
    if (!ticketFechaInicio && !ticketFechaFin) return abonoTickets;
    
    return abonoTickets.filter(ticket => {
      const ts = getTicketTimestamp(ticket.name);
      if (ts === 0) return true;
      const ticketDate = new Date(ts);
      const dateStr = ticketDate.toISOString().split('T')[0];
      
      if (ticketFechaInicio && dateStr < ticketFechaInicio) return false;
      if (ticketFechaFin && dateStr > ticketFechaFin) return false;
      return true;
    });
  }, [abonoTickets, ticketFechaInicio, ticketFechaFin]);

  const generateClientePDF = (cliente: ClienteCreditoData) => {
    const today = getMexicoCityDateString();
    const now = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
    
    // Use filtered data for export
    const dataToExport = ventasCreditoFiltradas;
    const totalVentas = dataToExport.reduce((sum, v) => sum + v.total, 0);
    const totalAbonos = dataToExport.reduce((sum, v) => sum + v.abonos, 0);
    const totalSaldo = dataToExport.reduce((sum, v) => sum + v.saldo, 0);
    const filterLabel = showOnlyPendingSaldo ? ' (Solo con saldo pendiente)' : '';
    
    // Build period label based on date filters
    let periodoLabel = 'Todos los movimientos';
    if (fechaInicio && fechaFin) {
      periodoLabel = `${fechaInicio} - ${fechaFin}`;
    } else if (fechaInicio) {
      periodoLabel = `Desde ${fechaInicio}`;
    } else if (fechaFin) {
      periodoLabel = `Hasta ${fechaFin}`;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Estado de Cuenta - ${cliente.nombre}${filterLabel}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; font-size: 12px; }
          .header { margin-bottom: 15px; }
          .header-row { margin-bottom: 3px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th { background-color: #f0f0f0; padding: 8px; text-align: left; font-size: 11px; border: 1px solid #ccc; }
          td { padding: 6px 8px; border: 1px solid #ccc; font-size: 11px; }
          .text-right { text-align: right; }
          .summary { margin-top: 15px; }
          .summary-row { margin-bottom: 3px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="header-row">SUCURSAL: BODEGA - Caja: POS</div>
          <div class="header-row">FECHA: ${now}</div>
          <div class="header-row">CLIENTE: ${cliente.nombre}</div>
          <div class="header-row">PERIODO: ${periodoLabel}${filterLabel}</div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>Folio</th>
              <th>Fecha</th>
              <th class="text-right">Total</th>
              <th class="text-right">Abonos</th>
              <th class="text-right">Saldo</th>
            </tr>
          </thead>
          <tbody>
            ${dataToExport.map(v => `
              <tr>
                <td>${v.folio}</td>
                <td>${v.fecha.split(' ')[0]}</td>
                <td class="text-right">$${v.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                <td class="text-right">${v.abonos > 0 ? `$${v.abonos.toLocaleString('es-MX', { minimumFractionDigits: 2 })}` : '$ -'}</td>
                <td class="text-right">$${v.saldo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        
        <div class="summary">
          <div class="summary-row">Total ventas: $${totalVentas.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          <div class="summary-row">Total abonos: $${totalAbonos.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
          <div class="summary-row">Total saldo: $${totalSaldo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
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
    const today = getMexicoCityDateString();
    const now = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
    
    // Use filtered data for export
    const dataToExport = ventasCreditoFiltradas;
    const totalVentas = dataToExport.reduce((sum, v) => sum + v.total, 0);
    const totalAbonos = dataToExport.reduce((sum, v) => sum + v.abonos, 0);
    const totalSaldo = dataToExport.reduce((sum, v) => sum + v.saldo, 0);
    const filterSuffix = showOnlyPendingSaldo ? '_pendientes' : '';
    
    // Build period label based on date filters
    let periodoLabel = 'Todos los movimientos';
    if (fechaInicio && fechaFin) {
      periodoLabel = `${fechaInicio} - ${fechaFin}`;
    } else if (fechaInicio) {
      periodoLabel = `Desde ${fechaInicio}`;
    } else if (fechaFin) {
      periodoLabel = `Hasta ${fechaFin}`;
    }
    
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += `SUCURSAL: BODEGA - Caja: POS\n`;
    csvContent += `FECHA: ${now}\n`;
    csvContent += `CLIENTE: ${cliente.nombre}\n`;
    csvContent += `PERIODO: ${periodoLabel}${showOnlyPendingSaldo ? ' (Solo pendientes)' : ''}\n\n`;
    csvContent += `Folio,Fecha,Total,Abonos,Saldo\n`;
    
    dataToExport.forEach(v => {
      csvContent += `${v.folio},${v.fecha.split(' ')[0]},$${v.total.toFixed(2)},${v.abonos > 0 ? `$${v.abonos.toFixed(2)}` : '$ -'},$${v.saldo.toFixed(2)}\n`;
    });
    
    csvContent += `\nTotal ventas:,$${totalVentas.toFixed(2)}\n`;
    csvContent += `Total abonos:,$${totalAbonos.toFixed(2)}\n`;
    csvContent += `Total saldo:,$${totalSaldo.toFixed(2)}\n`;

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `estado_cuenta_${cliente.nombre.replace(/\s+/g, '_')}${filterSuffix}_${today}.csv`);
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
            <div className="flex items-center gap-2">
              <input
                autoComplete="off"
                type="text"
                placeholder="Buscar cliente..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full sm:w-64 border border-gray-300 rounded-lg px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-400"
              />
              <button
                onClick={() => setShowOnlyWithDebt(prev => !prev)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  showOnlyWithDebt
                    ? 'bg-orange-500 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-gray-300'
                }`}
                title={showOnlyWithDebt ? 'Mostrar todos los clientes' : 'Mostrar solo clientes con adeudo'}
              >
                <Filter size={14} />
                {showOnlyWithDebt ? 'Con Adeudo' : 'Todos'}
              </button>
            </div>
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
                <tbody ref={tableBodyRef}>
                  {clientesFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-gray-500">
                        No se encontraron clientes con crédito
                      </td>
                    </tr>
                  ) : (
                    clientesFiltrados.map((cliente, index) => (
                      <tr key={cliente.id} data-index={index} className={`border-b cursor-pointer transition-colors ${index === selectedClientIndex ? 'bg-blue-100 border-blue-300' : index % 2 === 0 ? 'bg-white hover:bg-blue-50' : 'bg-gray-50 hover:bg-blue-50'}`}>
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
                              onClick={() => handleViewAbonoTickets(cliente)}
                              className="p-2 text-orange-600 hover:bg-orange-100 rounded-lg transition"
                              title="Tickets de abonos"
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
          )}
        </div>
      </div>

      {showDetailModal && selectedCliente && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden">
            <div className="p-4 border-b bg-gradient-to-r from-blue-600 to-blue-700 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">{selectedCliente.nombre}</h3>
                <p className="text-blue-100 text-sm">Estado de cuenta</p>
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
                  onClick={() => {
                    setShowDetailModal(false);
                    setShowOnlyPendingSaldo(false); // Reset filter when closing
                  }}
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
                  <p className="text-lg font-bold text-yellow-700">
                    ${ventasCredito.reduce((sum, v) => sum + v.saldo, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 mb-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-gray-700">Movimientos de Crédito</h4>
                  <button
                    onClick={() => setShowOnlyPendingSaldo(!showOnlyPendingSaldo)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      showOnlyPendingSaldo
                        ? 'bg-orange-500 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 border border-gray-300'
                    }`}
                    title={showOnlyPendingSaldo ? 'Mostrar todos los movimientos' : 'Mostrar solo con saldo pendiente'}
                  >
                    <Filter size={14} />
                    {showOnlyPendingSaldo ? 'Solo Pendientes' : 'Todos'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1">
                    <label className="text-xs text-gray-600">Desde:</label>
                    <input
                      autoComplete="off"
                      type="date"
                      value={fechaInicio}
                      onChange={(e) => setFechaInicio(e.target.value)}
                      className="px-2 py-1 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <label className="text-xs text-gray-600">Hasta:</label>
                    <input
                      autoComplete="off"
                      type="date"
                      value={fechaFin}
                      onChange={(e) => setFechaFin(e.target.value)}
                      className="px-2 py-1 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                  {(fechaInicio || fechaFin) && (
                    <button
                      onClick={() => { setFechaInicio(''); setFechaFin(''); }}
                      className="px-2 py-1 text-xs bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
                    >
                      Limpiar
                    </button>
                  )}
                  <span className="text-xs text-gray-500 ml-auto">
                    {ventasCreditoFiltradas.length} de {ventasCredito.length} movimientos
                  </span>
                </div>
              </div>
              
              {loadingMovimientos ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                </div>
              ) : ventasCreditoFiltradas.length === 0 ? (
                <p className="text-gray-500 text-center py-8">
                  {showOnlyPendingSaldo ? 'No hay ventas con saldo pendiente' : 'Sin movimientos en este periodo'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border border-gray-300">
                    <thead className="bg-gray-100">
                      <tr>
                        <th className="text-left p-2 border-b border-gray-300 font-semibold">Folio</th>
                        <th className="text-left p-2 border-b border-gray-300 font-semibold">Fecha</th>
                        <th className="text-right p-2 border-b border-gray-300 font-semibold">Total Venta</th>
                        <th className="text-right p-2 border-b border-gray-300 font-semibold">Abonado</th>
                        <th className="text-right p-2 border-b border-gray-300 font-semibold">Saldo</th>
                        <th className="text-center p-2 border-b border-gray-300 font-semibold">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ventasCreditoFiltradas.map((venta, index) => (
                        <tr key={index} className={`border-b border-gray-200 ${index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}`}>
                          <td className="p-2 font-mono text-sm text-blue-700 font-semibold">#{venta.folio}</td>
                          <td className="p-2 text-sm">
                            <div>{venta.fecha.split('|')[0]}</div>
                            {venta.fecha.includes('|') && (
                              <div className="text-xs text-gray-400">{venta.fecha.split('|')[1]}</div>
                            )}
                          </td>
                          <td className="p-2 text-right font-mono">${venta.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                          <td className="p-2 text-right font-mono text-green-600">
                            ${venta.abonos.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-red-600">
                            ${venta.saldo.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="p-2 text-center">
                            {venta.status === 'paid' ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700">Pagado</span>
                            ) : venta.status === 'partial' ? (
                              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">Parcial</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-100 text-yellow-700">Pendiente</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              
              <div className="mt-4 p-3 bg-gray-100 rounded-lg border border-gray-300">
                <div className="flex justify-between text-sm py-1">
                  <span className="font-semibold">Total ventas{showOnlyPendingSaldo ? ' (pendientes)' : ''}:</span>
                  <span className="font-mono font-bold">
                    ${ventasCreditoFiltradas.reduce((sum, v) => sum + v.total, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-sm py-1">
                  <span className="font-semibold">Total abonos{showOnlyPendingSaldo ? ' (pendientes)' : ''}:</span>
                  <span className="font-mono text-green-600 font-bold">
                    ${ventasCreditoFiltradas.reduce((sum, v) => sum + v.abonos, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between text-sm py-1 border-t border-gray-300 pt-2 mt-1">
                  <span className="font-semibold">Total saldo{showOnlyPendingSaldo ? ' (pendientes)' : ''}:</span>
                  <span className="font-mono text-red-600 font-bold">
                    ${ventasCreditoFiltradas.reduce((sum, v) => sum + v.saldo, 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {previewTicketContent !== null && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[70] p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm max-h-[85vh] overflow-hidden">
            <div className="p-3 border-b bg-gradient-to-r from-blue-500 to-blue-600 text-white flex justify-between items-center">
              <h3 className="text-base font-bold">Vista Previa del Ticket</h3>
              <button
                onClick={() => setPreviewTicketContent(null)}
                className="p-1 hover:bg-blue-700 rounded-lg transition"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[70vh]">
              {loadingPreview ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                  <span className="ml-3 text-gray-500">Cargando...</span>
                </div>
              ) : (
                <pre className="text-xs font-mono whitespace-pre-wrap bg-gray-50 p-3 rounded-lg border border-gray-200 leading-relaxed">{previewTicketContent}</pre>
              )}
            </div>
          </div>
        </div>
      )}

      {showTicketsModal && ticketsCliente && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[80vh] overflow-hidden">
            <div className="p-4 border-b bg-gradient-to-r from-orange-500 to-orange-600 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-bold">Tickets de Abonos</h3>
                <p className="text-orange-100 text-sm">{ticketsCliente.nombre}</p>
              </div>
              <button
                onClick={() => {
                  setShowTicketsModal(false);
                  setTicketsCliente(null);
                  setAbonoTickets([]);
                  setTicketFechaInicio('');
                  setTicketFechaFin('');
                }}
                className="p-2 hover:bg-orange-700 rounded-lg transition"
              >
                <X size={20} />
              </button>
            </div>
            
            <div className="p-3 border-b bg-gray-50">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <label className="text-xs text-gray-500">Desde</label>
                  <input
                    autoComplete="off"
                    type="date"
                    value={ticketFechaInicio}
                    onChange={(e) => setTicketFechaInicio(e.target.value)}
                    className="w-full border rounded px-2 py-1 text-sm"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-xs text-gray-500">Hasta</label>
                  <input
                    autoComplete="off"
                    type="date"
                    value={ticketFechaFin}
                    onChange={(e) => setTicketFechaFin(e.target.value)}
                    className="w-full border rounded px-2 py-1 text-sm"
                  />
                </div>
                {(ticketFechaInicio || ticketFechaFin) && (
                  <button
                    onClick={() => { setTicketFechaInicio(''); setTicketFechaFin(''); }}
                    className="mt-4 p-1 text-gray-400 hover:text-red-500 transition"
                    title="Limpiar filtro"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-1">
                {filteredAbonoTickets.length} de {abonoTickets.length} ticket(s)
              </p>
            </div>

            <div className="p-4 overflow-y-auto max-h-[55vh]">
              {loadingTickets ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500"></div>
                  <span className="ml-3 text-gray-500">Buscando tickets...</span>
                </div>
              ) : filteredAbonoTickets.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  <Printer size={40} className="mx-auto mb-3 text-gray-300" />
                  <p>{abonoTickets.length === 0 ? 'No hay tickets de abono para este cliente' : 'No hay tickets en el rango seleccionado'}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredAbonoTickets.map((ticket) => {
                    const ref = getTicketRef(ticket.name);
                    const dateStr = formatTicketDate(ticket.name);
                    return (
                      <div
                        key={ticket.name}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-orange-50 border border-gray-200 transition"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-medium text-gray-800">
                              {ref ? `Ref: ${ref}` : 'Abono'}
                            </p>
                            {ticket.monto !== undefined && (
                              <span className="text-sm font-bold text-green-700">${ticket.monto.toFixed(2)}</span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500">
                            {dateStr}
                          </p>
                        </div>
                        <div className="ml-3 flex items-center gap-1 flex-shrink-0">
                          <button
                            onClick={() => handlePreviewAbonoTicket(ticket.name)}
                            className="p-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg transition"
                            title="Ver ticket"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            onClick={() => handleDownloadAbonoTicket(ticket.name)}
                            className="p-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition"
                            title="Descargar ticket"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
