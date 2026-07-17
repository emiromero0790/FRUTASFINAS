import { supabase } from '../lib/supabase';
import { 
  getPendingSales, 
  markSaleAsSynced, 
  markSaleSyncFailed,
  OfflineSale,
  OfflineClient,
  db,
  saveOfflineClients,
  getOfflineClientsCount
} from '../db/indexeddb';

let isSyncing = false;
let syncListeners: Array<(status: SyncStatus) => void> = [];

export interface SyncStatus {
  isSyncing: boolean;
  pendingCount: number;
  lastSyncTime: string | null;
  lastError: string | null;
}

let currentStatus: SyncStatus = {
  isSyncing: false,
  pendingCount: 0,
  lastSyncTime: null,
  lastError: null
};

export const getSyncStatus = (): SyncStatus => currentStatus;

export const addSyncListener = (listener: (status: SyncStatus) => void): (() => void) => {
  syncListeners.push(listener);
  return () => {
    syncListeners = syncListeners.filter(l => l !== listener);
  };
};

const notifyListeners = () => {
  syncListeners.forEach(listener => listener(currentStatus));
};

const updateStatus = (updates: Partial<SyncStatus>) => {
  currentStatus = { ...currentStatus, ...updates };
  notifyListeners();
};

export const syncPendingSales = async (): Promise<{ success: number; failed: number }> => {
  if (isSyncing) {
    console.log('⏳ Ya hay una sincronización en progreso');
    return { success: 0, failed: 0 };
  }

  if (!navigator.onLine) {
    console.log('📴 Sin conexión - sincronización pospuesta');
    return { success: 0, failed: 0 };
  }

  isSyncing = true;
  updateStatus({ isSyncing: true });

  let successCount = 0;
  let failedCount = 0;

  try {
    const pendingSales = await getPendingSales();
    updateStatus({ pendingCount: pendingSales.length });

    if (pendingSales.length === 0) {
      console.log('✅ No hay ventas pendientes de sincronizar');
      return { success: 0, failed: 0 };
    }

    console.log(`🔄 Sincronizando ${pendingSales.length} ventas pendientes...`);

    for (const sale of pendingSales) {
      if (sale.sync_attempts >= 5) {
        console.log(`⚠️ Venta ${sale.uuid} ha fallado demasiadas veces, saltando...`);
        failedCount++;
        continue;
      }

      try {
        await syncSingleSale(sale);
        successCount++;
        updateStatus({ pendingCount: currentStatus.pendingCount - 1 });
      } catch (error) {
        failedCount++;
        const errorMessage = error instanceof Error ? error.message : 'Error desconocido';
        await markSaleSyncFailed(sale.uuid, errorMessage);
        updateStatus({ lastError: errorMessage });
      }

      await new Promise(resolve => setTimeout(resolve, 100));
    }

    updateStatus({ 
      lastSyncTime: new Date().toISOString(),
      lastError: failedCount > 0 ? `${failedCount} ventas fallaron` : null
    });

    console.log(`✅ Sincronización completada: ${successCount} exitosas, ${failedCount} fallidas`);

  } finally {
    isSyncing = false;
    updateStatus({ isSyncing: false });
  }

  return { success: successCount, failed: failedCount };
};

const syncSingleSale = async (sale: OfflineSale): Promise<void> => {
  console.log(`🔄 Sincronizando venta ${sale.uuid}...`);

  await db.syncLogs.add({
    sale_uuid: sale.uuid,
    action: 'syncing',
    message: 'Iniciando sincronización...',
    timestamp: new Date().toISOString()
  });

  // Check if sale already exists (use maybeSingle to avoid 406 error)
  const { data: existingSale, error: checkError } = await supabase
    .from('sales')
    .select('id')
    .eq('id', sale.uuid)
    .maybeSingle();

  if (checkError) {
    console.warn(`⚠️ Error verificando venta existente: ${checkError.message}`);
  }

  if (existingSale) {
    console.log(`⚠️ Venta ${sale.uuid} ya existe en el servidor`);
    await markSaleAsSynced(sale.uuid);
    return;
  }

  console.log('📤 Llamando RPC sync_offline_sale...');
  
  const { data: rpcResult, error: rpcError } = await supabase.rpc('sync_offline_sale', {
    sale_data: {
      id: sale.uuid,
      client_id: sale.client_id,
      client_name: sale.client_name,
      user_id: sale.user_id,
      user_name: sale.user_name,
      total: sale.total,
      payment_method: sale.payment_method,
      payment_reference: sale.payment_reference,
      status: sale.status,
      created_at: sale.created_at,
      anticipo_id: sale.anticipo_id,
      anticipo_amount: sale.anticipo_amount,
      cash_amount: sale.cash_amount
    },
    sale_items: sale.items.map(item => ({
      product_id: item.product_id,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total: item.total,
      warehouse_id: item.warehouse_id
    })),
    warehouse_dist: sale.warehouse_distribution
  });

  console.log('📥 Resultado RPC:', rpcResult, 'Error:', rpcError);

  if (rpcError) {
    console.error('❌ Error RPC:', rpcError);
    if (rpcError.code === '23505') {
      console.log(`⚠️ Venta ${sale.uuid} ya existe (constraint violation)`);
      await markSaleAsSynced(sale.uuid);
      return;
    }
    // Check if RPC function doesn't exist
    if (rpcError.message?.includes('function') && rpcError.message?.includes('does not exist')) {
      throw new Error('La función sync_offline_sale no existe en Supabase. Ejecuta el SQL del archivo sql/sync_offline_sale_rpc.sql');
    }
    throw new Error(rpcError.message);
  }

  // Verify RPC result indicates success
  if (rpcResult && typeof rpcResult === 'object') {
    const result = rpcResult as { success?: boolean; message?: string; error_code?: string };
    if (result.success === false) {
      console.error('❌ RPC retornó error:', result.message);
      throw new Error(result.message || 'Error desconocido en sincronización');
    }
    console.log('✅ RPC ejecutado correctamente:', result.message);
  }

  await markSaleAsSynced(sale.uuid);
  console.log(`✅ Venta ${sale.uuid} sincronizada exitosamente`);

  // Update the cash register totals for this offline sale.
  // The RPC creates the sale record but never touches cash_registers, so
  // total_sales (and total_cash/card/transfer) must be updated here so the
  // pre-corte shows the correct amounts.
  if (sale.user_id) {
    try {
      const { data: register } = await supabase
        .from('cash_registers')
        .select('id, total_sales, total_cash, total_card, total_transfer')
        .eq('created_by', sale.user_id)
        .lte('opened_at', sale.created_at)
        .or(`closed_at.is.null,closed_at.gte.${sale.created_at}`)
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (register) {
        const updatePayload: Record<string, number> = {
          total_sales: (Number(register.total_sales) || 0) + sale.total
        };
        const pm = (sale.payment_method || '').toLowerCase();
        if (pm === 'cash') {
          updatePayload.total_cash = (Number(register.total_cash) || 0) + sale.total;
        } else if (pm === 'card') {
          updatePayload.total_card = (Number(register.total_card) || 0) + sale.total;
        } else if (pm === 'transfer') {
          updatePayload.total_transfer = (Number(register.total_transfer) || 0) + sale.total;
        }
        // 'credit', 'cheque', 'mixed', 'vales', 'anticipo' → only total_sales, not total_cash/card/transfer

        const { error: regError } = await supabase
          .from('cash_registers')
          .update(updatePayload)
          .eq('id', register.id);

        if (regError) {
          console.error('❌ Error actualizando cash_register totals:', regError);
        } else {
          console.log(`✅ cash_registers actualizado para venta offline ${sale.uuid}:`, updatePayload);
        }
      } else {
        console.warn(`⚠️ No se encontró caja activa para la venta offline ${sale.uuid} (user: ${sale.user_id}, created_at: ${sale.created_at})`);
      }
    } catch (error) {
      console.error('❌ Error buscando/actualizando cash_register para venta offline:', error);
    }
  }

  // For credit sales, update client balance in Supabase
  if (sale.payment_method === 'credit' && sale.client_id) {
    try {
      console.log(`💳 Actualizando balance del cliente ${sale.client_id} por venta a crédito...`);
      
      // Get current client balance from Supabase
      const { data: clientData, error: clientError } = await supabase
        .from('clients')
        .select('balance')
        .eq('id', sale.client_id)
        .single();

      if (clientError) {
        console.error('❌ Error fetching client balance:', clientError);
      } else if (clientData) {
        const currentBalance = parseFloat(clientData.balance) || 0;
        const newBalance = currentBalance + sale.total;

        // Update client balance in Supabase
        const { error: updateError } = await supabase
          .from('clients')
          .update({ balance: newBalance })
          .eq('id', sale.client_id);

        if (updateError) {
          console.error('❌ Error updating client balance:', updateError);
        } else {
          console.log(`✅ Balance del cliente actualizado: ${currentBalance} -> ${newBalance}`);
          
          // Also update the client balance in IndexedDB
          await updateOfflineClientBalanceFromSync(sale.client_id, newBalance);
        }
      }
    } catch (error) {
      console.error('❌ Error processing credit sale balance update:', error);
    }
  }
};

// Update offline client balance after sync (to keep IndexedDB in sync with Supabase)
const updateOfflineClientBalanceFromSync = async (clientId: string, newBalance: number): Promise<void> => {
  try {
    const existingClient = await db.clients.get(clientId);
    if (existingClient) {
      await db.clients.update(clientId, { balance: newBalance });
      console.log(`📴 Balance del cliente actualizado en IndexedDB: ${newBalance}`);
    }
  } catch (error) {
    console.error('❌ Error updating offline client balance:', error);
  }
};

export const setupOnlineListener = (): (() => void) => {
  const handleOnline = () => {
    console.log('🌐 Conexión restaurada - iniciando sincronización...');
    setTimeout(() => {
      syncPendingSales();
    }, 1000);
  };

  const handleOffline = () => {
    console.log('📴 Conexión perdida - modo offline activado');
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  if (navigator.onLine) {
    syncPendingSales();
  }

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
};

export const isOnline = (): boolean => navigator.onLine;

// Sync clients from Supabase to IndexedDB for offline credit sales
export const syncClientsToOffline = async (): Promise<number> => {
  if (!navigator.onLine) {
    console.log('📴 Sin conexión - no se pueden sincronizar clientes');
    return 0;
  }

  try {
    console.log('🔄 Sincronizando clientes para modo offline...');
    
    const { data: clients, error } = await supabase
      .from('clients')
      .select('id, name, credit_limit, balance, default_price_level')
      .order('name');

    if (error) {
      console.error('❌ Error fetching clients:', error);
      return 0;
    }

    if (clients && clients.length > 0) {
      const offlineClients: OfflineClient[] = clients.map(client => ({
        id: client.id,
        name: client.name || '',
        credit_limit: parseFloat(client.credit_limit) || 0,
        balance: parseFloat(client.balance) || 0,
        default_price_level: client.default_price_level || 1
      }));

      await saveOfflineClients(offlineClients);
      console.log(`✅ ${offlineClients.length} clientes sincronizados para modo offline`);
      return offlineClients.length;
    }

    return 0;
  } catch (error) {
    console.error('❌ Error sincronizando clientes:', error);
    return 0;
  }
};
