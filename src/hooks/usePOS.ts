import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { POSProduct, POSOrder, POSOrderItem, CashRegister, POSClient } from '../types/pos';
import { useAuth } from '../context/AuthContext';
import { queueOfflineSale, OfflineSaleItem } from '../db/indexeddb';
import { v4 as uuidv4 } from 'uuid';

export function usePOS() {
  const { user } = useAuth();
  const [products, setProducts] = useState<POSProduct[]>([]);
  const [clients, setClients] = useState<POSClient[]>([]);
  const [currentOrder, setCurrentOrder] = useState<POSOrder | null>(null);
  const [orders, setOrders] = useState<POSOrder[]>([]);
  const [cashRegister, setCashRegister] = useState<CashRegister | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [productPriceOverrides, setProductPriceOverrides] = useState<Record<string, { price1?: number; price2?: number; price3?: number; price4?: number; price5?: number }>>({});

  // Check for existing open cash register on component mount
  const checkExistingCashRegister = async () => {
    try {
      const { data, error } = await supabase
        .from('cash_registers')
        .select('*')
        .eq('user_id', user?.id)
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        setCashRegister(data);
      }
    } catch (err) {
      console.error('Error checking existing cash register:', err);
    }
  };

  // Add refresh function to force re-fetch of all data
  const refreshAllData = async () => {
    await Promise.all([fetchProducts(), fetchClients(), fetchOrders()]);
  };

  // Update product prices temporarily
  const updateProductPrices = (productId: string, prices: { price1?: number; price2?: number; price3?: number; price4?: number; price5?: number }) => {
    setProductPriceOverrides(prev => ({
      ...prev,
      [productId]: { ...prev[productId], ...prices }
    }));
  };

  // Get effective price for a product (with overrides)
  const getEffectivePrice = (product: POSProduct, level: 1 | 2 | 3 | 4 | 5): number => {
    const override = productPriceOverrides[product.id];
    if (override && override[`price${level}`] !== undefined) {
      return override[`price${level}`]!;
    }
    return product.prices[`price${level}`];
  };
  // Fetch products with 5 price levels
  const fetchProducts = async () => {
    try {
      const PAGE_SIZE = 1000;
      let allPosRaw: any[] = [];
      let posPage = 0;
      let posHasMore = true;

      while (posHasMore) {
        const from = posPage * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;
        const { data: pageData, error: pageError } = await supabase
          .from('products')
          .select('id, name, code, line, subline, unit, stock, cost, price1, price2, price3, price4, price5, tara, status')
          .eq('status', 'active')
          .order('name')
          .range(from, to);
        if (pageError) throw pageError;
        allPosRaw = allPosRaw.concat(pageData || []);
        posHasMore = (pageData?.length ?? 0) === PAGE_SIZE;
        posPage++;
      }

      const data = allPosRaw;
      const posProducts: POSProduct[] = data.map(product => ({
        id: product.id,
        name: product.name,
        code: product.code,
        line: product.line,
        subline: product.subline,
        unit: product.unit,
        stock: Number(product.stock) || 0,
        cost: product.cost != null ? Number(product.cost) : undefined,
        prices: {
          price1: product.price1 || 0,
          price2: product.price2 || (product.price1 || 0) * 1.1,
          price3: product.price3 || (product.price1 || 0) * 1.2,
          price4: product.price4 || (product.price1 || 0) * 1.3,
          price5: product.price5 || (product.price1 || 0) * 1.4,
        },
        status: product.status,
        tara: product.tara || false
      }));

      setProducts(posProducts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching products');
    }
  };

  // Fetch clients
  const fetchClients = async () => {
    try {
      console.log('Fetching clients for POS...');
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('name');

      if (error) throw error;
      
      console.log('Raw client data from database:', data);

      const posClients: POSClient[] = data.map(client => ({
        id: client.id,
        name: client.name,
        rfc: client.rfc,
        credit_limit: Number(client.credit_limit) || 0,
        balance: Number(client.balance) || 0,
        default_price_level: client.default_price_level || 1,
        zone: client.zone,
        address: client.address || '',
        email: client.email || ''
      }));

      console.log('Formatted POS clients:', posClients);
      setClients(posClients);
    } catch (err) {
      console.error('Error in fetchClients:', err);
      setError(err instanceof Error ? err.message : 'Error fetching clients');
    }
  };

  // Initialize new order
  const initializeOrder = (clientName: string = 'Cliente General', clientId: string | null = null): POSOrder => {
    const newOrder: POSOrder = {
      id: `temp-${Date.now()}`,
      client_id: clientId,
      client_name: clientName,
      date: new Date().toISOString().split('T')[0],
      items: [],
      subtotal: 0,
      discount_total: 0,
      total: 0,
      status: 'draft',
      is_credit: false,
      is_invoice: false,
      is_quote: false,
      is_external: false,
      observations: '',
      driver: '',
      seller: '',
      route: '',
      created_by: user?.id || '',
      created_at: new Date().toISOString()
    };
    return newOrder;
  };

  // Add item to current order
  const addItemToOrder = (order: POSOrder, product: POSProduct, quantity: number, priceLevel: 1 | 2 | 3 | 4 | 5, customUnitPrice?: number): POSOrder => {
    if (!order) throw new Error('No hay pedido activo');

    // Validate stock
    if (quantity > product.stock) {
      throw new Error(`Stock insuficiente. Disponible: ${product.stock} unidades`);
    }

    const unitPrice = customUnitPrice || getEffectivePrice(product, priceLevel);
    
    // Check if product already exists with same price level
    const existingItemIndex = order.items.findIndex(item => 
      item.product_id === product.id && 
      item.price_level === priceLevel &&
      Math.abs(item.unit_price - unitPrice) < 0.01 // Same price (allowing for small floating point differences)
    );

    let updatedItems: POSOrderItem[];

    if (existingItemIndex >= 0) {
      // Product exists with same price level - combine quantities
      const existingItem = order.items[existingItemIndex];
      const newQuantity = existingItem.quantity + quantity;
      
      // Validate total stock for combined quantity
      if (newQuantity > product.stock) {
        throw new Error(`Stock insuficiente. Disponible: ${product.stock} unidades, solicitado: ${newQuantity}`);
      }
      
      updatedItems = order.items.map((item, index) => 
        index === existingItemIndex 
          ? { 
              ...item, 
              quantity: newQuantity, 
              total: newQuantity * unitPrice 
            }
          : item
      );
    } else {
      // Product doesn't exist or has different price level - create new item
      const newItem: POSOrderItem = {
        id: `item-${Date.now()}-${Math.random()}`,
        product_id: product.id,
        product_name: product.name,
        product_code: product.code,
        quantity,
        price_level: priceLevel,
        unit_price: unitPrice,
        total: quantity * unitPrice
      };
      
      updatedItems = [...order.items, newItem];
    }

    const subtotal = updatedItems.reduce((sum, item) => sum + item.total, 0);
    return {
      ...order,
      items: updatedItems,
      subtotal,
      total: subtotal - order.discount_total
    };
  };

  // Remove item from order
  const removeItemFromOrder = (order: POSOrder, itemId: string): POSOrder => {
    if (!order) throw new Error('No hay pedido activo');

    const updatedItems = order.items.filter(item => item.id !== itemId);
    const subtotal = updatedItems.reduce((sum, item) => sum + item.total, 0);
    return {
      ...order,
      items: updatedItems,
      subtotal,
      total: subtotal - order.discount_total
    };
  };

  // Update item quantity
  const updateItemQuantity = (order: POSOrder, itemId: string, newQuantity: number): POSOrder => {
    if (!order || newQuantity <= 0) throw new Error('Cantidad inválida');

    // Find the item and product to validate stock
    const item = order.items.find(i => i.id === itemId);
    if (item) {
      const product = products.find(p => p.id === item.product_id);
      if (product && newQuantity > product.stock) {
        throw new Error(`Stock insuficiente. Disponible: ${product.stock} unidades`);
      }
    }

    const updatedItems = order.items.map(item => 
      item.id === itemId 
        ? { ...item, quantity: newQuantity, total: newQuantity * item.unit_price }
        : item
    );

    const subtotal = updatedItems.reduce((sum, item) => sum + item.total, 0);
    return {
      ...order,
      items: updatedItems,
      subtotal,
      total: subtotal - order.discount_total
    };
  };

  // Update item price and level
  const updateItemPrice = (order: POSOrder, itemId: string, newPriceLevel: 1 | 2 | 3 | 4 | 5, customPrice?: number): POSOrder => {
    if (!order) throw new Error('No hay pedido activo');

    const updatedItems = order.items.map(item => {
      if (item.id === itemId) {
        const product = products.find(p => p.id === item.product_id);
        if (!product) return item;

        const unitPrice = customPrice !== undefined ? customPrice : getEffectivePrice(product, newPriceLevel);
        const priceChanged = Math.abs(unitPrice - item.unit_price) > 0.001 || newPriceLevel !== item.price_level;
        return {
          ...item,
          price_level: newPriceLevel,
          unit_price: unitPrice,
          total: item.quantity * unitPrice,
          price_edited: Boolean(item.price_edited || priceChanged)
        };
      }
      return item;
    });

    const subtotal = updatedItems.reduce((sum, item) => sum + item.total, 0);
    return {
      ...order,
      items: updatedItems,
      subtotal,
      total: subtotal - order.discount_total
    };
  };

  // Apply discount to order
  function applyDiscount(order: POSOrder, discountAmount: number): POSOrder {
    if (!order) throw new Error('No hay pedido activo');
    
    const updatedOrder = {
      ...order,
      discount_total: discountAmount,
      total: order.subtotal - discountAmount
    };
    
    return updatedOrder;
  }

  // Save order to database
  const saveOrder = async (
    order: POSOrder, 
    stockOverride = false
  ): Promise<POSOrder> => {
    try {
      const isNewOrder = order.id.startsWith('temp-');

      if (isNewOrder) {
        // For new orders, create the sale first to get a real UUID
        const { data: saleData, error: saleError } = await supabase
          .from('sales')
          .insert([{
            client_id: order.client_id,
            client_name: order.client_name,
            date: order.date,
            total: order.total,
            status: order.status === 'draft' ? 'pending' : order.status,
            amount_paid: 0,
            remaining_balance: order.total,
            created_by: user?.id,
            caja_id: cashRegister?.id || null
          }])
          .select()
          .single();

        if (saleError) throw saleError;

        const realOrderId = saleData.id;

        // Create sale items
        const saleItems = order.items.map(item => ({
          sale_id: realOrderId,
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: item.quantity,
          price: item.unit_price,
          total: item.total
        }));

        const { error: itemsError } = await supabase
          .from('sale_items')
          .insert(saleItems);

        if (itemsError) throw itemsError;

        // Note: Stock is not affected when saving, only when payment is confirmed

        return {
          ...order,
          id: realOrderId,
          status: order.status || 'draft'
        };
      } else {
        // For existing orders, update items only
        
        // Update sale items (delete and recreate to handle edits)
        const { error: deleteItemsError } = await supabase
          .from('sale_items')
          .delete()
          .eq('sale_id', order.id);

        if (deleteItemsError) throw deleteItemsError;

        // Recreate sale items with current data
        const saleItems = order.items.map(item => ({
          sale_id: order.id,
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: item.quantity,
          price: item.unit_price,
          total: item.total
        }));

        const { error: itemsError } = await supabase
          .from('sale_items')
          .insert(saleItems);

        if (itemsError) throw itemsError;

        const { error: updateError } = await supabase
          .from('sales')
          .update({
            client_id: order.client_id,
            client_name: order.client_name,
            total: order.total,
            status: order.status === 'draft' ? 'pending' : order.status,
            remaining_balance: order.total // Update remaining balance
          })
          .eq('id', order.id);

        if (updateError) throw updateError;

        // Note: Stock is not affected when saving, only when payment is confirmed
        
        return order;
      }
    } catch (err) {
      console.error('Error in saveOrder:', err);
      throw new Error(err instanceof Error ? err.message : 'Error saving order');
    }
  };

  // Process offline sale - saves to IndexedDB when no connection
  const processOfflineSale = async (
    orderId: string,
    orderItems: POSOrderItem[],
    clientId: string,
    clientName: string,
    total: number,
    paymentMethod: string,
    paymentReference?: string,
    warehouseDistribution?: Record<string, Array<{warehouse_id: string; warehouse_name: string; quantity: number}>>,
    isCredit?: boolean,
    newClientBalance?: number
  ): Promise<{ success: boolean; localId: number; message: string }> => {
    try {
      const saleUuid = uuidv4();
      
      const items: OfflineSaleItem[] = orderItems.map(item => {
        const itemDist = warehouseDistribution?.[item.product_id];
        return {
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total: item.total,
          warehouse_id: itemDist?.[0]?.warehouse_id,
          warehouse_name: itemDist?.[0]?.warehouse_name
        };
      });

      const localId = await queueOfflineSale({
        uuid: saleUuid,
        client_id: clientId,
        client_name: clientName,
        user_id: user?.id || '',
        user_name: user?.name || 'POS User',
        total,
        payment_method: paymentMethod,
        payment_reference: paymentReference,
        status: isCredit ? 'pending' : 'paid',
        items,
        warehouse_distribution: warehouseDistribution || {},
        created_at: new Date().toISOString(),
        is_credit: isCredit,
        new_client_balance: newClientBalance
      });

      console.log('📴 Venta guardada offline:', { localId, uuid: saleUuid, total, isCredit });
      
      return {
        success: true,
        localId,
        message: isCredit 
          ? `Venta a crédito guardada offline. Se sincronizará automáticamente cuando haya conexión.`
          : `Venta guardada offline. Se sincronizará automáticamente cuando haya conexión.`
      };
    } catch (error) {
      console.error('Error guardando venta offline:', error);
      throw new Error('Error al guardar la venta offline');
    }
  };

  // Helper function to update cash register totals by payment method
  const updateCashRegisterTotals = async (paymentMethod: string, amount: number, breakdown?: { cash: number; card: number; transfer: number; credit: number; cheque?: number }, saleTotal?: number) => {
    if (!cashRegister) return;
    
    // Debug: capture stack trace to find duplicate calls
    const stackTrace = new Error().stack;
    console.log('🔍 updateCashRegisterTotals CALLED with:', {
      paymentMethod,
      amount,
      breakdown,
      saleTotal,
      hasBreakdown: !!breakdown,
      callStack: stackTrace?.split('\n').slice(1, 4).join(' <- ')
    });
    
    try {
      console.log('🔍 updateCashRegisterTotals: Fetching current register values...');
      // Fetch current values from database
      const { data: currentRegister, error: fetchError } = await supabase
        .from('cash_registers')
        .select('total_cash, total_card, total_transfer, total_sales')
        .eq('id', cashRegister.id)
        .single();
      
      console.log('🔍 updateCashRegisterTotals: Fetch result:', { currentRegister, fetchError });
      
      if (fetchError || !currentRegister) {
        console.error('Error fetching cash register for update:', fetchError);
        return;
      }

      console.log('🔍 updateCashRegisterTotals: Current values:', {
        total_cash: currentRegister.total_cash,
        total_card: currentRegister.total_card,
        total_transfer: currentRegister.total_transfer,
        total_sales: currentRegister.total_sales
      });

      let cashToAdd = 0;
      let cardToAdd = 0;
      let transferToAdd = 0;

      if (breakdown) {
        // For mixed payments, use the breakdown - ONLY cash goes to cash total
        // Card goes to card total, transfer goes to transfer total
        // Cheque is NOT tracked in cash register (handled separately)
        cashToAdd = breakdown.cash || 0;
        cardToAdd = breakdown.card || 0;
        transferToAdd = breakdown.transfer || 0;
        
        console.log('🔍 Using BREAKDOWN values:', { cashToAdd, cardToAdd, transferToAdd });
      } else {
        // For single payment methods - ONLY when no breakdown provided
        console.log('🔍 No breakdown, using SINGLE METHOD switch for:', paymentMethod);
        switch (paymentMethod) {
          case 'cash':
            cashToAdd = amount;
            break;
          case 'card':
            cardToAdd = amount;
            break;
          case 'transfer':
            transferToAdd = amount;
            break;
          // credit, vales, anticipo, cheque, mixed don't add to cash register totals here
          default:
            console.log('🔍 Method not handled in switch:', paymentMethod, '- nothing will be added');
        }
      }

      const updatePayload: Record<string, number> = {};

      if (cashToAdd > 0) updatePayload.total_cash = (currentRegister.total_cash || 0) + cashToAdd;
      if (cardToAdd > 0) updatePayload.total_card = (currentRegister.total_card || 0) + cardToAdd;
      if (transferToAdd > 0) updatePayload.total_transfer = (currentRegister.total_transfer || 0) + transferToAdd;
      if (saleTotal && saleTotal > 0) {
        updatePayload.total_sales = (currentRegister.total_sales || 0) + saleTotal;
        console.log(`📊 total_sales: ${currentRegister.total_sales || 0} + ${saleTotal} = ${updatePayload.total_sales}`);
      }

      if (Object.keys(updatePayload).length > 0) {
        const { error: updateError } = await supabase
          .from('cash_registers')
          .update(updatePayload)
          .eq('id', cashRegister.id);

        if (updateError) {
          console.error('Error updating cash register totals:', updateError);
        } else {
          console.log(`💰 Cash register updated: +$${cashToAdd} cash, +$${cardToAdd} card, +$${transferToAdd} transfer, total_sales +$${saleTotal || 0}`);
        }
      }
    } catch (err) {
      console.error('Error in updateCashRegisterTotals:', err);
    }
  };

  // Process payment for an order
  const processPayment = async (orderId: string, paymentData: {
    amount: number;
    method: 'cash' | 'card' | 'transfer' | 'credit' | 'vales' | 'mixed' | 'anticipo';
    reference?: string;
    selectedVale?: any;
    selectedAnticipo?: any;
    anticipoAmount?: number;
    anticipoCashAmount?: number;
    anticipoCardAmount?: number;
    anticipoTransferAmount?: number;
    anticipoChequeAmount?: number;
    anticipoCreditAmount?: number;
    anticipoComplementMethod?: 'cash' | 'transfer' | 'mixed';
    stockOverride?: boolean;
    valeAmount?: number;
    totalValesAmount?: number;
    cashAmount?: number;
    transferAmount?: number;
    valeComplementMethod?: 'cash' | 'transfer' | 'mixed';
    warehouseDistribution?: Record<string, Array<{warehouse_id: string; warehouse_name: string; quantity: number}>>;
    breakdown?: {
      cash: number;
      card: number;
      transfer: number;
      credit: number;
    };
    bankAccount?: {
      id: string;
      banco: string;
      last4: string;
      tipo?: string;
      bancoEmisor?: string;
    };
    cashReceived?: number;
    change?: number;
    ticketPaymentText?: string;
  }) => {
    try {
      console.log('🔵 processPayment called with:', {
        orderId,
        method: paymentData.method,
        breakdown: paymentData.breakdown,
        hasBreakdown: !!paymentData.breakdown,
        anticipoCashAmount: paymentData.anticipoCashAmount,
        anticipoTransferAmount: paymentData.anticipoTransferAmount,
        anticipoComplementMethod: paymentData.anticipoComplementMethod,
        selectedAnticipo: paymentData.selectedAnticipo ? 'yes' : 'no'
      });
      
      // Centralized, validated stock deduction helper (guarantees products.stock === sum(stock_almacenes) for ALL payment methods)
      const deductItemsStock = async (
        items: Array<{ product_id: string; product_name: string; quantity: number }>,
        distMap: Record<string, Array<{ warehouse_id: string; warehouse_name: string; quantity: number }>>,
        refPrefix: string,
        saleDate: string
      ) => {
        // Look up BODEGA as default fallback warehouse so stock_almacenes always stays in sync
        let defaultWarehouse: { id: string; nombre: string } | null = null;
        const getDefaultWarehouse = async () => {
          if (defaultWarehouse) return defaultWarehouse;
          const { data: bodega } = await supabase
            .from('almacenes')
            .select('id, nombre')
            .ilike('nombre', 'BODEGA')
            .limit(1)
            .maybeSingle();
          if (bodega) {
            defaultWarehouse = bodega;
            return defaultWarehouse;
          }
          const { data: firstWh } = await supabase
            .from('almacenes')
            .select('id, nombre')
            .eq('activo', true)
            .limit(1)
            .maybeSingle();
          defaultWarehouse = firstWh || null;
          return defaultWarehouse;
        };

        for (const item of items) {
          const itemQty = Number(item.quantity) || 0;
          if (itemQty <= 0) continue;

          const rawDist = distMap?.[item.product_id];
          const distTotal = Array.isArray(rawDist)
            ? rawDist.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0)
            : 0;
          const isValidDist =
            Array.isArray(rawDist) &&
            rawDist.length > 0 &&
            Math.abs(distTotal - itemQty) < 0.01;

          let effectiveDist: Array<{ warehouse_id: string; warehouse_name: string; quantity: number }>;
          if (isValidDist) {
            effectiveDist = rawDist;
          } else {
            const fallbackWh = await getDefaultWarehouse();
            effectiveDist = fallbackWh
              ? [{ warehouse_id: fallbackWh.id, warehouse_name: fallbackWh.nombre, quantity: itemQty }]
              : [];
          }

          if (effectiveDist.length > 0) {
            for (const dist of effectiveDist) {
              const distQty = Number(dist.quantity) || 0;
              if (distQty <= 0) continue;

              await supabase
                .from('inventory_movements')
                .insert({
                  product_id: item.product_id,
                  product_name: item.product_name,
                  type: 'salida',
                  quantity: distQty,
                  date: saleDate,
                  reference: `${refPrefix}-${dist.warehouse_name}`,
                  user_name: user?.name || 'POS User',
                  created_by: user?.id
                });

              const { data: currentStock, error: fetchError } = await supabase
                .from('stock_almacenes')
                .select('stock')
                .eq('almacen_id', dist.warehouse_id)
                .eq('product_id', item.product_id)
                .maybeSingle();

              if (fetchError && fetchError.code !== 'PGRST116') {
                throw fetchError;
              }

              const newWarehouseStock = parseFloat(((Number(currentStock?.stock) || 0) - distQty).toFixed(3));
              if (currentStock) {
                await supabase
                  .from('stock_almacenes')
                  .update({ stock: newWarehouseStock })
                  .eq('almacen_id', dist.warehouse_id)
                  .eq('product_id', item.product_id);
              } else {
                await supabase
                  .from('stock_almacenes')
                  .insert({
                    almacen_id: dist.warehouse_id,
                    product_id: item.product_id,
                    stock: newWarehouseStock
                  });
              }
            }
          } else {
            await supabase
              .from('inventory_movements')
              .insert({
                product_id: item.product_id,
                product_name: item.product_name,
                type: 'salida',
                quantity: itemQty,
                date: saleDate,
                reference: refPrefix,
                user_name: user?.name || 'POS User',
                created_by: user?.id
              });
          }

          const { data: product } = await supabase
            .from('products')
            .select('stock')
            .eq('id', item.product_id)
            .single();

          if (product) {
            const newProductStock = parseFloat(((Number(product.stock) || 0) - itemQty).toFixed(3));
            await supabase
              .from('products')
              .update({ stock: newProductStock })
              .eq('id', item.product_id);
          }
        }
      };

      // Get warehouse distribution from paymentData or localStorage
      const warehouseDistribution = paymentData.warehouseDistribution || 
        JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
      
      console.log('Processing payment with warehouse distribution:', warehouseDistribution);

      // Handle vale payments differently - don't fetch from database if temp order
      let orderData: any;
      const isNewOrder = orderId.startsWith('temp-');
      
      if (paymentData.method === 'vales' && isNewOrder) {
        // For new vale payments, we don't need to fetch from database
        // We'll process inventory directly from the current order context
        console.log('🎫 Processing new vale payment without database lookup');
        
        // Process inventory movements for vale payments on new orders
        // Get the current order items from the component context
        const currentOrderItems = JSON.parse(localStorage.getItem('currentOrderItems') || '[]');
        const warehouseDistribution = paymentData.warehouseDistribution || 
          JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');
        
        console.log('📦 Processing inventory for vale payment with items:', currentOrderItems);
        console.log('📦 Using warehouse distribution:', warehouseDistribution);
        
        // Process inventory movements for each item (validated against item quantities + warehouse sync)
        await deductItemsStock(
          currentOrderItems,
          warehouseDistribution,
          `POS-VALE-${orderId.slice(-6)}`,
          new Date().toISOString().split('T')[0]
        );
        
        // Update vale balance
        const valeAmount = paymentData.valeAmount || Math.min(paymentData.selectedVale.disponible, paymentData.amount);
        // Use explicit check for cashAmount to allow 0 as valid value (when user pays with cheque instead of cash)
        // IMPORTANT: paymentData.cashAmount should already be NET cash (received - change)
        const cashAmount = typeof paymentData.cashAmount === 'number' ? paymentData.cashAmount : Math.max(0, paymentData.amount - valeAmount);
        const cardAmount = paymentData.cardAmount || 0;
        const transferAmount = paymentData.transferAmount || 0;
        const chequeAmount = paymentData.chequeAmount || 0;
        const creditAmount = paymentData.creditAmount || 0;
        
        // Calculate total non-vale amount (cash + card + transfer + cheque + credit)
        const nonValeAmount = cashAmount + cardAmount + transferAmount + chequeAmount + creditAmount;
        const paidNonCreditAmount = cashAmount + cardAmount + transferAmount + chequeAmount;
        
        console.log('🔍 DEBUG Vale new order - payment amounts:', {
          valeAmount, cashAmount, cardAmount, transferAmount, chequeAmount, creditAmount,
          nonValeAmount, paidNonCreditAmount,
          paymentDataCashAmount: paymentData.cashAmount,
          paymentDataBreakdownCash: paymentData.breakdown?.cash
        });
        
        const newValeBalance = paymentData.selectedVale.disponible - valeAmount;
        const newValeStatus = newValeBalance <= 0 ? 'USADO' : 'HABILITADO';
        
        const { error: valeError } = await supabase
          .from('vales_devolucion')
          .update({
            disponible: Math.max(0, newValeBalance),
            estatus: newValeStatus
          })
          .eq('id', paymentData.selectedVale.id);

        if (valeError) {
          console.error('❌ Error updating vale:', valeError);
          throw new Error('Error al actualizar el vale de devolución');
        }
        
        // Always create a sale record (even when vale covers 100%) so inventory, tickets, returns and reports match
        const fullSaleTotal = parseFloat((valeAmount + nonValeAmount).toFixed(2));
        const saleStatus = creditAmount > 0 ? 'pending' : 'paid';
        const totalPaidWithVale = parseFloat((valeAmount + paidNonCreditAmount).toFixed(2));

        const { data: newSale, error: createError } = await supabase
          .from('sales')
          .insert({
            client_id: currentOrderItems[0]?.client_id || null,
            client_name: currentOrderItems[0]?.client_name || 'Cliente General',
            date: new Date().toISOString().split('T')[0],
            total: fullSaleTotal,
            amount_paid: totalPaidWithVale,
            remaining_balance: creditAmount,
            status: saleStatus,
            created_by: user?.id,
            caja_id: cashRegister?.id || null
          })
          .select()
          .single();

        if (createError) {
          console.error('Error creating sale with vale:', createError);
          throw new Error('Error al crear la venta');
        }

        const saleItems = currentOrderItems.map((item: any) => ({
          sale_id: newSale.id,
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: item.quantity,
          price: item.unit_price,
          total: item.total
        }));

        if (saleItems.length > 0) {
          const { error: itemsError } = await supabase
            .from('sale_items')
            .insert(saleItems);

          if (itemsError) {
            console.error('Error creating sale items:', itemsError);
          }
        }

        // Record payment rows for vale and any complement methods
        const valeRef = paymentData.selectedVale?.folio_vale || `VALE-${Date.now().toString().slice(-6)}`;
        if (valeAmount > 0) {
          await supabase.from('payments').insert({
            sale_id: newSale.id,
            amount: valeAmount,
            payment_method: 'vales',
            reference: valeRef,
            created_by: user?.id
          });
        }
        if (cashAmount > 0) {
          await supabase.from('payments').insert({
            sale_id: newSale.id,
            amount: cashAmount,
            payment_method: 'cash',
            reference: valeRef,
            created_by: user?.id
          });
        }
        if (cardAmount > 0) {
          await supabase.from('payments').insert({
            sale_id: newSale.id,
            amount: cardAmount,
            payment_method: 'card',
            reference: valeRef,
            created_by: user?.id
          });
        }
        if (transferAmount > 0) {
          await supabase.from('payments').insert({
            sale_id: newSale.id,
            amount: transferAmount,
            payment_method: 'transfer',
            reference: valeRef,
            created_by: user?.id
          });
        }
        if (chequeAmount > 0) {
          await supabase.from('payments').insert({
            sale_id: newSale.id,
            amount: chequeAmount,
            payment_method: 'cheque',
            reference: valeRef,
            created_by: user?.id
          });
        }

        // Update client balance if there's credit
        if (creditAmount > 0 && currentOrderItems[0]?.client_id) {
          const { data: clientData } = await supabase
            .from('clients')
            .select('balance')
            .eq('id', currentOrderItems[0].client_id)
            .single();

          if (clientData) {
            const newBalance = (clientData.balance || 0) + creditAmount;
            await supabase
              .from('clients')
              .update({ balance: newBalance })
              .eq('id', currentOrderItems[0].client_id);
          }
        }

        // Update cash register: cash/card/transfer only add real money received; total_sales includes full sale
        await updateCashRegisterTotals('mixed', 0, {
          cash: cashAmount,
          card: cardAmount,
          transfer: transferAmount,
          credit: 0
        }, fullSaleTotal);

        return { newAmountPaid: totalPaidWithVale, newRemainingBalance: creditAmount, newStatus: saleStatus, saleId: newSale.id };
      }
      
      // For non-vale payments or existing orders, get current order data
      const { data: fetchedOrderData, error: orderError } = await supabase
        .from('sales')
        .select(`
          *,
          sale_items (
            product_id,
            product_name,
            quantity,
            price,
            total
          )
        `)
        .eq('id', orderId)
        .single();

      if (orderError) throw orderError;
      
      orderData = fetchedOrderData;

      console.log('🔍 DEBUG usePOS processPayment - Checking payment routes:', {
        method: paymentData.method,
        hasBreakdown: !!paymentData.breakdown,
        breakdownCredit: paymentData.breakdown?.credit,
        isMixed: paymentData.method === 'mixed',
        isMixedWithCredit: paymentData.method === 'mixed' && paymentData.breakdown && paymentData.breakdown.credit > 0,
        isMixedWithoutCredit: paymentData.method === 'mixed' && paymentData.breakdown && paymentData.breakdown.credit === 0
      });

      // Handle mixed payment with credit
      if (paymentData.method === 'mixed' && paymentData.breakdown && paymentData.breakdown.credit > 0) {
        const chequeAmount = paymentData.breakdown.cheque || 0;
        const cashCardTransferTotal = paymentData.breakdown.cash + paymentData.breakdown.card + paymentData.breakdown.transfer + chequeAmount;
        const creditAmount = paymentData.breakdown.credit;

        // Process the cash/card/transfer/cheque portion first — store individual records so deletion can reverse correctly
        const refBase = paymentData.reference || `MIX-${Date.now().toString().slice(-6)}`;
        if (paymentData.breakdown.cash > 0) {
          await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.cash, payment_method: 'cash', reference: refBase, created_by: user?.id });
        }
        if (paymentData.breakdown.card > 0) {
          await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.card, payment_method: 'card', reference: refBase, created_by: user?.id });
        }
        if (paymentData.breakdown.transfer > 0) {
          await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.transfer, payment_method: 'transfer', reference: refBase, created_by: user?.id });
        }
        if (chequeAmount > 0) {
          await supabase.from('payments').insert({ sale_id: orderId, amount: chequeAmount, payment_method: 'cheque', reference: refBase, created_by: user?.id });
        }

        // Update sale: status = pending, amount_paid = cash+card+transfer+cheque, remaining_balance = credit
        const { error: updateError } = await supabase
          .from('sales')
          .update({
            total: orderData.total, // Keep original total
            amount_paid: cashCardTransferTotal,
            remaining_balance: creditAmount,
            status: 'pending' // Mark as pending since there's credit remaining
          })
          .eq('id', orderId);

        if (updateError) throw updateError;

        // Update client balance for the credit portion
        if (orderData.client_id) {
          const { data: clientData } = await supabase
            .from('clients')
            .select('balance')
            .eq('id', orderData.client_id)
            .single();

          if (clientData) {
            await supabase
              .from('clients')
              .update({ balance: clientData.balance + creditAmount })
              .eq('id', orderData.client_id);
          }
        }

        // Process inventory movements and update stock for mixed payments with credit (both products + stock_almacenes)
        await deductItemsStock(
          orderData.sale_items,
          warehouseDistribution,
          `POS-MIX-${orderId.slice(-6)}`,
          orderData.date
        );


        // Update cash register with correct breakdown (cash to cash, card to card, transfer to transfer)
        // Cheque is NOT included in cash register totals
        console.log('🔍 DEBUG Mixed WITH credit - updating cash register with breakdown:', paymentData.breakdown);
        await updateCashRegisterTotals('mixed', 0, paymentData.breakdown, orderData.total);

        return { newAmountPaid: cashCardTransferTotal, newRemainingBalance: creditAmount, newStatus: 'pending' };
      } else if (paymentData.method === 'mixed' && paymentData.breakdown && paymentData.breakdown.credit === 0) {
        // Mixed payment WITHOUT credit - mark as paid
        console.log('🔍 DEBUG usePOS - Mixed payment WITHOUT credit route taken');
        console.log('🔍 DEBUG breakdown received:', paymentData.breakdown);
        const totalPaid = paymentData.breakdown.cash + paymentData.breakdown.card + paymentData.breakdown.transfer + (paymentData.breakdown.cheque || 0);
        console.log('🔍 DEBUG totalPaid calculated:', totalPaid);
        
        try {
          console.log('🔍 DEBUG Step 1: Creating payment records (individual per method)...');
          // Store individual payment records so deletion can correctly reverse each method
          const refBase2 = paymentData.reference || `MIX-${Date.now().toString().slice(-6)}`;
          const insertErrors: any[] = [];
          if (paymentData.breakdown.cash > 0) {
            const { error: e } = await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.cash, payment_method: 'cash', reference: refBase2, created_by: user?.id });
            if (e) insertErrors.push(e);
          }
          if (paymentData.breakdown.card > 0) {
            const { error: e } = await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.card, payment_method: 'card', reference: refBase2, created_by: user?.id });
            if (e) insertErrors.push(e);
          }
          if (paymentData.breakdown.transfer > 0) {
            const { error: e } = await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.transfer, payment_method: 'transfer', reference: refBase2, created_by: user?.id });
            if (e) insertErrors.push(e);
          }
          if ((paymentData.breakdown.cheque || 0) > 0) {
            const { error: e } = await supabase.from('payments').insert({ sale_id: orderId, amount: paymentData.breakdown.cheque, payment_method: 'cheque', reference: refBase2, created_by: user?.id });
            if (e) insertErrors.push(e);
          }
          if (insertErrors.length > 0) {
            console.error('🔍 DEBUG Payment insert errors:', insertErrors);
            throw insertErrors[0];
          }
          console.log('🔍 DEBUG Step 1 complete: Payment records created');

          console.log('🔍 DEBUG Step 2: Updating sale...');
          // Update sale: status = paid, amount_paid = total, remaining_balance = 0
          const { error: updateError } = await supabase
            .from('sales')
            .update({
              total: orderData.total, // Keep original total
              amount_paid: totalPaid,
              remaining_balance: 0,
              status: 'paid' // Mark as paid since no credit
            })
            .eq('id', orderId);

          if (updateError) {
            console.error('🔍 DEBUG Sale update error:', updateError);
            throw updateError;
          }
          console.log('🔍 DEBUG Step 2 complete: Sale updated');

          console.log('🔍 DEBUG Step 3: Processing inventory...');
          // Process inventory movements and update stock for mixed payments without credit (both products + stock_almacenes)
          await deductItemsStock(
            orderData.sale_items,
            warehouseDistribution,
            `POS-MIX-${orderId.slice(-6)}`,
            orderData.date
          );
          console.log('🔍 DEBUG Step 3 complete: Inventory processed');


          // Update cash register with correct breakdown (cash to cash, card to card, transfer to transfer)
          // Cheque is NOT included in cash register totals
          console.log('🔍 DEBUG Step 5: Updating cash register with breakdown:', paymentData.breakdown);
          await updateCashRegisterTotals('mixed', 0, paymentData.breakdown, orderData.total);
          console.log('🔍 DEBUG Step 5 complete: Cash register updated');

          return { newAmountPaid: totalPaid, newRemainingBalance: 0, newStatus: 'paid' };
        } catch (innerError) {
          console.error('🔍 DEBUG Mixed WITHOUT credit - Inner error:', innerError);
          throw innerError;
        }
      }

      // Handle credit sales differently
      if (paymentData.method === 'credit') {
        // Update order to mark as credit (pending status) with remaining balance
        const { error: updateError } = await supabase
          .from('sales')
          .update({
            status: 'pending',
            amount_paid: 0,
            remaining_balance: orderData.total // This makes it appear in credit payments modal
          })
          .eq('id', orderId);

        if (updateError) throw updateError;

        // Update client balance for credit sales
        if (orderData.client_id) {
          const { data: clientData } = await supabase
            .from('clients')
            .select('balance')
            .eq('id', orderData.client_id)
            .single();

          if (clientData) {
            await supabase
              .from('clients')
              .update({ balance: clientData.balance + orderData.total })
              .eq('id', orderData.client_id);
          }
        }

        // Process inventory movements and update stock for credit sales (both products + stock_almacenes)
        const creditWarehouseDistribution = paymentData.warehouseDistribution ||
          JSON.parse(localStorage.getItem('warehouseDistribution') || '{}');

        await deductItemsStock(
          orderData.sale_items,
          creditWarehouseDistribution,
          `POS-CREDIT-${orderId.slice(-6)}`,
          orderData.date
        );


        // Update total_sales in cash register for pure credit sale
        await updateCashRegisterTotals('credit', 0, undefined, orderData.total);
        console.log(`📊 Cash register total_sales updated for credit sale: +$${orderData.total}`);

        return { newAmountPaid: 0, newRemainingBalance: orderData.total, newStatus: 'pending' };
      } else if (paymentData.method === 'anticipo' && paymentData.selectedAnticipo) {
        // Handle anticipo payment - distinguish between cash, card and transfer complements
        const anticipoAmount = paymentData.anticipoAmount || Math.min(paymentData.selectedAnticipo.remaining_amount, orderData.total);
        const remainder = Math.max(0, orderData.total - anticipoAmount);
        
        // Determine cash, card, transfer, cheque and credit amounts based on complement method
        // Check if any unified payment amounts are provided - if so, use them directly
        const hasUnifiedPayments = (paymentData.anticipoCashAmount || 0) > 0 || 
                                   (paymentData.anticipoCardAmount || 0) > 0 || 
                                   (paymentData.anticipoTransferAmount || 0) > 0 || 
                                   (paymentData.anticipoChequeAmount || 0) > 0 ||
                                   (paymentData.anticipoCreditAmount || 0) > 0;
        
        // If there are unified payments or explicit mixed method, use them
        const complementMethod = hasUnifiedPayments ? 'mixed' : (paymentData.anticipoComplementMethod || 'cash');
        
        let cashAmount = 0;
        let cardAmount = 0;
        let transferAmount = 0;
        let chequeAmount = 0;
        let creditAmount = 0;
        
        if (remainder > 0) {
          if (complementMethod === 'mixed' || hasUnifiedPayments) {
            // Mixed method or unified payments - use the provided amounts directly
            cashAmount = paymentData.anticipoCashAmount || 0;
            cardAmount = paymentData.anticipoCardAmount || 0;
            transferAmount = paymentData.anticipoTransferAmount || 0;
            chequeAmount = paymentData.anticipoChequeAmount || 0;
            creditAmount = paymentData.anticipoCreditAmount || 0;
          } else if (complementMethod === 'cash') {
            cashAmount = paymentData.anticipoCashAmount || remainder;
            cardAmount = 0;
            transferAmount = 0;
            chequeAmount = 0;
            creditAmount = 0;
          } else if (complementMethod === 'transfer') {
            cashAmount = 0;
            cardAmount = 0;
            transferAmount = paymentData.anticipoTransferAmount || remainder;
            chequeAmount = 0;
            creditAmount = 0;
          }
        }
        
        console.log('💰 Processing anticipo payment:', {
          orderId,
          originalTotal: orderData.total,
          anticipoAmount,
          remainder,
          complementMethod,
          hasUnifiedPayments,
          cashAmount,
          cardAmount,
          transferAmount,
          chequeAmount,
          creditAmount,
          anticipoId: paymentData.selectedAnticipo.id,
          anticipoBalance: paymentData.selectedAnticipo.remaining_amount,
          // Debug: show what was received from paymentData
          received_anticipoCreditAmount: paymentData.anticipoCreditAmount,
          received_anticipoCashAmount: paymentData.anticipoCashAmount,
          received_anticipoCardAmount: paymentData.anticipoCardAmount,
          received_anticipoTransferAmount: paymentData.anticipoTransferAmount,
          received_anticipoChequeAmount: paymentData.anticipoChequeAmount
        });

        // NOTE: We do NOT create payment records for cash/transfer complements here
        // because updateCashRegisterTotals already handles updating the cash register.
        // Creating payment records would cause DOUBLE counting in the expected cash calculation.

        // Create a record for the anticipo portion only (for tracking purposes, NOT counting as cash)
        const { error: anticipoPaymentError } = await supabase
          .from('payments')
          .insert({
            sale_id: orderId,
            amount: anticipoAmount,
            payment_method: 'anticipo',
            reference: `ANT-${paymentData.selectedAnticipo.ticket_number || 'VALE'}-${Date.now().toString().slice(-6)}`,
            created_by: user?.id
          });

        if (anticipoPaymentError) {
          console.error('❌ Error creating anticipo payment record:', anticipoPaymentError);
          // Don't throw, continue with the sale
        }

        // Update sale - mark as paid or pending if there's credit
        // For anticipo payments, only the complement (cash + card + transfer + cheque) counts as new revenue
        // The anticipo portion was already counted as income when it was created
        const complementTotal = cashAmount + cardAmount + transferAmount + chequeAmount;
        const totalPaidNow = anticipoAmount + cashAmount + cardAmount + transferAmount + chequeAmount;
        const hasCredit = creditAmount > 0;
        
        const { error: updateError } = await supabase
          .from('sales')
          .update({
            total: orderData.total, // Keep real sale total (anticipo is a payment method, not a discount)
            amount_paid: totalPaidNow, // Amount paid without credit
            remaining_balance: creditAmount, // Credit goes to remaining balance
            status: hasCredit ? 'pending' : 'paid' // Pending if there's credit
          })
          .eq('id', orderId);

        if (updateError) {
          console.error('❌ Error updating sale:', updateError);
          throw updateError;
        }
        
        // Update client balance if there's credit
        if (creditAmount > 0 && orderData.client_id) {
          const { data: clientData } = await supabase
            .from('clients')
            .select('balance')
            .eq('id', orderData.client_id)
            .single();

          if (clientData) {
            await supabase
              .from('clients')
              .update({ balance: clientData.balance + creditAmount })
              .eq('id', orderData.client_id);
            
            console.log(`💳 Updated client balance: +$${creditAmount} (new balance: $${clientData.balance + creditAmount})`);
          }
        }
        
        console.log(`💵 Anticipo sale recorded: original_total=${orderData.total}, sale_total=${complementTotal + creditAmount} (cash=$${cashAmount} + card=$${cardAmount} + transfer=$${transferAmount} + credit=$${creditAmount})`);

        // Process inventory movements (both products + stock_almacenes)
        await deductItemsStock(
          orderData.sale_items,
          warehouseDistribution,
          `POS-ANT-${orderId.slice(-6)}`,
          orderData.date
        );


        console.log(`✅ Anticipo payment processed. Cash: $${cashAmount}, Card: $${cardAmount}, Transfer: $${transferAmount}, Cheque: $${chequeAmount}, Anticipo used: $${anticipoAmount}`);
        
        // Update cash register - only add cash to expected cash, card and transfer to their respective totals
        // Card, transfer and cheque do NOT add to expected cash - they go to separate totals
        // Note: Cheque is NOT added to cash register totals (no total_cheque column)
        await updateCashRegisterTotals('mixed', 0, {
          cash: cashAmount,
          card: cardAmount,
          transfer: transferAmount,
          credit: 0
        }, orderData.total);
        console.log(`💰 Cash register updated for anticipo: cash=$${cashAmount}, card=$${cardAmount}, transfer=$${transferAmount} (cheque=$${chequeAmount} NOT added to cash register), total_sales +$${orderData.total}`);
        
        return { newAmountPaid: orderData.total, newRemainingBalance: 0, newStatus: 'paid' };
      } else if (paymentData.method === 'vales' && paymentData.selectedVale) {
        // Handle vale payment - process without creating sale record initially
        const valeAmount = paymentData.valeAmount || Math.min(paymentData.selectedVale.disponible, orderData.total);
        // Use explicit check for cashAmount to allow 0 as valid value (when user pays with cheque instead of cash)
        const cashAmount = typeof paymentData.cashAmount === 'number' ? paymentData.cashAmount : 0;
        // Get credit amount from paymentData (for vale + credit payments)
        const creditAmount = paymentData.creditAmount || 0;
        // Calculate remaining after vale - this should be paid by cash, card, transfer, cheque, or credit
        const remainingAfterVale = Math.max(0, orderData.total - valeAmount);
        
        console.log('🎫 Processing vale payment:', {
          orderId,
          originalTotal: orderData.total,
          valeAmount,
          cashAmount,
          creditAmount,
          remainingAfterVale,
          valeId: paymentData.selectedVale.id,
          valeBalance: paymentData.selectedVale.disponible
        });
        
        // Check if this is a temp order (new order)
        const isNewOrder = orderId.startsWith('temp-');
        
        // STEP 1: Update vale balance FIRST
        console.log('🎫 Updating vale balance...');
        const newValeBalance = paymentData.selectedVale.disponible - valeAmount;
        const newValeStatus = newValeBalance <= 0 ? 'USADO' : 'HABILITADO';
        
        const { error: valeError } = await supabase
          .from('vales_devolucion')
          .update({
            disponible: Math.max(0, newValeBalance),
            estatus: newValeStatus
          })
          .eq('id', paymentData.selectedVale.id);

        if (valeError) {
          console.error('❌ Error updating vale:', valeError);
          throw new Error('Error al actualizar el vale de devolución');
        }
        
        console.log('✅ Vale balance updated successfully');

        // STEP 2: Process inventory movements
        console.log('📦 Processing inventory movements for vale payment...');
        
        // Get items from orderData or from the temp order
        const itemsToProcess = isNewOrder ? 
          // For temp orders, we need to get items from the order object passed to the function
          // Since we don't have direct access, we'll get them from the current order context
          [] : // Will be handled below
          orderData.sale_items;
        
        // If it's a new order, we need to get the items differently
        let actualItems = itemsToProcess;
        if (isNewOrder) {
          // For new orders, get items from the order context (this will be passed from the calling function)
          // We'll handle this by getting the current order from the component
          console.log('🆕 Processing new order vale payment - items will be processed from current order');
          // The items will be processed from the current order in the component
          actualItems = []; // Will be handled by the component
        }
        
        if (actualItems.length > 0) {
          await deductItemsStock(
            actualItems,
            warehouseDistribution,
            `POS-VALE-${orderId.slice(-6)}`,
            orderData.date
          );
        }
        
        // STEP 3: Handle sale record based on payment amounts
        // Create sale if there's cash, card, transfer, cheque OR credit (any non-vale payment)
        let createdSaleId: string | null = null;
        const cardAmount = paymentData.cardAmount || 0;
        const transferAmount = paymentData.transferAmount || 0;
        const chequeAmount = paymentData.chequeAmount || 0;
        
        console.log('🔍 DEBUG Vale payment amounts received:', {
          paymentDataCashAmount: paymentData.cashAmount,
          paymentDataCardAmount: paymentData.cardAmount,
          paymentDataTransferAmount: paymentData.transferAmount,
          paymentDataChequeAmount: paymentData.chequeAmount,
          paymentDataCreditAmount: paymentData.creditAmount,
          calculatedCashAmount: cashAmount,
          calculatedCardAmount: cardAmount,
          calculatedTransferAmount: transferAmount,
          calculatedChequeAmount: chequeAmount,
          calculatedCreditAmount: creditAmount
        });
        
        const nonValeAmount = cashAmount + cardAmount + transferAmount + chequeAmount + creditAmount;
        const paidNonCreditAmount = cashAmount + cardAmount + transferAmount + chequeAmount;
        
        if (nonValeAmount > 0) {
          // If there's any non-vale payment (including credit), create/update sale record
          console.log('💰 Processing sale with non-vale amounts:', { cashAmount, cardAmount, transferAmount, chequeAmount, creditAmount, total: nonValeAmount });
          
          // Determine sale status based on whether there's credit
          const saleStatus = creditAmount > 0 ? 'pending' : 'paid';
          const saleTotal = nonValeAmount; // Total is the non-vale portion (what the customer owes not covered by vale)
          
          if (isNewOrder) {
            // For new orders, create sale record with non-vale amounts
            const { data: newSale, error: createError } = await supabase
              .from('sales')
              .insert({
                client_id: orderData.client_id,
                client_name: orderData.client_name,
                date: new Date().toISOString().split('T')[0],
                total: saleTotal, // Total is what's owed after vale
                amount_paid: paidNonCreditAmount, // Amount actually paid (cash + card + transfer + cheque)
                remaining_balance: creditAmount, // Credit goes to remaining balance
                status: saleStatus,
                created_by: user?.id,
                caja_id: cashRegister?.id || null
              })
              .select()
              .single();

            if (createError) {
              console.error('Error creating sale:', createError);
              throw new Error('Error al crear la venta');
            }
            
            createdSaleId = newSale.id;
            
            // Create sale items proportionally for the non-vale amount
            const nonValeRatio = nonValeAmount / orderData.total;
            const saleItems = orderData.sale_items?.map((item: any) => ({
              sale_id: newSale.id,
              product_id: item.product_id,
              product_name: item.product_name,
              quantity: item.quantity * nonValeRatio, // Proportional quantity
              price: item.price,
              total: item.total * nonValeRatio // Proportional total
            })) || [];

            if (saleItems.length > 0) {
              const { error: itemsError } = await supabase
                .from('sale_items')
                .insert(saleItems);

              if (itemsError) {
                console.error('Error creating sale items:', itemsError);
              }
            }
            
            // UPDATE CLIENT BALANCE if there's credit
            if (creditAmount > 0 && orderData.client_id) {
              console.log('💳 Updating client balance for vale+credit payment...');
              const { data: clientData } = await supabase
                .from('clients')
                .select('balance')
                .eq('id', orderData.client_id)
                .single();

              if (clientData) {
                const newBalance = (clientData.balance || 0) + creditAmount;
                await supabase
                  .from('clients')
                  .update({ balance: newBalance })
                  .eq('id', orderData.client_id);
                console.log(`💳 Client balance updated: +$${creditAmount} (new balance: $${newBalance})`);
              }
            }
          } else {
            // For existing orders, update sale record
            const { error: updateError } = await supabase
              .from('sales')
              .update({
                total: saleTotal,
                amount_paid: paidNonCreditAmount,
                remaining_balance: creditAmount,
                status: saleStatus
              })
              .eq('id', orderId);

            if (updateError) {
              console.error('Error updating sale:', updateError);
              throw new Error('Error al actualizar la venta');
            }
            
            createdSaleId = orderId;
            
            // UPDATE CLIENT BALANCE if there's credit (for existing orders)
            if (creditAmount > 0 && orderData.client_id) {
              console.log('💳 Updating client balance for vale+credit payment (existing order)...');
              const { data: clientData } = await supabase
                .from('clients')
                .select('balance')
                .eq('id', orderData.client_id)
                .single();

              if (clientData) {
                const newBalance = (clientData.balance || 0) + creditAmount;
                await supabase
                  .from('clients')
                  .update({ balance: newBalance })
                  .eq('id', orderData.client_id);
                console.log(`💳 Client balance updated: +$${creditAmount} (new balance: $${newBalance})`);
              }
            }
          }
          
          // Create payment record for cash portion
          const { error: paymentError } = await supabase
            .from('payments')
            .insert({
              sale_id: createdSaleId,
              amount: cashAmount,
              payment_method: 'cash',
              reference: paymentData.reference || `VALE-CASH-${Date.now().toString().slice(-6)}`,
              created_by: user?.id
            });

          if (paymentError) {
            console.error('Error creating cash payment:', paymentError);
            // Don't throw error here as the main transaction succeeded
          }
          
          // Create cash movement for vale+cash payment (like anticipos)
          const { error: cashMovementError } = await supabase
            .from('cash_movements')
            .insert({
              tipo: 'otros',
              cargo: 'Pago Vale + Efectivo',
              monto: cashAmount,
              descripcion: `${orderData.client_name || 'Cliente'} - Efectivo adicional en pago con vale`,
              usuario: user?.name || user?.email || 'POS User',
              numero_caja: 'CAJA-01',
              fecha: new Date().toISOString().split('T')[0],
              created_by: user?.id
            });

          if (cashMovementError) {
            console.error('Error creating cash movement for vale+cash:', cashMovementError);
          } else {
            console.log(`💵 Cash movement created for vale+cash: $${cashAmount}`);
          }
          
          
          // Update cash register with cash, card, and transfer amounts (NOT credit or vale amounts)
          // Always update total_sales when a sale record is created
          await updateCashRegisterTotals('mixed', 0, {
            cash: cashAmount,
            card: cardAmount,
            transfer: transferAmount,
            credit: 0
          }, saleTotal);
          console.log(`💰 Cash register updated for vale payment: cash=$${cashAmount}, card=$${cardAmount}, transfer=$${transferAmount}, total_sales +$${saleTotal}`);
          
          console.log(`✅ Sale processed: paid=${paidNonCreditAmount}, credit=${creditAmount}. Vale amount (${valeAmount}) not counted as revenue.`);
          return { newAmountPaid: paidNonCreditAmount, newRemainingBalance: creditAmount, newStatus: saleStatus, saleId: createdSaleId };
        } else {
          // If vale covers everything, DON'T CREATE any sale record
          console.log('🚫 Vale covers full amount - NO sale record will be created to prevent double counting...');
          
          // If it's an existing order, we need to delete it
          if (!isNewOrder) {
            // First delete sale items (foreign key constraint)
            const { error: deleteSaleItemsError } = await supabase
              .from('sale_items')
              .delete()
              .eq('sale_id', orderId);

            if (deleteSaleItemsError) {
              console.error('Error deleting sale items:', deleteSaleItemsError);
              throw new Error('Error al eliminar los items de la venta');
            }

            // Then delete the sale record
            const { error: deleteSaleRecordError } = await supabase
              .from('sales')
              .delete()
              .eq('id', orderId);

            if (deleteSaleRecordError) {
              console.error('Error deleting sale record:', deleteSaleRecordError);
              throw new Error('Error al eliminar el registro de venta');
            }
            
            console.log(`✅ Sale record deleted successfully for vale payment: ${orderId}`);
          }
          
          console.log('🚫 NO revenue recorded - vale payment does not count as new sale');
          return { newAmountPaid: 0, newRemainingBalance: 0, newStatus: 'paid' };
        }
      } else {
        // For non-credit payments, process normally
        // Create payment record
        const { error: paymentError } = await supabase
          .from('payments')
          .insert({
            sale_id: orderId,
            amount: paymentData.amount,
            payment_method: paymentData.method,
            reference: paymentData.reference || `PAY-${Date.now().toString().slice(-6)}`,
            created_by: user?.id
          });

        if (paymentError) throw paymentError;

        // Calculate new totals
        const newAmountPaid = (orderData.amount_paid || 0) + paymentData.amount;
        const newRemainingBalance = Math.max(0, orderData.total - newAmountPaid);
        const newStatus = newRemainingBalance <= 0.01 ? 'paid' : 'pending';

        // Update order with payment info
        const { error: updateError } = await supabase
          .from('sales')
          .update({
            amount_paid: newAmountPaid,
            remaining_balance: newRemainingBalance,
            status: newStatus
          })
          .eq('id', orderId);

        if (updateError) throw updateError;

        // NOTE: Tickets are now stored in Supabase Storage bucket "Tickets" instead of payment_details table

        // If fully paid, create inventory movements and update stock (both products + stock_almacenes)
        if (newStatus === 'paid') {
          await deductItemsStock(
            orderData.sale_items,
            warehouseDistribution,
            `POS-${orderId.slice(-6)}`,
            orderData.date
          );
        }
        
        // Only reduce client balance when paying towards a CREDIT sale with outstanding balance.
        // Cash/card/transfer sales that are not credit sales must NOT affect client balance.
        const priorRemainingBalance = orderData.remaining_balance || 0;
        if (
          paymentData.method !== 'credit' &&
          orderData.client_id &&
          orderData.is_credit === true &&
          priorRemainingBalance > 0
        ) {
          const amountToDeduct = Math.min(paymentData.amount, priorRemainingBalance);
          const { data: client } = await supabase
            .from('clients')
            .select('balance')
            .eq('id', orderData.client_id)
            .single();

          if (client) {
            await supabase
              .from('clients')
              .update({ balance: Math.max(0, client.balance - amountToDeduct) })
              .eq('id', orderData.client_id);
          }
        }

        // Update cash register totals by payment method
        console.log('🔍 DEBUG ELSE BRANCH - updateCashRegisterTotals called with:', {
          method: paymentData.method,
          amount: newAmountPaid,
          breakdown: paymentData.breakdown,
          ALERT: 'THIS IS THE ELSE BRANCH - might be wrong route!'
        });
        await updateCashRegisterTotals(paymentData.method, newAmountPaid, paymentData.breakdown, orderData.total);

        return { newAmountPaid, newRemainingBalance, newStatus };
        }

      // Refresh products to update stock immediately in UI
      await fetchProducts();
      await fetchOrders();
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      // Trigger ERS sales sync
      window.dispatchEvent(new CustomEvent('posDataUpdate'));
      
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error processing payment');
    }
  };

  // Fetch orders
  const fetchOrders = async () => {
    try {
      const { data, error } = await supabase
        .from('sales')
        .select(`
          *,
          sale_items (
            id,
            product_id,
            product_name,
            quantity,
            price,
            total
          ),
          payments (
            id,
            amount,
            payment_method,
            reference,
            date,
            created_at
          ),
          users:created_by (
            id,
            name,
            email
          )
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const posOrders: POSOrder[] = data.map(sale => ({
        id: sale.id,
        client_id: sale.client_id,
        client_name: sale.client_name,
        date: sale.date,
        items: sale.sale_items.map((item: any) => ({
          id: item.id,
          product_id: item.product_id,
          product_name: item.product_name,
          product_code: '',
          quantity: item.quantity,
          price_level: 1 as const,
          unit_price: item.price,
          total: item.total
        })),
        subtotal: sale.total - (sale.amount_paid || 0),
        discount_total: 0,
        total: sale.remaining_balance || sale.total,
        status: sale.status,
        is_credit: sale.status === 'pending' && (sale.amount_paid || 0) === 0,
        is_invoice: false,
        is_quote: false,
        is_external: false,
        created_by: sale.created_by,
        created_by_name: sale.users?.name || sale.users?.email || 'Usuario',
        created_at: sale.created_at,
        payments: sale.payments || []
      }));

      setOrders(posOrders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching orders');
    }
  };

  // Open cash register
  const openCashRegister = async (openingAmount: number) => {
    try {
      const { data, error } = await supabase
        .from('cash_registers')
        .insert({
          user_id: user?.id,
          opening_amount: openingAmount,
          total_sales: 0,
          total_cash: 0,
          total_card: 0,
          total_transfer: 0,
          status: 'open'
        })
        .select()
        .single();

      if (error) throw error;

      setCashRegister(data);
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return data;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error opening cash register');
    }
  };

  // Close cash register
  const closeCashRegister = async (closingAmount: number) => {
    if (!cashRegister) return;

    try {
      const { data, error } = await supabase
        .from('cash_registers')
        .update({
          closing_amount: closingAmount,
          status: 'closed',
          closed_at: new Date().toISOString()
        })
        .eq('id', cashRegister.id)
        .select()
        .single();

      if (error) throw error;

      // Clear cash register to allow opening a new one
      setCashRegister(null);
      
      // Update the total_sales in the database with actual calculated sales
      const { data: salesData, error: salesError } = await supabase
        .from('sales')
        .select('total')
        .eq('created_by', user?.id)
        .gte('created_at', cashRegister.opened_at)
        .lte('created_at', new Date().toISOString());

      if (!salesError && salesData) {
        const actualTotalSales = salesData.reduce((sum, sale) => sum + sale.total, 0);
        
        // Update the cash register with the actual total sales
        await supabase
          .from('cash_registers')
          .update({ total_sales: actualTotalSales })
          .eq('id', cashRegister.id);
      }
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return data;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error closing cash register');
    }
  };

  useEffect(() => {
    const initialize = async () => {
      setLoading(true);
      await Promise.all([fetchProducts(), fetchClients(), fetchOrders(), checkExistingCashRegister()]);
      setLoading(false);
    };

    if (user) {
      initialize();
    }
  }, [user]);

  // Real-time subscription to products table for multi-user synchronization
  useEffect(() => {
    if (!user) return;

    // Subscribe to product changes (INSERT, UPDATE, DELETE)
    const channel = supabase
      .channel('products-changes')
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to all events (INSERT, UPDATE, DELETE)
          schema: 'public',
          table: 'products'
        },
        (payload: any) => {
          console.log('Product change detected:', payload);
          // Refresh products when any change occurs
          fetchProducts();
        }
      )
      .subscribe();

    // Cleanup subscription on unmount
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  return {
    products,
    clients,
    orders,
    cashRegister,
    loading,
    error,
    initializeOrder,
    addItemToOrder,
    removeItemFromOrder,
    updateItemQuantity,
    updateItemPrice,
    applyDiscount,
    saveOrder,
    openCashRegister,
    closeCashRegister,
    updateProductPrices,
    getEffectivePrice,
    refetch: refreshAllData,
    processPayment,
    processOfflineSale
  };
}