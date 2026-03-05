import { useState, useEffect } from 'react';
import { X, Edit, AlertTriangle, Minus, Plus, Save, Trash2, Shield } from 'lucide-react';
import { POSOrder, POSOrderItem } from '../../types/pos';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

interface POSEditSaleModalProps {
  order: POSOrder;
  onClose: () => void;
  onSaleUpdated: () => void;
  cashRegisterId?: string;
}

interface EditableItem extends POSOrderItem {
  originalQuantity: number;
  isDeleted: boolean;
}

export function POSEditSaleModal({ order, onClose, onSaleUpdated, cashRegisterId }: POSEditSaleModalProps) {
  const { user, hasPermission } = useAuth();
  const [items, setItems] = useState<EditableItem[]>([]);
  const [showNoPermissionModal, setShowNoPermissionModal] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [observations, setObservations] = useState(order.observations || '');

  useEffect(() => {
    const editableItems: EditableItem[] = order.items.map(item => ({
      ...item,
      originalQuantity: item.quantity,
      isDeleted: false
    }));
    setItems(editableItems);

    const isAdmin = user?.role === 'Admin';
    const hasCancelPermission = hasPermission('permiso_cancelar' as any);
    
    if (isAdmin || hasCancelPermission) {
      setIsAuthorized(true);
    } else {
      setShowNoPermissionModal(true);
    }
  }, [order, hasPermission, user]);

  const handleQuantityChange = (itemId: string, newQuantity: number) => {
    if (newQuantity < 0) return;
    
    setItems(prevItems => 
      prevItems.map(item => 
        item.id === itemId 
          ? { 
              ...item, 
              quantity: newQuantity,
              total: newQuantity * item.unit_price,
              isDeleted: newQuantity === 0
            }
          : item
      )
    );
  };

  const handleDeleteItem = (itemId: string) => {
    setItems(prevItems => 
      prevItems.map(item => 
        item.id === itemId 
          ? { ...item, quantity: 0, total: 0, isDeleted: true }
          : item
      )
    );
  };

  const handleRestoreItem = (itemId: string) => {
    setItems(prevItems => 
      prevItems.map(item => 
        item.id === itemId 
          ? { 
              ...item, 
              quantity: item.originalQuantity,
              total: item.originalQuantity * item.unit_price,
              isDeleted: false
            }
          : item
      )
    );
  };

  const calculateNewTotal = () => {
    return items.reduce((sum, item) => sum + item.total, 0);
  };

  const getQuantityDiff = (item: EditableItem) => {
    return item.quantity - item.originalQuantity;
  };

  const hasChanges = () => {
    const hasQuantityChanges = items.some(item => item.quantity !== item.originalQuantity);
    const hasObservationChanges = observations !== (order.observations || '');
    return hasQuantityChanges || hasObservationChanges;
  };

  const hasQuantityChanges = () => {
    return items.some(item => item.quantity !== item.originalQuantity);
  };

  const handleSave = async () => {
    if (!hasChanges()) {
      alert('No hay cambios que guardar');
      return;
    }

    setSaving(true);
    
    try {
      if (hasQuantityChanges()) {
        for (const item of items) {
          const quantityDiff = getQuantityDiff(item);
          
          if (quantityDiff !== 0 || item.isDeleted) {
            const { data: product, error: productError } = await supabase
              .from('products')
              .select('stock, name')
              .eq('id', item.product_id)
              .single();

            if (productError || !product) {
              throw new Error(`Producto ${item.product_name} no encontrado`);
            }

            if (quantityDiff > 0 && product.stock < quantityDiff) {
              throw new Error(`Stock insuficiente para ${item.product_name}. Disponible: ${product.stock}`);
            }
          }
        }

        for (const item of items) {
        const quantityDiff = getQuantityDiff(item);
        
        if (item.isDeleted) {
          const { data: product } = await supabase
            .from('products')
            .select('stock')
            .eq('id', item.product_id)
            .single();
          
          if (product) {
            const newStock = product.stock + item.originalQuantity;
            const { error: stockErr } = await supabase
              .from('products')
              .update({ stock: newStock })
              .eq('id', item.product_id);
            
            if (stockErr) throw new Error(`Error actualizando stock de ${item.product_name}`);

            await supabase.from('inventory_movements').insert({
              product_id: item.product_id,
              product_name: item.product_name,
              type: 'entrada',
              quantity: item.originalQuantity,
              date: new Date().toISOString().split('T')[0],
              reference: `EDICION-VENTA-${order.id.slice(-6)}-ELIMINADO`,
              user_name: user?.name || 'Sistema',
              created_by: user?.id
            });
          }

          const { error: delErr } = await supabase
            .from('sale_items')
            .delete()
            .eq('id', item.id);
          
          if (delErr) throw new Error(`Error eliminando item ${item.product_name}`);
          
        } else if (quantityDiff !== 0) {
          const { data: product } = await supabase
            .from('products')
            .select('stock')
            .eq('id', item.product_id)
            .single();
          
          if (product) {
            const newStock = quantityDiff > 0 
              ? product.stock - quantityDiff 
              : product.stock + Math.abs(quantityDiff);
            
            const { error: stockErr } = await supabase
              .from('products')
              .update({ stock: newStock })
              .eq('id', item.product_id);
            
            if (stockErr) throw new Error(`Error actualizando stock de ${item.product_name}`);

            await supabase.from('inventory_movements').insert({
              product_id: item.product_id,
              product_name: item.product_name,
              type: quantityDiff > 0 ? 'salida' : 'entrada',
              quantity: Math.abs(quantityDiff),
              date: new Date().toISOString().split('T')[0],
              reference: `EDICION-VENTA-${order.id.slice(-6)}`,
              user_name: user?.name || 'Sistema',
              created_by: user?.id
            });
          }

          const { error: updateErr } = await supabase
            .from('sale_items')
            .update({
              quantity: item.quantity,
              total: item.total
            })
            .eq('id', item.id);
          
          if (updateErr) throw new Error(`Error actualizando item ${item.product_name}`);
        }
        }
      }

      const newTotal = calculateNewTotal();

      // Archive original sale to deleted_sales before editing
      const { data: originalSale } = await supabase
        .from('sales')
        .select('*')
        .eq('id', order.id)
        .single();
      if (originalSale) {
        // Fetch payments to get actual payment_method (sales.payment_method is often NULL in POS)
        const { data: origPayments } = await supabase
          .from('payments')
          .select('amount, payment_method')
          .eq('sale_id', order.id);
        const origPmTotals: Record<string, number> = {};
        for (const p of origPayments || []) {
          const m = (p as any).payment_method || 'unknown';
          origPmTotals[m] = (origPmTotals[m] || 0) + Number((p as any).amount || 0);
        }
        const derivedOrigPM = Object.keys(origPmTotals).length > 0
          ? Object.entries(origPmTotals).sort((a, b) => b[1] - a[1])[0][0]
          : (originalSale.payment_method || null);

        await supabase.from('deleted_sales').insert({
          original_sale_id: originalSale.id,
          client_id: originalSale.client_id || null,
          client_name: originalSale.client_name || '',
          date: originalSale.date || null,
          total: originalSale.total || 0,
          subtotal: originalSale.subtotal || 0,
          discount_total: originalSale.discount_total || 0,
          amount_paid: originalSale.amount_paid || 0,
          remaining_balance: originalSale.remaining_balance || 0,
          amount_for_total: originalSale.amount_for_total || null,
          status: originalSale.status || '',
          payment_method: derivedOrigPM,
          is_credit: originalSale.is_credit || false,
          is_invoice: originalSale.is_invoice || false,
          is_quote: originalSale.is_quote || false,
          is_external: originalSale.is_external || false,
          observations: originalSale.observations || '',
          driver: originalSale.driver || '',
          seller: originalSale.seller || '',
          route: originalSale.route || '',
          created_by: originalSale.created_by || null,
          created_at: originalSale.created_at || null,
          updated_at: originalSale.updated_at || null,
          deleted_at: new Date().toISOString(),
          deleted_by: user?.id || null,
          deletion_type: 'edited',
          caja_id: cashRegisterId || null
        });
      }

      const { error: saleErr } = await supabase
        .from('sales')
        .update({
          total: newTotal,
          observations: observations
        })
        .eq('id', order.id);
      
      if (saleErr) throw new Error('Error actualizando total de venta');

      // Recompute cash register totals after edit
      if (order.created_by) {
        const { data: cashReg } = await supabase
          .from('cash_registers')
          .select('id, opened_at, opening_amount, users!cash_registers_user_id_fkey(name)')
          .eq('user_id', order.created_by)
          .eq('status', 'open')
          .maybeSingle();

        if (cashReg) {
          // Recompute total_sales from all current sales in this session
          const { data: salesData } = await supabase
            .from('sales')
            .select('id, total')
            .eq('created_by', order.created_by)
            .gte('created_at', cashReg.opened_at);

          const recomputedTotal = (salesData || []).reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          const sessionIds = (salesData || []).map(s => s.id);

          // Recompute payment totals by method
          let newTotalCash = 0, newTotalCard = 0, newTotalTransfer = 0;
          if (sessionIds.length > 0) {
            const { data: paysData } = await supabase
              .from('payments')
              .select('amount, payment_method')
              .in('sale_id', sessionIds);
            for (const p of paysData || []) {
              const amt = Number(p.amount) || 0;
              if (p.payment_method === 'cash') newTotalCash += amt;
              else if (p.payment_method === 'card') newTotalCard += amt;
              else if (p.payment_method === 'transfer') newTotalTransfer += amt;
            }
          }

          // Recompute expected_cash
          const gastosTipos = ['gasto', 'deposito_bancario', 'pago_proveedor', 'prestamo', 'otros', 'traspaso_caja'];
          const userName = (cashReg.users as any)?.name || '';
          const [{ data: abonosData }, { data: gastosData }] = await Promise.all([
            supabase.from('cash_movements').select('monto').eq('cargo', 'Abono a Crédito').eq('tipo', 'ingreso').gte('created_at', cashReg.opened_at),
            supabase.from('cash_movements').select('monto').in('tipo', gastosTipos).eq('usuario', userName).gte('created_at', cashReg.opened_at)
          ]);
          const totalAbonosCredito = (abonosData || []).reduce((sum, a) => sum + Math.abs(Number(a.monto) || 0), 0);
          const totalGastos = (gastosData || []).reduce((sum, g) => sum + Math.abs(Number(g.monto) || 0), 0);
          const newExpectedCash = (cashReg.opening_amount || 0) + newTotalCash + totalAbonosCredito - totalGastos;

          await supabase
            .from('cash_registers')
            .update({
              total_sales: recomputedTotal,
              total_cash: newTotalCash,
              total_card: newTotalCard,
              total_transfer: newTotalTransfer,
              expected_cash: newExpectedCash
            })
            .eq('id', cashReg.id);

          console.log(`✅ Cash register recomputed after edit — sales: ${recomputedTotal}, cash: ${newTotalCash}, expected: ${newExpectedCash}`);
        }
      }

      window.dispatchEvent(new CustomEvent('posDataUpdate'));
      if (window.triggerSync) {
        window.triggerSync();
      }

      alert('Venta actualizada exitosamente');
      onSaleUpdated();
      onClose();
    } catch (err) {
      console.error('Error updating sale:', err);
      alert('Error al actualizar la venta: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    } finally {
      setSaving(false);
    }
  };

  if (showNoPermissionModal) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
        <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full mx-4 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center">
              <Shield className="text-red-500 mr-2" size={24} />
              <h3 className="text-lg font-bold text-gray-900">Acceso Restringido</h3>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X size={20} />
            </button>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
            <p className="text-red-700 text-sm">
              No tienes permiso para editar ventas pagadas. Contacta al administrador para solicitar el permiso de cancelación/edición.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-full px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700"
          >
            Entendido
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return null;
  }

  const newTotal = calculateNewTotal();
  const totalDiff = newTotal - order.total;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50 p-2">
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[95vh] overflow-hidden flex flex-col">
        <div className="bg-gradient-to-r from-orange-500 to-red-500 p-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Edit className="text-white" size={24} />
            <div>
              <h2 className="text-white font-bold text-lg">Editar Venta</h2>
              <p className="text-orange-100 text-sm">#{order.id.slice(-6).toUpperCase()} - {order.client_name}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-white hover:bg-white/20 rounded-full p-1">
            <X size={20} />
          </button>
        </div>

        <div className="bg-yellow-50 border-b border-yellow-200 p-3 flex items-center">
          <AlertTriangle className="text-yellow-600 mr-2" size={20} />
          <span className="text-yellow-800 text-sm font-medium">
            Los cambios en cantidad ajustarán el inventario automáticamente
          </span>
        </div>

        <div className="flex-1 overflow-auto p-4">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 sticky top-0">
              <tr>
                <th className="text-left p-3 font-semibold text-gray-700">Producto</th>
                <th className="text-center p-3 font-semibold text-gray-700">Cantidad Original</th>
                <th className="text-center p-3 font-semibold text-gray-700">Nueva Cantidad</th>
                <th className="text-right p-3 font-semibold text-gray-700">Precio Unit.</th>
                <th className="text-right p-3 font-semibold text-gray-700">Total</th>
                <th className="text-center p-3 font-semibold text-gray-700">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const diff = getQuantityDiff(item);
                return (
                  <tr 
                    key={item.id} 
                    className={`border-b ${item.isDeleted ? 'bg-red-50 opacity-60' : index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}`}
                  >
                    <td className="p-3">
                      <div className={item.isDeleted ? 'line-through text-gray-400' : ''}>
                        <div className="font-medium text-gray-900">{item.product_name}</div>
                        <div className="text-xs text-gray-500">{item.product_code}</div>
                      </div>
                    </td>
                    <td className="p-3 text-center font-mono text-gray-600">
                      {item.originalQuantity}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-center space-x-2">
                        <button
                          onClick={() => handleQuantityChange(item.id, item.quantity - 1)}
                          disabled={item.isDeleted}
                          className="w-8 h-8 bg-gray-200 hover:bg-gray-300 rounded-full flex items-center justify-center disabled:opacity-50"
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => handleQuantityChange(item.id, parseFloat(e.target.value) || 0)}
                          disabled={item.isDeleted}
                          className="w-20 text-center border border-gray-300 rounded-lg py-1 font-mono disabled:opacity-50"
                          min="0"
                        />
                        <button
                          onClick={() => handleQuantityChange(item.id, item.quantity + 1)}
                          disabled={item.isDeleted}
                          className="w-8 h-8 bg-gray-200 hover:bg-gray-300 rounded-full flex items-center justify-center disabled:opacity-50"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      {diff !== 0 && !item.isDeleted && (
                        <div className={`text-xs text-center mt-1 ${diff > 0 ? 'text-red-600' : 'text-green-600'}`}>
                          {diff > 0 ? `+${diff}` : diff} unidades
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right font-mono text-gray-600">
                      ${item.unit_price.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-green-600">
                      ${item.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="p-3 text-center">
                      {item.isDeleted ? (
                        <button
                          onClick={() => handleRestoreItem(item.id)}
                          className="text-green-600 hover:text-green-800 text-xs font-medium"
                        >
                          Restaurar
                        </button>
                      ) : (
                        <button
                          onClick={() => handleDeleteItem(item.id)}
                          className="text-red-500 hover:text-red-700"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">Observaciones</label>
            <textarea
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
              rows={2}
              placeholder="Notas sobre la edición..."
            />
          </div>
        </div>

        <div className="border-t border-gray-200 p-4 bg-gray-50">
          <div className="flex items-center justify-between mb-4">
            <div className="text-sm text-gray-600">
              <span className="font-medium">Total Original:</span> ${order.total.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-gray-900">
                ${newTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}
              </div>
              {totalDiff !== 0 && (
                <div className={`text-sm ${totalDiff > 0 ? 'text-red-600' : 'text-green-600'}`}>
                  {totalDiff > 0 ? '+' : ''}{totalDiff.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}
                </div>
              )}
            </div>
          </div>

          <div className="flex space-x-3">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-100 font-medium"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              disabled={saving || !hasChanges()}
              className="flex-1 px-4 py-3 bg-gradient-to-r from-orange-500 to-red-500 text-white rounded-lg hover:from-orange-600 hover:to-red-600 disabled:opacity-50 disabled:cursor-not-allowed font-medium flex items-center justify-center"
            >
              {saving ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                  Guardando...
                </>
              ) : (
                <>
                  <Save className="mr-2" size={18} />
                  Guardar Cambios
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
