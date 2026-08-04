import Dexie, { Table } from 'dexie';

export interface OfflineClient {
  id: string;
  name: string;
  credit_limit: number;
  balance: number;
  default_price_level: number;
}

export interface OfflineSaleItem {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  total: number;
  warehouse_id?: string;
  warehouse_name?: string;
}

export interface OfflineSale {
  local_id?: number;
  uuid: string;
  client_id: string | null;
  client_name: string;
  user_id: string | null;
  user_name: string;
  total: number;
  payment_method: string;
  payment_reference?: string;
  status: string;
  items: OfflineSaleItem[];
  warehouse_distribution: Record<string, Array<{ warehouse_id: string; warehouse_name: string; quantity: number }>>;
  created_at: string;
  device_id: string;
  synced: number; // 0 = not synced, 1 = synced (IndexedDB doesn't support boolean indexes)
  sync_attempts: number;
  last_error?: string;
  anticipo_id?: string;
  anticipo_amount?: number;
  cash_amount?: number;
  is_credit?: boolean;
  new_client_balance?: number;
}

export interface OfflineSession {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  user_role: string;
  access_token: string;
  refresh_token: string;
  expires_at: number;
  created_at: string;
}

export interface SyncLog {
  id?: number;
  sale_uuid: string;
  action: 'queued' | 'syncing' | 'synced' | 'failed';
  message: string;
  timestamp: string;
}

class DuranPOSDatabase extends Dexie {
  sales!: Table<OfflineSale, number>;
  sessions!: Table<OfflineSession, string>;
  syncLogs!: Table<SyncLog, number>;
  clients!: Table<OfflineClient, string>;

  constructor() {
    super('duranPOS');
    
    this.version(1).stores({
      sales: '++local_id, uuid, synced, created_at, device_id',
      sessions: 'id, user_id, expires_at',
      syncLogs: '++id, sale_uuid, action, timestamp'
    });

    this.version(2).stores({
      sales: '++local_id, uuid, synced, created_at, device_id',
      sessions: 'id, user_id, expires_at',
      syncLogs: '++id, sale_uuid, action, timestamp',
      clients: 'id, name'
    });
  }
}

export const db = new DuranPOSDatabase();

const getDeviceId = (): string => {
  let deviceId = localStorage.getItem('duran_device_id');
  if (!deviceId) {
    deviceId = `device_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    localStorage.setItem('duran_device_id', deviceId);
  }
  return deviceId;
};

export const queueOfflineSale = async (sale: Omit<OfflineSale, 'local_id' | 'device_id' | 'synced' | 'sync_attempts'>): Promise<number> => {
  const deviceId = getDeviceId();
  
  const offlineSale: OfflineSale = {
    ...sale,
    device_id: deviceId,
    synced: 0, // 0 = not synced
    sync_attempts: 0
  };
  
  const localId = await db.sales.add(offlineSale);
  
  await db.syncLogs.add({
    sale_uuid: sale.uuid,
    action: 'queued',
    message: `Venta guardada offline: $${sale.total.toFixed(2)} - ${sale.client_name}`,
    timestamp: new Date().toISOString()
  });
  
  console.log('📦 Venta guardada offline:', { localId, uuid: sale.uuid, total: sale.total });
  
  return localId;
};

export const getPendingSales = async (): Promise<OfflineSale[]> => {
  return await db.sales.where('synced').equals(0).toArray();
};

export const markSaleAsSynced = async (uuid: string): Promise<void> => {
  await db.sales.where('uuid').equals(uuid).modify({ synced: 1 }); // 1 = synced
  
  await db.syncLogs.add({
    sale_uuid: uuid,
    action: 'synced',
    message: 'Venta sincronizada exitosamente',
    timestamp: new Date().toISOString()
  });
  
  console.log('✅ Venta sincronizada:', uuid);
};

export const resetSyncAttempts = async (): Promise<void> => {
  const pendingSales = await db.sales.where('synced').equals(0).toArray();
  for (const sale of pendingSales) {
    await db.sales.where('uuid').equals(sale.uuid).modify({ sync_attempts: 0, last_error: null });
  }
};

export const markSaleSyncFailed = async (uuid: string, error: string): Promise<void> => {
  const sale = await db.sales.where('uuid').equals(uuid).first();
  if (sale) {
    await db.sales.where('uuid').equals(uuid).modify({
      sync_attempts: (sale.sync_attempts || 0) + 1,
      last_error: error
    });
  }
  
  await db.syncLogs.add({
    sale_uuid: uuid,
    action: 'failed',
    message: `Error de sincronización: ${error}`,
    timestamp: new Date().toISOString()
  });
  
  console.error('❌ Error sincronizando venta:', uuid, error);
};

export const getSyncLogs = async (limit: number = 50): Promise<SyncLog[]> => {
  return await db.syncLogs.orderBy('id').reverse().limit(limit).toArray();
};

export const saveOfflineSession = async (session: OfflineSession): Promise<void> => {
  await db.sessions.put(session);
  console.log('💾 Sesión guardada offline:', session.user_email);
};

export const getOfflineSession = async (): Promise<OfflineSession | undefined> => {
  const sessions = await db.sessions.toArray();
  if (sessions.length === 0) return undefined;
  
  const session = sessions[0];
  
  if (session.expires_at < Date.now()) {
    console.log('⏰ Sesión offline expirada');
    return undefined;
  }
  
  return session;
};

export const clearOfflineSession = async (): Promise<void> => {
  await db.sessions.clear();
  console.log('🗑️ Sesión offline eliminada');
};

export const getPendingSalesCount = async (): Promise<number> => {
  return await db.sales.where('synced').equals(0).count();
};

export const clearSyncedSales = async (): Promise<void> => {
  await db.sales.where('synced').equals(1).delete();
  console.log('🗑️ Ventas sincronizadas eliminadas de IndexedDB');
};

export const clearFailedSales = async (): Promise<number> => {
  const failedSales = await db.sales.where('sync_attempts').above(0).toArray();
  const count = failedSales.length;
  if (count > 0) {
    await db.sales.where('sync_attempts').above(0).delete();
    console.log(`🗑️ ${count} ventas fallidas eliminadas de IndexedDB`);
  }
  return count;
};

export const clearAllOfflineData = async (): Promise<void> => {
  await db.sales.clear();
  await db.syncLogs.clear();
  console.log('🗑️ Todos los datos offline eliminados');
};

export const clearPendingSales = async (): Promise<number> => {
  const pendingSales = await db.sales.where('synced').equals(0).toArray();
  const count = pendingSales.length;
  if (count > 0) {
    await db.sales.where('synced').equals(0).delete();
    console.log(`🗑️ ${count} ventas pendientes eliminadas de IndexedDB`);
  }
  return count;
};

// Client functions for offline credit sales
export const saveOfflineClients = async (clients: OfflineClient[]): Promise<void> => {
  await db.clients.clear();
  await db.clients.bulkPut(clients);
  console.log(`💾 ${clients.length} clientes guardados offline`);
};

export const getOfflineClients = async (): Promise<OfflineClient[]> => {
  return await db.clients.toArray();
};

export const getOfflineClient = async (id: string): Promise<OfflineClient | undefined> => {
  return await db.clients.get(id);
};

export const updateOfflineClientBalance = async (clientId: string, newBalance: number): Promise<void> => {
  await db.clients.update(clientId, { balance: newBalance });
  console.log(`📝 Balance del cliente ${clientId} actualizado a ${newBalance}`);
};

export const getOfflineClientsCount = async (): Promise<number> => {
  return await db.clients.count();
};
