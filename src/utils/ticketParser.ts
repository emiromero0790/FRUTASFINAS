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
    `Ticket_Credito_Caja_${saleId}.txt`
  ];
  
  for (const fileName of possibleFileNames) {
    try {
      const { data: fileData, error } = await supabase.storage
        .from('Tickets')
        .download(fileName);

      if (!error && fileData) {
        const text = await fileData.text();
        return text;
      }
    } catch (e) {
      continue;
    }
  }
  
  try {
    const { data: files, error: listError } = await supabase.storage
      .from('Tickets')
      .list('', { limit: 1000 });
    
    if (!listError && files && files.length > 0) {
      const saleIdSuffix = saleId.slice(-8).toLowerCase();
      const saleIdShort = saleId.slice(-6).toLowerCase();
      
      const matchingFile = files.find((f: { name: string }) => {
        const nameLower = f.name.toLowerCase();
        return nameLower.includes(saleId.toLowerCase()) || 
               nameLower.includes(saleIdSuffix) ||
               nameLower.includes(saleIdShort);
      });
      
      if (matchingFile) {
        const { data: fileData, error } = await supabase.storage
          .from('Tickets')
          .download(matchingFile.name);
        
        if (!error && fileData) {
          const text = await fileData.text();
          return text;
        }
      }
    }
  } catch (e) {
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

    if (line.includes('EFECTIVO RECIBIDO:') || line.includes('Efectivo:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.cashReceived = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('CAMBIO:') || line.includes('Cambio:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.change = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('Tarjeta:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.cardAmount = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('Transferencia:') && !line.includes('METODO')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.transferAmount = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('Anticipo:') || line.includes('ANTICIPO:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.anticipoAmount = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('Vale:') || line.includes('VALE:')) {
      const match = line.match(/\$?([\d,]+\.?\d*)/);
      if (match) result.valeAmount = parseFloat(match[1].replace(',', ''));
    }

    if (line.includes('A CREDITO:') || line.includes('Crédito:')) {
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
