import React, { useState, useEffect } from 'react';

import { X, Calculator, Calendar, DollarSign, TrendingUp, TrendingDown, Download, Eye } from 'lucide-react';

import { supabase } from '../../lib/supabase';

import { useAuth } from '../../context/AuthContext';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateMX } from '../../utils/timezone';
import { summarizeDeletedSales } from '../../utils/cashRegisterDeletions';
import { getRegisterCash } from '../../utils/registerCash';
import { toDateString } from '../../utils/timezone';



interface CashCut {

  id: string;

  date: string;

  opening_amount: number;

  closing_amount: number;

  total_sales: number;

  total_cash: number;

  total_card: number;

  total_transfer: number;

  total_expenses: number;

  difference: number;

  user_id: string;


  user_name: string;

  created_at: string;


  closed_at: string | null;
}



interface POSCashCutsModalProps {

  onClose: () => void;
  isOnline?: boolean;

}



export function POSCashCutsModal({ onClose, isOnline = true }: POSCashCutsModalProps) {

  const { user } = useAuth();

  const [cashCuts, setCashCuts] = useState<CashCut[]>([]);

  const [selectedCut, setSelectedCut] = useState<CashCut | null>(null);

  const [selectedCutSales, setSelectedCutSales] = useState<any[]>([]);
  const [selectedCutMovements, setSelectedCutMovements] = useState<any[]>([]);

  const [loadingSales, setLoadingSales] = useState(false);

  const [showDetail, setShowDetail] = useState(false);

  const [loading, setLoading] = useState(true);

  const [dateFilter, setDateFilter] = useState('');

  const [showPreCutModal, setShowPreCutModal] = useState(false);

  const [currentCashRegister, setCurrentCashRegister] = useState<any>(null);
  const [showOfflineWarning, setShowOfflineWarning] = useState(false);



  useEffect(() => {

    fetchCashCuts();

  }, []);



  const fetchCashCuts = async () => {

    try {

      setLoading(true);

      

      // Fetch cash register data for current user only

      const { data, error } = await supabase

        .from('cash_registers')

        .select(`

          *,

          users!cash_registers_user_id_fkey(name)

        `)

        .eq('user_id', user?.id)

        .order('opened_at', { ascending: false });



      if (error) throw error;



      const formattedCashCuts: CashCut[] = await Promise.all(data.map(async register => {

        const openingDate = toDateString(new Date(register.opened_at));

        const numeroCaja = `CAJA-${register.id.toString().padStart(2, '0')}`;
        let movementsQuery = supabase.from('cash_movements')
          .select('monto')
          .eq('numero_caja', numeroCaja)
          .neq('estatus', false)
          .gte('created_at', register.opened_at);
        if (register.closed_at) movementsQuery = movementsQuery.lte('created_at', register.closed_at);
        const { data: movements, error: movementsError } = await movementsQuery;
        if (movementsError) throw movementsError;
        const totalExpenses = (movements || []).reduce((sum, m) => sum + Number(m.monto || 0), 0);

        // Subtract deleted/edited sales so Mis Cortes matches Corte de Caja exactly (P0-18)
        let liveSalesQ = supabase
          .from('sales')
          .select('id')
          .eq('created_by', register.user_id)
          .gte('created_at', register.opened_at)
          .neq('status', 'deleted');
        if (register.closed_at) liveSalesQ = liveSalesQ.lte('created_at', register.closed_at);
        const [{ data: liveSales }, { data: deletedRows }] = await Promise.all([
          liveSalesQ,
          supabase
            .from('deleted_sales')
            .select('total, payment_method, status, deletion_type, original_sale_id, deleted_at')
            .eq('caja_id', register.id)
        ]);
        const delSummary = summarizeDeletedSales(
          deletedRows || [],
          new Set((liveSales || []).map(s => s.id))
        );
        const netTotalCash = Math.max(0, Number(register.total_cash || 0) - delSummary.cash);
        const netTotalCard = Math.max(0, Number(register.total_card || 0) - delSummary.card);
        const netTotalTransfer = Math.max(0, Number(register.total_transfer || 0) - delSummary.transfer);
        const netTotalSales = Math.max(0, Number(register.total_sales || 0) - delSummary.total);

        const expectedCash = Number(register.opening_amount) + netTotalCash - totalExpenses;
        const difference = register.closed_at ? Number(register.closing_amount || 0) - expectedCash : 0;

        

        return {

          id: register.id,

          date: openingDate,

          opening_amount: register.opening_amount,

          closing_amount: register.closing_amount || 0,

          total_cash: netTotalCash,

          total_card: netTotalCard,

          total_transfer: netTotalTransfer,

          total_sales: netTotalSales,
          total_expenses: totalExpenses,

          difference: difference,

          user_id: register.user_id,

          user_name: register.users?.name || 'Usuario',

          created_at: register.opened_at,

          closed_at: register.closed_at || null

        };

      }));

      

      setCashCuts(formattedCashCuts);

    } catch (err) {

      console.error('Error fetching cash cuts:', err);

      setCashCuts([]);

    } finally {

      setLoading(false);

    }

  };

  const fetchCutMovements = async (userName: string, openedAt: string, closedAt: string | null) => {
    try {
      const { data: movements, error } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('usuario', userName)
        .gte('created_at', openedAt)
        .lte('created_at', closedAt || new Date().toISOString())
        .order('created_at', { ascending: false });

      if (error) throw error;
      setSelectedCutMovements(movements || []);
    } catch (err) {
      console.error('Error fetching cash movements:', err);
      setSelectedCutMovements([]);
    }
  };

  const fetchCutSales = async (cutId: string, userId: string, openedAt: string, closedAt: string | null) => {

    try {

      setLoadingSales(true);
      console.log('Fetching sales for cut:', { cutId, userId, openedAt, closedAt });

      const { data: sales, error } = await supabase

        .from('sales')

        .select(`

          id,

          date,

          total,

          client_name,

          created_at,

          sale_items (

            product_name,

            quantity,

            price,

            total

          )

        `)

        .eq('created_by', userId)

        .gte('created_at', openedAt)

        .lte('created_at', closedAt || new Date().toISOString())

        .order('created_at', { ascending: false});

      

      if (error) throw error;

      console.log('Sales fetched successfully:', sales);
      console.log('Number of sales found:', sales?.length || 0);

      setSelectedCutSales(sales || []);

    } catch (err) {

      console.error('Error fetching cut sales:', err);

      setSelectedCutSales([]);

    } finally {

      setLoadingSales(false);

    }

  };






  const exportCashCut = async (cut: CashCut) => {
    const openingAmount = cut.opening_amount || 0;
    const closingAmount = cut.closing_amount || 0;
    const difference = cut.difference || 0;
    const totalCash = cut.total_cash || 0;
    const totalCard = cut.total_card || 0;
    const totalTransfer = cut.total_transfer || 0;
    const totalSales = cut.total_sales || 0;
    const totalExpenses = cut.total_expenses || 0;

    const formatMoney = (amount: number) => `$${amount.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    
    doc.setFontSize(18);
    doc.setTextColor(220, 53, 69);
    doc.text('CORTE DE CAJA', pageWidth / 2, 20, { align: 'center' });
    
    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text(formatDateMX(cut.date), pageWidth / 2, 28, { align: 'center' });

    let yPos = 40;

    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text('INFORMACION GENERAL', 14, yPos);
    yPos += 8;
    
    doc.setFontSize(10);
    doc.setTextColor(0);
    doc.text(`Usuario: ${cut.user_name || 'N/A'}`, 14, yPos);
    doc.text(`Hora de Corte: ${new Date(cut.created_at).toLocaleTimeString('es-MX')}`, 110, yPos);
    yPos += 12;

    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text('MOVIMIENTOS DE EFECTIVO', 14, yPos);
    yPos += 8;

    autoTable(doc, {
      startY: yPos,
      head: [['Concepto', 'Monto']],
      body: [
        ['Apertura de Caja', formatMoney(openingAmount)],
        ['Cierre de Caja', formatMoney(closingAmount)],
        ['Diferencia', formatMoney(difference)],
      ],
      theme: 'striped',
      headStyles: { fillColor: [220, 53, 69] },
      margin: { left: 14, right: 14 },
      tableWidth: 'auto',
    });

    yPos = (doc as any).lastAutoTable.finalY + 10;

    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text('VENTAS POR METODO DE PAGO', 14, yPos);
    yPos += 8;

    autoTable(doc, {
      startY: yPos,
      head: [['Metodo de Pago', 'Monto']],
      body: [
        ['Efectivo', formatMoney(totalCash)],
        ['Tarjeta', formatMoney(totalCard)],
        ['Transferencia', formatMoney(totalTransfer)],
        ['TOTAL VENTAS', formatMoney(totalSales)],
      ],
      theme: 'striped',
      headStyles: { fillColor: [40, 167, 69] },
      margin: { left: 14, right: 14 },
      tableWidth: 'auto',
      didParseCell: (data) => {
        if (data.row.index === 3) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [200, 230, 201];
        }
      },
    });

    yPos = (doc as any).lastAutoTable.finalY + 10;

    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text('DESGLOSE DE VENTAS', 14, yPos);
    yPos += 8;

    const salesData = selectedCutSales.map(sale => [
      `#${sale.id.slice(-6).toUpperCase()}`,
      sale.client_name,
      new Date(sale.created_at).toLocaleTimeString('es-MX'),
      formatMoney(sale.total),
      sale.items?.map((item: any) => `${item.quantity}x ${item.product_name}`).join(', ') || ''
    ]);

    if (salesData.length > 0) {
      autoTable(doc, {
        startY: yPos,
        head: [['Folio', 'Cliente', 'Hora', 'Total', 'Productos']],
        body: salesData,
        theme: 'striped',
        headStyles: { fillColor: [0, 123, 255] },
        margin: { left: 14, right: 14 },
        columnStyles: {
          0: { cellWidth: 20 },
          1: { cellWidth: 35 },
          2: { cellWidth: 20 },
          3: { cellWidth: 25 },
          4: { cellWidth: 'auto' },
        },
        styles: { fontSize: 8, cellPadding: 2 },
      });
      yPos = (doc as any).lastAutoTable.finalY + 10;
    } else {
      doc.setFontSize(10);
      doc.setTextColor(150);
      doc.text('No hay ventas en este corte', 14, yPos);
      yPos += 10;
    }

    if (yPos > 250) {
      doc.addPage();
      yPos = 20;
    }

    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text('RESUMEN FINAL', 14, yPos);
    yPos += 8;

    autoTable(doc, {
      startY: yPos,
      head: [['Concepto', 'Monto']],
      body: [
        ['Efectivo Esperado', formatMoney(openingAmount + totalCash - totalExpenses)],
        ['Efectivo Contado', formatMoney(closingAmount)],
        ['Total Gastos', formatMoney(totalExpenses)],
        ['Diferencia Final', formatMoney(difference)],
      ],
      theme: 'striped',
      headStyles: { fillColor: [108, 117, 125] },
      margin: { left: 14, right: 14 },
      tableWidth: 'auto',
      didParseCell: (data) => {
        if (data.row.index === 3) {
          data.cell.styles.fontStyle = 'bold';
          if (difference >= 0) {
            data.cell.styles.textColor = [40, 167, 69];
          } else {
            data.cell.styles.textColor = [220, 53, 69];
          }
        }
      },
    });

    yPos = (doc as any).lastAutoTable.finalY + 15;

    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Generado el ${new Date().toLocaleString('es-MX')}`, pageWidth / 2, yPos, { align: 'center' });

    doc.save(`corte_caja_${cut.date}_${(cut.user_name || 'usuario').replace(/\s+/g, '_')}.pdf`);
  };



  const handlePreCutPreview = async () => {
    // Check if offline
    if (!isOnline) {
      setShowOfflineWarning(true);
      return;
    }

    try {

      // Fetch current open cash register for the user

      const { data: openRegister, error } = await supabase

        .from('cash_registers')

        .select(`

          *,

          users!cash_registers_user_id_fkey(name, avatar)

        `)

        .eq('user_id', user?.id)

        .eq('status', 'open')

        .maybeSingle();



      if (error) throw error;



      if (!openRegister) {

        alert('No hay una caja abierta para generar el pre-corte');

        return;

      }



      // Fetch sales for this cash register session.
      // Use a 1-hour buffer before opened_at to capture offline sales whose
      // created_at timestamp may be slightly earlier than the register opening.
      const openedAtBuffered = new Date(new Date(openRegister.opened_at).getTime() - 60 * 60 * 1000).toISOString();

      const { data: salesData, error: salesError } = await supabase

        .from('sales')

        .select('id, total, created_at, client_name')

        .eq('created_by', user?.id)

        .neq('status', 'saved') // un pedido guardado todavía no es venta

        .gte('created_at', openedAtBuffered)

        .lte('created_at', new Date().toISOString());



      if (salesError) throw salesError;

      // Anticipos are now added directly to total_cash when created,
      // so they are already included in openRegister.total_cash

      // Abonos are already included in cash_registers.total_cash. Fetch for
      // the informational breakdown only; do not add them again to expected cash.
      const { data: creditPaymentsData } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cargo', 'Abono a Crédito')
        .neq('estatus', false)
        .gte('created_at', openRegister.opened_at)
        .lte('created_at', new Date().toISOString());

      const abonosCredito = creditPaymentsData || [];
      const totalAbonosCredito = abonosCredito.reduce((sum: number, p: any) => sum + Math.abs(p.monto || 0), 0);
      
      console.log('Abonos a crédito encontrados:', abonosCredito.length, 'Total:', totalAbonosCredito);

      // Use the same register-specific, signed outflow calculation as the
      // closing dialog. Advances/credit payments use CAJA-01 and are already
      // in total_cash; POS expenses and vault transfers use this register ID.
      const numeroCaja = `CAJA-${openRegister.id.toString().padStart(2, '0')}`;
      const { data: gastosData } = await supabase
        .from('cash_movements')
        .select('monto')
        .eq('numero_caja', numeroCaja)
        .neq('estatus', false)
        .gte('created_at', openRegister.opened_at)
        .lte('created_at', new Date().toISOString());

      const gastosMovimientos = gastosData || [];
      const totalGastos = gastosMovimientos.reduce((sum: number, g: any) => sum + Number(g.monto || 0), 0);
      
      console.log('Gastos/Movimientos encontrados para usuario', user?.name, ':', gastosMovimientos.length, 'Total:', totalGastos);

      const ticketCount = salesData?.length || 0;
      // Mismo cálculo que el corte: los cobros de la caja menos lo cancelado.
      const registerCash = await getRegisterCash(openRegister.id);
      if (!registerCash) throw new Error('No se pudo leer la caja');
      const totalSales = registerCash.totalSales;
      const averageTicket = ticketCount > 0 ? totalSales / ticketCount : 0;
      const expectedCash = registerCash.expectedCash;
      openRegister.total_cash = registerCash.cash;
      openRegister.total_card = registerCash.card;
      openRegister.total_transfer = registerCash.transfer;



      // Create print content directly and print automatically
      const printContent = `
PRE CORTE DE CAJA
================================================

RESUMEN GENERAL:
- Usuario: ${openRegister.users?.name || 'Usuario'}
- Fecha: ${formatDateMX(new Date())}
- Hora: ${new Date().toLocaleTimeString('es-MX')}
- Caja ID: ${openRegister.id.slice(-6).toUpperCase()}

APERTURA DE CAJA:
- Monto de Apertura: $${openRegister.opening_amount.toFixed(2)}
- Hora de Apertura: ${new Date(openRegister.opened_at).toLocaleTimeString('es-MX')}
- Tiempo Activo: ${Math.floor((Date.now() - new Date(openRegister.opened_at).getTime()) / (1000 * 60 * 60))}h ${Math.floor(((Date.now() - new Date(openRegister.opened_at).getTime()) % (1000 * 60 * 60)) / (1000 * 60))}m

VENTAS REALIZADAS:
- Total de Ventas: $${totalSales.toFixed(2)}
- Número de Tickets: ${ticketCount}
- Ticket Promedio: $${averageTicket.toFixed(2)}
- Efectivo recibido (ventas, anticipos y abonos): $${openRegister.total_cash.toFixed(2)}
- Ventas con Tarjeta: $${openRegister.total_card.toFixed(2)}
- Ventas Transferencia: $${openRegister.total_transfer.toFixed(2)}
${abonosCredito.length > 0 ? `

ABONOS A CREDITO (${abonosCredito.length}):
${abonosCredito.map((abono: any, i: number) => `  ${i + 1}. ${abono.descripcion || 'Abono'}: $${Math.abs(abono.monto).toFixed(2)}`).join('\n')}
- Total Abonos: $${totalAbonosCredito.toFixed(2)}
` : ''}
EFECTIVO ESPERADO:
- Apertura: $${openRegister.opening_amount.toFixed(2)}
- + Efectivo recibido: $${openRegister.total_cash.toFixed(2)}${totalAbonosCredito > 0 ? `
- Abonos Credito incluidos: $${totalAbonosCredito.toFixed(2)}` : ''}${totalGastos > 0 ? `
- - Salidas: $${totalGastos.toFixed(2)}` : ''}
- = Efectivo Esperado: $${expectedCash.toFixed(2)}

DETALLE DE VENTAS:
================================================
${salesData?.map((sale, index) => `
${index + 1}. FOLIO: #${sale.id.slice(-6).toUpperCase()}
    CLIENTE: ${sale.client_name}
    HORA: ${new Date(sale.created_at).toLocaleTimeString('es-MX')}
    TOTAL: $${sale.total.toFixed(2)}
`).join('\n')}

================================================
ESTE ES UN PRE-CORTE
NO ES EL CORTE OFICIAL
================================================

SISTEMA ERP DURAN
${new Date().toLocaleString('es-MX')}
      `;

      // Create print window and auto-print
      const printWindow = window.open('', '_blank', 'width=800,height=600');
      if (printWindow) {
        printWindow.document.write(`
          <html>
            <head>
              <title>Pre Corte de Caja</title>
              <style>
                @media print {
                  body {
                    font-family: 'Courier New', monospace;
                    font-size: 12px;
                    line-height: 1.4;
                    white-space: pre-wrap;
                    margin: 20px;
                  }
                }
                body {
                  font-family: 'Courier New', monospace;
                  font-size: 12px;
                  line-height: 1.4;
                  white-space: pre-wrap;
                  margin: 20px;
                }
              </style>
            </head>
            <body>${printContent}</body>
          </html>
        `);
        printWindow.document.close();
        printWindow.focus();
        
        // Auto-print after content loads
        setTimeout(() => {
          printWindow.print();
          printWindow.close();
        }, 250);
      }

    } catch (err) {

      console.error('Error fetching pre-cut data:', err);

      alert('Error al obtener datos para el pre-corte');

    }

  };



const downloadPreCutTicket = () => {
  if (!currentCashRegister) return;

  const content = `
PRE CORTE DE CAJA
================================================

RESUMEN GENERAL:
- Usuario: ${currentCashRegister.users?.name || 'Usuario'}
- Fecha: ${formatDateMX(new Date())}
- Hora: ${new Date().toLocaleTimeString('es-MX')}
- Caja ID: ${currentCashRegister.id.slice(-6).toUpperCase()}

APERTURA DE CAJA:
- Monto de Apertura: $${currentCashRegister.opening_amount.toFixed(2)}
- Hora de Apertura: ${new Date(currentCashRegister.opened_at).toLocaleTimeString('es-MX')}
- Tiempo Activo: ${Math.floor((Date.now() - new Date(currentCashRegister.opened_at).getTime()) / (1000 * 60 * 60))}h ${Math.floor(((Date.now() - new Date(currentCashRegister.opened_at).getTime()) % (1000 * 60 * 60)) / (1000 * 60))}m

VENTAS REALIZADAS:
- Total de Ventas: $${currentCashRegister.calculated_sales.toFixed(2)}
- Número de Tickets: ${currentCashRegister.ticket_count}
- Ticket Promedio: $${currentCashRegister.average_ticket.toFixed(2)}
- Efectivo recibido (ventas, anticipos y abonos): $${currentCashRegister.total_cash.toFixed(2)}
- Ventas con Tarjeta: $${currentCashRegister.total_card.toFixed(2)}
- Ventas Transferencia: $${currentCashRegister.total_transfer.toFixed(2)}

EFECTIVO ESPERADO:
- Apertura: $${currentCashRegister.opening_amount.toFixed(2)}
- + Efectivo recibido: $${currentCashRegister.total_cash.toFixed(2)}
- = Efectivo Esperado: $${currentCashRegister.expected_cash.toFixed(2)}

DETALLE DE VENTAS:
================================================
${currentCashRegister.sales_detail.map((sale, index) => `
${index + 1}. FOLIO: #${sale.id.slice(-6).toUpperCase()}
    CLIENTE: ${sale.client_name}
    HORA: ${new Date(sale.created_at).toLocaleTimeString('es-MX')}
    TOTAL: $${sale.total.toFixed(2)}
`).join('\n')}

================================================
ESTE ES UN PRE-CORTE
NO ES EL CORTE OFICIAL
================================================

SISTEMA ERP DURAN
${new Date().toLocaleString('es-MX')}
  `;

  // Create and download .txt file automatically
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Pre_Corte_Caja_${new Date().toISOString().split('T')[0]}_${new Date().toLocaleTimeString('es-MX').replace(/:/g, '-')}.txt`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  
  // Cleanup
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 100);
};


  const filteredCuts = cashCuts.filter(cut => {
    if (!cut.closed_at) return false; // la caja abierta todavía no es un corte

    if (dateFilter && cut.date !== dateFilter) return false;

    return true;

  });



  const totalSales = filteredCuts.reduce((sum, cut) => sum + cut.total_sales, 0);

  const totalDifferences = filteredCuts.reduce((sum, cut) => sum + Math.abs(cut.difference), 0);

  const averageSales = filteredCuts.length > 0 ? totalSales / filteredCuts.length : 0;



  return (

    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-2 sm:p-4">

      <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-2xl lg:max-w-6xl max-h-[95vh] overflow-hidden">

        

        {/* Header */}

        <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-2 sm:p-4 border-b border-orange-600">

          <div className="flex items-center justify-between">

            <h2 className="text-white font-bold text-sm sm:text-lg lg:text-xl">Mis Cortes de Caja</h2>

            <button

              onClick={onClose}

              className="text-white hover:bg-white hover:text-red-500 rounded-full p-1 transition flex-shrink-0"

            >

              <X size={16} className="sm:w-5 sm:h-5 lg:w-6 lg:h-6" />

            </button>

          </div>

        </div>



        <div className="p-2 sm:p-4 lg:p-6 overflow-y-auto max-h-[calc(95vh-120px)]">

          {/* Summary Cards */}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 mb-4 sm:mb-6">

            <div className="bg-green-50 border border-green-200 rounded-lg p-2 sm:p-4 shadow-sm">

              <div className="flex items-center">

                <DollarSign className="h-4 w-4 sm:h-6 sm:w-6 lg:h-8 lg:w-8 text-green-600 mr-1 sm:mr-2 lg:mr-3" />

                <div>

                  <div className="text-sm sm:text-lg lg:text-2xl font-bold text-green-600">

                    ${totalSales.toLocaleString('es-MX')}

                  </div>

                  <div className="text-xs sm:text-sm text-green-700">Total Ventas</div>

                </div>

              </div>

            </div>



            <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 sm:p-4 shadow-sm">

              <div className="flex items-center">

                <Calculator className="h-4 w-4 sm:h-6 sm:w-6 lg:h-8 lg:w-8 text-blue-600 mr-1 sm:mr-2 lg:mr-3" />

                <div>

                  <div className="text-sm sm:text-lg lg:text-2xl font-bold text-blue-600">

                    {filteredCuts.length}

                  </div>

                  <div className="text-xs sm:text-sm text-blue-700">Cortes Realizados</div>

                </div>

              </div>

            </div>



            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 sm:p-4 shadow-sm">

              <div className="flex items-center">

                <TrendingUp className="h-4 w-4 sm:h-6 sm:w-6 lg:h-8 lg:w-8 text-yellow-600 mr-1 sm:mr-2 lg:mr-3" />

                <div>

                  <div className="text-sm sm:text-lg lg:text-2xl font-bold text-yellow-600">

                    ${averageSales.toLocaleString('es-MX')}

                  </div>

                  <div className="text-xs sm:text-sm text-yellow-700">Promedio Diario</div>

                </div>

              </div>

            </div>



            <div className="bg-red-50 border border-red-200 rounded-lg p-2 sm:p-4 shadow-sm">

              <div className="flex items-center">

                <TrendingDown className="h-4 w-4 sm:h-6 sm:w-6 lg:h-8 lg:w-8 text-red-600 mr-1 sm:mr-2 lg:mr-3" />

                <div>

                  <div className="text-sm sm:text-lg lg:text-2xl font-bold text-red-600">

                    ${totalDifferences.toLocaleString('es-MX')}

                  </div>

                  <div className="text-xs sm:text-sm text-red-700">Total Diferencias</div>

                </div>

              </div>

            </div>

          </div>



          {/* Filters */}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-4 sm:mb-6 space-y-2 sm:space-y-0">

            <div className="flex flex-col sm:flex-row items-start sm:items-center space-y-2 sm:space-y-0 sm:space-x-4 w-full sm:w-auto">

              <div>

                <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1">Filtrar por Fecha</label>

                <input
                  autoComplete="off"

                  type="date"

                  value={dateFilter}

                  onChange={(e) => setDateFilter(e.target.value)}

                  className="px-2 sm:px-3 py-1 sm:py-2 border border-gray-300 rounded-lg text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 w-full sm:w-auto"

                />

              </div>

              <div className="flex items-end">

                <button

                  onClick={handlePreCutPreview}

                  className="px-3 sm:px-4 py-1 sm:py-2 bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-lg hover:opacity-90 transition text-xs sm:text-sm font-medium"

                >

                  Vista Previa Pre-Corte

                </button>

              </div>

            </div>



            <div className="text-xs sm:text-sm text-gray-600 mt-2 sm:mt-0">

              Mostrando {filteredCuts.length} de {cashCuts.length} cortes

            </div>

          </div>



          {/* Table */}

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow overflow-x-auto">

            <table className="w-full text-xs sm:text-sm min-w-[600px]">

              <thead className="bg-gradient-to-r from-orange-100 to-red-100 sticky top-0">

                <tr>

                  <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Fecha</th>

                  <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Usuario</th>

                  <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Apertura</th>

                  <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Cierre</th>

                  <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Total Ventas</th>

                  <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Diferencia</th>

                  <th className="text-center p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold">Acciones</th>

                </tr>

              </thead>

              <tbody>

                {loading ? (

                  <tr>

                    <td colSpan={7} className="p-4 sm:p-8 text-center text-gray-500">

                      <div className="animate-spin rounded-full h-6 w-6 sm:h-8 sm:w-8 border-b-2 border-orange-500 mx-auto"></div>

                    </td>

                  </tr>

                ) : filteredCuts.length === 0 ? (

                  <tr>

                    <td colSpan={7} className="p-4 sm:p-8 text-center text-gray-500">

                      No se encontraron cortes de caja

                    </td>

                  </tr>

                ) : (

                  filteredCuts.map((cut, index) => (

                    <tr

                      key={cut.id}

                      className={`border-b border-gray-200 ${

                        index % 2 === 0 ? 'bg-white' : 'bg-gray-50'

                      } hover:bg-orange-50 transition`}

                    >

                      <td className="p-1 sm:p-2 lg:p-3 text-gray-900 font-medium">

                        {formatDateMX(cut.date)}

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3 text-gray-700">

                        <span className="sm:hidden">{cut.user_name.length > 8 ? `${cut.user_name.substring(0, 8)}...` : cut.user_name}</span>

                        <span className="hidden sm:inline">{cut.user_name}</span>

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3 text-right font-mono text-blue-600">

                        ${cut.opening_amount.toLocaleString('es-MX')}

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3 text-right font-mono text-green-600">

                        ${cut.closing_amount.toLocaleString('es-MX')}

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3 text-right font-mono font-bold text-orange-600">

                        ${cut.total_sales.toLocaleString('es-MX')}

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3 text-right font-mono font-bold">

                        <span className={`${

                          Math.abs(cut.difference) < 0.01 ? 'text-green-600' :

                          cut.difference > 0 ? 'text-blue-600' : 'text-red-600'

                        }`}>

                          {cut.difference > 0 ? '+' : ''}${cut.difference.toLocaleString('es-MX')}

                        </span>

                      </td>

                      <td className="p-1 sm:p-2 lg:p-3">

                        <div className="flex items-center justify-center space-x-1 sm:space-x-2">

                          <button

                            onClick={async () => {

                              setSelectedCut(cut);

                              setShowDetail(true);

                              await Promise.all([
                                fetchCutSales(cut.id, cut.user_id, cut.created_at, cut.closed_at || null),
                                fetchCutMovements(cut.user_name || 'Usuario', cut.created_at, cut.closed_at || null)
                              ]);

                            }}

                            className="p-0.5 sm:p-1 text-orange-600 hover:text-orange-800"

                            title="Ver detalle"

                          >

                            <Eye size={12} className="sm:w-4 sm:h-4" />

                          </button>

                          <button

                            onClick={() => exportCashCut(cut)}

                            className="p-0.5 sm:p-1 text-green-600 hover:text-green-800"

                            title="Exportar"

                          >

                            <Download size={12} className="sm:w-4 sm:h-4" />

                          </button>

                        </div>

                      </td>

                    </tr>

                  ))

                )}

              </tbody>

            </table>

          </div>

        </div>



        {/* Detail Modal */}

        {showDetail && selectedCut && (

          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-2 sm:p-4">

            <div className="bg-white rounded-lg shadow-xl w-full max-w-xs sm:max-w-lg lg:max-w-2xl max-h-[95vh] overflow-hidden">

              <div className=" bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-2 sm:p-4 rounded-t-lg">

                <div className="flex items-center justify-between">

                  <h3 className="text-white font-bold text-sm sm:text-base lg:text-lg">

                    Detalle del Corte - {formatDateMX(selectedCut.date)}

                  </h3>

                  <button

                    onClick={() => {

                      setShowDetail(false);

                      setSelectedCut(null);

                    }}

                    className="text-orange-100 hover:text-white flex-shrink-0"

                  >

                    <X size={16} className="sm:w-5 sm:h-5" />

                  </button>

                </div>

              </div>



              <div className="p-3 sm:p-6 overflow-y-auto max-h-[calc(95vh-120px)]">

                {/* General Info */}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-6 mb-4 sm:mb-6">

                  <div className="bg-gray-50 p-2 sm:p-4 rounded-lg">

                    <h4 className="font-semibold text-gray-900 mb-2 sm:mb-3 text-sm sm:text-base">Información General</h4>

                    <div className="space-y-1 sm:space-y-2 text-xs sm:text-sm">

                      <div className="flex justify-between">

                        <span className="text-gray-600">Fecha:</span>

                        <span className="font-medium">{formatDateMX(selectedCut.date)}</span>

                      </div>

                      <div className="flex justify-between">

                        <span className="text-gray-600">Usuario:</span>

                        <span className="font-medium">

                          <span className="sm:hidden">{selectedCut.user_name.length > 10 ? `${selectedCut.user_name.substring(0, 10)}...` : selectedCut.user_name}</span>

                          <span className="hidden sm:inline">{selectedCut.user_name}</span>

                        </span>

                      </div>

                      <div className="flex justify-between">

                        <span className="text-gray-600">Hora de Corte:</span>

                        <span>{new Date(selectedCut.created_at).toLocaleTimeString('es-MX')}</span>

                      </div>

                    </div>

                  </div>



                  <div className="bg-blue-50 p-2 sm:p-4 rounded-lg">

                    <h4 className="font-semibold text-gray-900 mb-2 sm:mb-3 text-sm sm:text-base">Movimientos de Efectivo</h4>

                    <div className="space-y-1 sm:space-y-2 text-xs sm:text-sm">

                      <div className="flex justify-between">

                        <span className="text-gray-600">Apertura:</span>

                        <span className="font-mono text-blue-600">${selectedCut.opening_amount.toFixed(2)}</span>

                      </div>

                      <div className="flex justify-between">

                        <span className="text-gray-600">Cierre:</span>

                        <span className="font-mono text-green-600">${selectedCut.closing_amount.toFixed(2)}</span>

                      </div>

                      <div className="flex justify-between border-t pt-2">

                        <span className="font-semibold text-gray-900">Diferencia:</span>

                        <span className={`font-bold ${

                          Math.abs(selectedCut.difference) < 0.01 ? 'text-green-600' :

                          selectedCut.difference > 0 ? 'text-blue-600' : 'text-red-600'

                        }`}>

                          {selectedCut.difference > 0 ? '+' : ''}${selectedCut.difference.toFixed(2)}

                        </span>

                      </div>

                    </div>

                  </div>

                </div>



                {/* Sales Breakdown */}

                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden mb-4 sm:mb-6">

                  <div className="bg-gray-50 px-2 sm:px-4 py-2 sm:py-3 border-b border-gray-200">

                    <h4 className="font-semibold text-gray-900 text-sm sm:text-base">Desglose de Ventas</h4>

                  </div>

                                    <div className="p-2 sm:p-4">

                    {loadingSales ? (

                      <div className="text-center py-4 text-gray-500">

                        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-orange-500 mx-auto mb-2"></div>

                        <p className="text-sm">Cargando ventas...</p>

                      </div>

                    ) : selectedCutSales.length === 0 ? (

                      <div className="text-center py-4 text-gray-500">

                        <p className="text-sm">No hay ventas en este corte</p>

                      </div>

                    ) : (

                      <div className="overflow-x-auto">

                        <table className="w-full text-xs sm:text-sm">

                          <thead className="bg-gray-50">

                            <tr>

                              <th className="text-left p-2 text-gray-700 font-semibold">Folio</th>

                              <th className="text-left p-2 text-gray-700 font-semibold">Cliente</th>

                              <th className="text-left p-2 text-gray-700 font-semibold">Hora</th>

                              <th className="text-right p-2 text-gray-700 font-semibold">Total</th>

                              <th className="text-left p-2 text-gray-700 font-semibold">Productos</th>

                            </tr>

                          </thead>

                          <tbody>

                            {selectedCutSales.map((sale, index) => (

                              <tr key={sale.id} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>

                                <td className="p-2 font-mono text-xs">#{sale.id.slice(-6).toUpperCase()}</td>

                                <td className="p-2">{sale.client_name || 'Cliente General'}</td>

                                <td className="p-2">{new Date(sale.created_at).toLocaleTimeString('es-MX')}</td>

                                <td className="p-2 text-right font-mono font-semibold text-orange-600">${sale.total.toFixed(2)}</td>

                                <td className="p-2">

                                  {sale.sale_items && sale.sale_items.length > 0 ? (

                                    <div className="text-xs space-y-1">

                                      {sale.sale_items.map((item: any, idx: number) => (

                                        <div key={idx} className="text-gray-600">

                                          {item.quantity}x {item.product_name}

                                        </div>

                                      ))}

                                    </div>

                                  ) : (

                                    <span className="text-gray-400 text-xs">Sin detalles</span>

                                  )}

                                </td>

                              </tr>

                            ))}

                          </tbody>

                        </table>

                      </div>

                    )}

                    <div className="mt-2 sm:mt-4 pt-2 sm:pt-4 border-t border-gray-200">

                      <div className="flex justify-between items-center">

                        <span className="text-sm sm:text-lg font-semibold text-gray-900">Total Ventas:</span>

                        <span className="text-lg sm:text-2xl font-bold text-orange-600">

                          ${selectedCut.total_sales.toLocaleString('es-MX')}

                        </span>

                      </div>

                    </div>

                  </div>

                </div>






                {/* Cash Movements Section */}
                <div className="border-t pt-4 mt-4">
                  <h3 className="font-semibold text-gray-900 mb-3 flex items-center">
                    <DollarSign className="w-5 h-5 mr-2 text-green-600" />
                    Movimientos de Efectivo y Bóveda
                  </h3>
                  
                  {selectedCutMovements.length === 0 ? (
                    <div className="text-center py-4 text-gray-500">
                      <p className="text-sm">No hay movimientos de efectivo en este corte</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs sm:text-sm">
                        <thead className="bg-green-50">
                          <tr>
                            <th className="text-left p-2 text-gray-700 font-semibold">Tipo</th>
                            <th className="text-left p-2 text-gray-700 font-semibold">Descripción</th>
                            <th className="text-left p-2 text-gray-700 font-semibold">Hora</th>
                            <th className="text-right p-2 text-gray-700 font-semibold">Monto</th>
                            <th className="text-right p-2 text-gray-700 font-semibold">Recibido</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedCutMovements.map((movement, index) => {
                            const isInflow = movement.tipo === 'anticipo' || 
                                           movement.tipo === 'abono' || 
                                           movement.tipo === 'entrada';
                            return (
                              <tr key={movement.id} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                                <td className="p-2">
                                  <span className={`px-2 py-1 rounded text-xs font-medium ${
                                    movement.tipo === 'anticipo' ? 'bg-green-100 text-green-700' :
                                    movement.tipo === 'gasto' ? 'bg-red-100 text-red-700' :
                                    movement.tipo === 'deposito_bancario' ? 'bg-blue-100 text-blue-700' :
                                    movement.tipo === 'traspaso_caja' ? 'bg-purple-100 text-purple-700' :
                                    movement.tipo === 'pago_proveedor' ? 'bg-orange-100 text-orange-700' :
                                    'bg-gray-100 text-gray-700'
                                  }`}>
                                    {movement.tipo === 'anticipo' ? 'Anticipo' :
                                     movement.tipo === 'gasto' ? 'Gasto' :
                                     movement.tipo === 'deposito_bancario' ? 'Depósito Bancario' :
                                     movement.tipo === 'traspaso_caja' ? 'Traspaso Caja' :
                                     movement.tipo === 'pago_proveedor' ? 'Pago Proveedor' :
                                     movement.tipo === 'prestamo' ? 'Préstamo' :
                                     movement.tipo || 'Otro'}
                                  </span>
                                </td>
                                <td className="p-2 text-xs max-w-[200px] truncate" title={movement.descripcion}>
                                  {movement.descripcion || '-'}
                                </td>
                                <td className="p-2">
                                  {new Date(movement.created_at).toLocaleTimeString('es-MX')}
                                </td>
                                <td className={`p-2 text-right font-mono font-semibold ${isInflow ? 'text-green-600' : 'text-red-600'}`}>
                                  {isInflow ? '+' : '-'}${Math.abs(movement.monto || 0).toFixed(2)}
                                </td>
                                <td className="p-2 text-right font-mono">
                                  {movement.recibido ? `$${movement.recibido.toFixed(2)}` : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      
                      <div className="mt-3 p-3 bg-gray-50 rounded-lg">
                        <div className="grid grid-cols-2 gap-4 text-sm">
                          <div>
                            <span className="text-gray-600">Total Entradas:</span>
                            <span className="ml-2 font-semibold text-green-600">
                              ${selectedCutMovements
                                .filter(m => m.tipo === 'anticipo' || m.tipo === 'abono' || m.tipo === 'entrada')
                                .reduce((sum, m) => sum + (m.monto || 0), 0)
                                .toFixed(2)}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-600">Total Salidas:</span>
                            <span className="ml-2 font-semibold text-red-600">
                              ${selectedCutMovements
                                .filter(m => m.tipo !== 'anticipo' && m.tipo !== 'abono' && m.tipo !== 'entrada')
                                .reduce((sum, m) => sum + Math.abs(m.monto || 0), 0)
                                .toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}

                <div className="flex flex-col sm:flex-row justify-end space-y-2 sm:space-y-0 sm:space-x-3">

                  <button

                    onClick={() => exportCashCut(selectedCut)}

                    className="w-full sm:w-auto px-3 sm:px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center justify-center space-x-2 text-sm"

                  >

                    <Download size={14} className="sm:w-4 sm:h-4" />

                    <span>Exportar Corte</span>

                  </button>

                  <button

                    onClick={() => {

                      setShowDetail(false);

                      setSelectedCut(null);

                    }}

                    className="w-full sm:w-auto px-3 sm:px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors text-sm"

                  >

                    Cerrar

                  </button>

                </div>

              </div>

            </div>

          </div>

        )}

      </div>



      {/* Pre-Cut Preview Modal */}

      {showPreCutModal && currentCashRegister && (

        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-60 p-2 sm:p-4">

          <div className="bg-white rounded-lg shadow-xl w-full max-w-md max-h-[95vh] overflow-hidden">

            <div className="bg-gradient-to-br from-blue-400 via-blue-500 to-blue-600 p-4 rounded-t-lg">

              <div className="flex items-center justify-between">

                <h3 className="text-white font-bold text-lg">Vista Previa - Pre Corte de Caja</h3>

                <button

                  onClick={() => {

                    setShowPreCutModal(false);

                    setCurrentCashRegister(null);

                  }}

                  className="text-blue-100 hover:text-white"

                >

                  <X size={20} />

                </button>

              </div>

            </div>



            <div className="p-6 overflow-y-auto max-h-[calc(95vh-120px)]">

              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">

                <h4 className="font-semibold text-blue-900 mb-3">Información de la Caja Actual</h4>

                <div className="space-y-2 text-sm">

                  <div className="flex justify-between">

                    <span className="text-gray-600">Usuario:</span>

                    <span className="font-medium">{currentCashRegister.users?.name || 'Usuario'}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-gray-600">Avatar:</span>

                    <span className="font-medium">{currentCashRegister.users?.avatar || 'Sin avatar'}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-gray-600">Apertura:</span>

                    <span className="font-mono text-blue-600">${currentCashRegister.opening_amount.toFixed(2)}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-gray-600">Ventas Totales:</span>

                    <span className="font-mono text-green-600">${currentCashRegister.calculated_sales.toFixed(2)}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-gray-600">Tickets Emitidos:</span>

                    <span className="font-bold text-purple-600">{currentCashRegister.ticket_count}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-gray-600">Efectivo Esperado:</span>

                    <span className="font-bold text-orange-600">${currentCashRegister.expected_cash.toFixed(2)}</span>

                  </div>

                </div>

              </div>



              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-6">

                <div className="flex items-center">

                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-yellow-600 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">

                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />

                  </svg>

                  <div className="text-sm text-yellow-800">

                    <p className="font-medium">Nota:</p>

                    <p>Este es un pre-corte informativo. El corte oficial se realiza al cerrar la caja.</p>

                  </div>

                </div>

              </div>



              <div className="flex space-x-3">

                <button

                  onClick={downloadPreCutTicket}

                  className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"

                >

                  Imprimir Pre-Corte

                </button>

                <button

                  onClick={() => {

                    setShowPreCutModal(false);

                    setCurrentCashRegister(null);

                  }}

                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"

                >

                  Cerrar

                </button>

              </div>

            </div>

          </div>

        </div>

      )}

      {/* Offline Warning Modal */}
      {showOfflineWarning && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-md mx-4">
            <div className="text-center">
              <div className="mx-auto w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-4">
                <svg className="w-8 h-8 text-orange-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-gray-900 mb-2">Sin Conexión</h3>
              <p className="text-gray-600 mb-6">
                SOLO PUEDES CERRAR CAJAS EN MODO ONLINE. Por favor, verifica tu conexión a internet e intenta de nuevo.
              </p>
              <button
                onClick={() => setShowOfflineWarning(false)}
                className="w-full px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors font-medium"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

    </div>

  );

}