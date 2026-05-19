import { supabase } from '../lib/supabase';

export interface ParsedTicketData {
  paymentMethod: string;
  bankInfo?: {
    banco: string;
    cuenta: string;
    tipo: string;
    bancoEmisor?: string;
  };
  observations?: string;
  driver?: string;
  seller?: string;
  route?: string;
  products?: Array<{
    quantity: number;
    name: string;
    unitPrice: number;
    total: number;
  }>;
  subtotal?: number;
  total?: number;
  discount?: number;
  cashReceived?: number;
  change?: number;
  cardAmount?: number;
  transferAmount?: number;
  anticipoAmount?: number;
  valeAmount?: number;
  creditAmount?: number;
}

export async function fetchTicketContent(saleId: string): Promise<string | null> {
  const possibleFileNames = [
    `Ticket_${saleId}.txt`,
    `Ticket_Credito_Cliente_${saleId}.txt`,
    `Ticket_Credito_Caja_${saleId}.txt`,
    `PreTicket_${saleId}.txt`
  ];

  for (const fileName of possibleFileNames) {
    try {
      const { data: fileData, error: downloadError } = await supabase.storage
        .from('Tickets')
        .download(fileName);

      if (!downloadError && fileData) {
        const text = await fileData.text();
        return text;
      }
    } catch (e) {
    }
  }
  
  return null;
}

export function parseTicketContent(ticketContent: string): ParsedTicketData {
  const result: ParsedTicketData = {
    paymentMethod: 'Efectivo'
  };

  const lines = ticketContent.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith('METODO DE PAGO:')) {
      result.paymentMethod = line.replace('METODO DE PAGO:', '').trim();
    }

    if (line.includes('FORMA DE PAGO:')) {
      result.paymentMethod = line.replace('FORMA DE PAGO:', '').trim();
    }

    if (line.startsWith('BANCO:')) {
      if (!result.bankInfo) result.bankInfo = { banco: '', cuenta: '', tipo: '' };
      result.bankInfo.banco = line.replace('BANCO:', '').trim();
    }

    if (line.startsWith('CUENTA:')) {
      if (!result.bankInfo) result.bankInfo = { banco: '', cuenta: '', tipo: '' };
      result.bankInfo.cuenta = line.replace('CUENTA:', '').trim();
    }

    if (line.startsWith('TIPO:')) {
      if (!result.bankInfo) result.bankInfo = { banco: '', cuenta: '', tipo: '' };
      result.bankInfo.tipo = line.replace('TIPO:', '').trim();
    }

    if (line.startsWith('BANCO EMISOR:')) {
      if (!result.bankInfo) result.bankInfo = { banco: '', cuenta: '', tipo: '' };
      result.bankInfo.bancoEmisor = line.replace('BANCO EMISOR:', '').trim();
    }

    if (line.startsWith('OBSERVACIONES:')) {
      result.observations = line.replace('OBSERVACIONES:', '').trim();
    }

    if (line.startsWith('CHOFER:')) {
      result.driver = line.replace('CHOFER:', '').trim();
    }

    if (line.startsWith('VENDEDOR:')) {
      result.seller = line.replace('VENDEDOR:', '').trim();
    }

    if (line.startsWith('RUTA:')) {
      result.route = line.replace('RUTA:', '').trim();
    }

    if (line.includes('SUBTOTAL:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.subtotal = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('TOTAL:') && !line.includes('SUBTOTAL')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.total = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('DESCUENTO:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.discount = parseFloat(match[1].replace(',', ''));
    }

    const lineUpper = line.toUpperCase();

    if (lineUpper.includes('EFECTIVO RECIBIDO:') || lineUpper.startsWith('EFECTIVO:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.cashReceived = parseFloat(match[1].replace(',', ''));
    }

    if ((lineUpper.includes('CAMBIO:') || lineUpper.includes('EFECTIVO EN CAJA:')) && !lineUpper.includes('RECIBIDO')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.change = parseFloat(match[1].replace(',', ''));
    }

    if (lineUpper.startsWith('TARJETA:') || lineUpper.startsWith('TARJETAS:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.cardAmount = parseFloat(match[1].replace(',', ''));
    }

    if ((lineUpper.startsWith('TRANSFERENCIA:') || lineUpper.startsWith('TRANSFERENCIAS:')) && !lineUpper.includes('METODO')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.transferAmount = parseFloat(match[1].replace(',', ''));
    }

    if (lineUpper.startsWith('ANTICIPO:') || lineUpper.startsWith('ANTICIPOS:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.anticipoAmount = parseFloat(match[1].replace(',', ''));
    }

    if (lineUpper.startsWith('VALE:') || lineUpper.startsWith('VALES:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.valeAmount = parseFloat(match[1].replace(',', ''));
    }

    if (lineUpper.startsWith('A CREDITO:') || lineUpper.startsWith('CREDITO:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.creditAmount = parseFloat(match[1].replace(',', ''));
    }
  }

  return result;
}

export async function getTicketDataForSale(saleId: string): Promise<ParsedTicketData | null> {
  const ticketContent = await fetchTicketContent(saleId);
  if (!ticketContent) return null;
  return parseTicketContent(ticketContent);
}
