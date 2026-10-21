export const ORDER_LOCK_TTL = 2 * 60 * 1000;
// Unique per loaded POS document, including separate browser tabs with the same user.
export const orderLockSessionId = `pos-${crypto.randomUUID()}`;

export interface LockOwner {
  userId: string;
  userName: string;
  sessionId: string;
}

export type LockResult =
  | { acquired: true }
  | { acquired: false; reason: 'busy' | 'error'; message: string };

export async function acquireOrderLock(db: any, orderId: string, owner: LockOwner): Promise<LockResult> {
  try {
    const { data: existing, error: readError } = await db.from('order_locks')
      .select('*').eq('order_id', orderId).maybeSingle();
    if (readError) throw readError;
    const now = new Date().toISOString();
    if (existing) {
      if (existing.user_id === owner.userId && existing.session_id === owner.sessionId) {
        const renewed = await renewOrderLock(db, orderId, owner);
        if (renewed) return { acquired: true };
        return { acquired: false, reason: 'busy', message: 'El bloqueo cambió. Intenta abrir el pedido nuevamente.' };
      }
      if (new Date(existing.expires_at).getTime() > Date.now()) {
        return { acquired: false, reason: 'busy', message: `Este pedido está abierto por ${existing.user_name || 'otra caja'}. Debe cerrarlo o guardarlo antes de abrirlo aquí.` };
      }
      // Compare-and-delete: never remove a lease another caja has just renewed.
      const { error: deleteError } = await db.from('order_locks').delete()
        .eq('id', existing.id).eq('session_id', existing.session_id)
        .lte('expires_at', now);
      if (deleteError) throw deleteError;
    }
    // The unique order_id index decides the winner of simultaneous attempts.
    const { error } = await db.from('order_locks').insert({
      order_id: orderId, user_id: owner.userId, user_name: owner.userName,
      session_id: owner.sessionId,
      expires_at: new Date(Date.now() + ORDER_LOCK_TTL).toISOString()
    });
    if (error?.code === '23505') {
      return { acquired: false, reason: 'busy', message: 'Otra caja tiene el pedido abierto. Ciérralo allá antes de abrirlo aquí.' };
    }
    if (error) throw error;
    return { acquired: true };
  } catch (error) {
    console.error('No se pudo reservar el pedido:', error);
    return { acquired: false, reason: 'error', message: 'No se pudo verificar el bloqueo del pedido en el servidor. Revisa la conexión o los permisos; el pedido no se abrió para evitar una edición simultánea.' };
  }
}

export async function renewOrderLock(db: any, orderId: string, owner: LockOwner): Promise<boolean> {
  const { data, error } = await db.from('order_locks')
    .update({ expires_at: new Date(Date.now() + ORDER_LOCK_TTL).toISOString() })
    .eq('order_id', orderId).eq('user_id', owner.userId).eq('session_id', owner.sessionId)
    .select('id').maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function releaseOrderLock(db: any, orderId: string, owner: LockOwner): Promise<void> {
  const { error } = await db.from('order_locks').delete()
    .eq('order_id', orderId).eq('user_id', owner.userId).eq('session_id', owner.sessionId);
  if (error) throw error;
}
