import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { POSProduct, POSOrder, POSOrderItem, CashRegister, POSClient } from '../types/pos';
import { useAuth } from '../context/AuthContext';
import { queueOfflineSale, OfflineSaleItem } from '../db/indexeddb';
import { v4 as uuidv4 } from 'uuid';
import { newId } from '../utils/ids';
import { getMexicoCityDateString } from '../utils/timezone';
import { writeWithOptional, writeWithFallbacks } from '../utils/tolerantWrite';
import { addTara, TaraInfo } from '../utils/ticketItems';
import { mergeByProduct, quantityInOrder } from '../utils/orderLines';
import { boxesFollowQuantity, boxesForQuantity } from '../utils/boxItems';
import { resolvePriceLevel } from '../utils/priceLevel';
import { orderProductIds, missingProductNames, missingProductsMessage } from '../utils/missingProducts';
import { changedSince, latestTimestamp, mergeById, mergeRecent } from '../utils/incrementalSync';

/** Datos del pedido que se guardan solo si la base de datos ya tiene las columnas. */
const orderExtras = (order: Partial<POSOrder>) => ({
  observations: order.observations || '',
  driver: order.driver || '',
  seller: order.seller || '',
  route: order.route || ''
});

/** Existencia disponible para un pedido. Al editar una venta cobrada se suma lo
 *  que regresará de la venta original cuando se cobre la corregida. */
const availableFor = (order: POSOrder, product: POSProduct): number =>
  product.stock + (order.edit_of?.returns?.[product.id] || 0);

const PRODUCT_COLUMNS = 'id, name, code, line, subline, unit, stock, cost, price1, price2, price3, price4, price5, tara, status, updated_at';

const toPOSProduct = (product: any): POSProduct => ({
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
});

const toPOSClient = (client: any): POSClient => ({
  id: client.id,
  name: client.name,
  rfc: client.rfc,
  credit_limit: Number(client.credit_limit) || 0,
  balance: Number(client.balance) || 0,
  default_price_level: client.default_price_level || 1,
  zone: client.zone,
  address: client.address || '',
  email: client.email || ''
});

const ORDER_SELECT = `
          *,
          sale_items (
            *,
            products ( price1, price2, price3, price4, price5 )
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
        `;

const toPOSOrder = (sale: any): POSOrder => ({
  id: sale.id,
  client_id: sale.client_id,
  client_name: sale.client_name,
  date: sale.date,
  items: sale.sale_items.map((item: any) => {
    const prices = item.products ? [item.products.price1, item.products.price2, item.products.price3, item.products.price4, item.products.price5] : [];
    return {
      id: item.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_code: '',
      quantity: item.quantity,
      price_level: resolvePriceLevel(item.price, prices, item.price_level) ?? 1,
      unit_price: item.price,
      total: item.total,
      ...(Number(item.tara) > 0 ? { tara: Number(item.tara) } : {}),
      ...(Number(item.cajas) > 0 ? { cajas: Number(item.cajas) } : {})
    };
  }),
  subtotal: Number(sale.total || 0),
  discount_total: 0,
  // total = lo que falta cobrar; sale_total = importe de la venta.
  total: sale.remaining_balance || sale.total,
  sale_total: Number(sale.total || 0),
  amount_paid: Number(sale.amount_paid || 0),
  remaining_balance: Number(sale.remaining_balance || 0),
  status: sale.status,
  is_credit: sale.status === 'pending' && Number(sale.remaining_balance || 0) > 0,
  ...orderExtras(sale),
  is_invoice: false,
  is_quote: false,
  is_external: false,
  created_by: sale.created_by,
  created_by_name: sale.users?.name || sale.users?.email || 'Usuario',
  created_at: sale.created_at,
  payments: sale.payments || []
});

/** Ventas más recientes que se vuelven a pedir cuando algo cambia. La lista
 *  completa solo se baja al abrir el punto de venta y la ventana de pedidos. */
const RECENT_ORDERS = 30;

const byName = (a: { name: string }, b: { name: string }) =>
  String(a.name || '').localeCompare(String(b.name || ''), 'es');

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

  // Para bajar solo lo que cambió: lo que ya se tiene, la fecha más reciente
  // que se vio y un contador que invalida una carga parcial si empezó una completa.
  const productsRef = useRef<POSProduct[]>([]);
  const productsSeenRef = useRef<string | null>(null);
  const productsLoadRef = useRef(0);
  const clientsRef = useRef<POSClient[]>([]);
  const clientsSeenRef = useRef<string | null>(null);
  const clientsLoadRef = useRef(0);
  const ordersRef = useRef<POSOrder[]>([]);
  const ordersLoadRef = useRef(0);
  const fullOrdersLoadedRef = useRef(false);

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

  /**
   * Actualiza solo lo que cambió. `tables` dice qué cambió ('products',
   * 'clients', 'sales'); sin nada se revisan las tres. Con `fullOrders` se
   * baja la lista completa de ventas (ventana de pedidos abierta).
   */
  const refreshChanged = async (tables?: string[], options: { fullOrders?: boolean } = {}) => {
    const all = !tables || tables.length === 0;
    const tasks: Promise<unknown>[] = [];
    if (all || tables.includes('products')) tasks.push(refreshChangedProducts());
    if (all || tables.includes('clients')) tasks.push(refreshChangedClients());
    if (all || tables.includes('sales')) tasks.push(options.fullOrders ? fetchOrders() : refreshRecentOrders());
    await Promise.all(tasks);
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
    const load = ++productsLoadRef.current;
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
          .select(PRODUCT_COLUMNS)
          .eq('status', 'active')
          .order('name')
          .range(from, to);
        if (pageError) throw pageError;
        allPosRaw = allPosRaw.concat(pageData || []);
        posHasMore = (pageData?.length ?? 0) === PAGE_SIZE;
        posPage++;
      }

      if (load !== productsLoadRef.current) return;
      const posProducts: POSProduct[] = allPosRaw.map(toPOSProduct);
      productsSeenRef.current = latestTimestamp(allPosRaw, productsSeenRef.current);
      productsRef.current = posProducts;
      setProducts(posProducts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching products');
    }
  };

  // Solo los productos que cambiaron desde la última vez (existencias, precios,
  // altas y bajas). Si algo no cuadra se baja el catálogo completo.
  const refreshChangedProducts = async () => {
    const since = changedSince(productsSeenRef.current);
    if (!since || productsRef.current.length === 0) return fetchProducts();
    const load = productsLoadRef.current;
    try {
      const [changed, active] = await Promise.all([
        supabase
          .from('products')
          .select(PRODUCT_COLUMNS)
          .gte('updated_at', since)
          .order('updated_at', { ascending: false })
          .limit(1000),
        supabase
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
      ]);
      if (changed.error) throw changed.error;
      if (active.error) throw active.error;
      if (load !== productsLoadRef.current) return;
      const rows = changed.data || [];
      if (rows.length >= 1000) return fetchProducts();
      const merged = mergeById(productsRef.current, rows.map(toPOSProduct), p => p.status === 'active', byName);
      productsSeenRef.current = latestTimestamp(rows, productsSeenRef.current);
      if (active.count != null && active.count !== merged.length) return fetchProducts();
      productsRef.current = merged;
      setProducts(merged);
    } catch (err) {
      console.warn('No se pudieron revisar los productos que cambiaron:', err);
    }
  };

  // Fetch clients
  const fetchClients = async () => {
    const load = ++clientsLoadRef.current;
    try {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .order('name');

      if (error) throw error;
      if (load !== clientsLoadRef.current) return;

      const posClients: POSClient[] = (data || []).map(toPOSClient);
      clientsSeenRef.current = latestTimestamp(data, clientsSeenRef.current);
      clientsRef.current = posClients;
      setClients(posClients);
    } catch (err) {
      console.error('Error in fetchClients:', err);
      setError(err instanceof Error ? err.message : 'Error fetching clients');
    }
  };

  // Solo los clientes que cambiaron (saldo, datos, altas). Si el total no
  // cuadra (se borró alguno) se baja la lista completa.
  const refreshChangedClients = async () => {
    const since = changedSince(clientsSeenRef.current);
    if (!since || clientsRef.current.length === 0) return fetchClients();
    const load = clientsLoadRef.current;
    try {
      const [changed, total] = await Promise.all([
        supabase.from('clients').select('*').gte('updated_at', since).limit(1000),
        supabase.from('clients').select('id', { count: 'exact', head: true })
      ]);
      if (changed.error) throw changed.error;
      if (total.error) throw total.error;
      if (load !== clientsLoadRef.current) return;
      const rows = changed.data || [];
      if (rows.length >= 1000) return fetchClients();
      const merged = mergeById(clientsRef.current, rows.map(toPOSClient), () => true, byName);
      clientsSeenRef.current = latestTimestamp(rows, clientsSeenRef.current);
      if (total.count != null && total.count !== merged.length) return fetchClients();
      clientsRef.current = merged;
      setClients(merged);
    } catch (err) {
      console.warn('No se pudieron revisar los clientes que cambiaron:', err);
    }
  };

  // Initialize new order
  const initializeOrder = (clientName: string = 'Cliente General', clientId: string | null = null): POSOrder => {
    const newOrder: POSOrder = {
      id: `temp-${Date.now()}`,
      // Id definitivo de la venta: el ticket y Mis Pedidos muestran el mismo folio.
      sale_id: newId(),
      client_id: clientId,
      client_name: clientName,
      date: getMexicoCityDateString(),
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
  const addItemToOrder = (order: POSOrder, product: POSProduct, quantity: number, priceLevel: 1 | 2 | 3 | 4 | 5, customUnitPrice?: number, taraInfo?: TaraInfo): POSOrder => {
    if (!order) throw new Error('No hay pedido activo');

    // El stock alcanza para lo que ya lleva el pedido de este producto más lo nuevo.
    const alreadyInOrder = quantityInOrder(order.items, product.id);
    if (alreadyInOrder + quantity > availableFor(order, product)) {
      throw new Error(alreadyInOrder > 0
        ? `Stock insuficiente. Disponible: ${availableFor(order, product)} unidades, ya en el pedido: ${alreadyInOrder}`
        : `Stock insuficiente. Disponible: ${availableFor(order, product)} unidades`);
    }

    const unitPrice = customUnitPrice || getEffectivePrice(product, priceLevel);

    // Cada vez que se agrega un producto queda en su propio renglón, aunque ya
    // esté en el pedido (por ejemplo AJO 10 y luego AJO 5 son dos renglones).
    const newItem: POSOrderItem = {
      id: `item-${Date.now()}-${Math.random()}`,
      product_id: product.id,
      product_name: product.name,
      product_code: product.code,
      quantity,
      price_level: priceLevel,
      unit_price: unitPrice,
      total: quantity * unitPrice,
      ...addTara(undefined, taraInfo)
    };
    
    const updatedItems: POSOrderItem[] = [...order.items, newItem];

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

    // Find the item and product to validate stock (contando los otros renglones del mismo producto)
    const item = order.items.find(i => i.id === itemId);
    if (item) {
      const product = products.find(p => p.id === item.product_id);
      const otherLines = quantityInOrder(order.items, item.product_id, itemId);
      if (product && otherLines + newQuantity > availableFor(order, product)) {
        throw new Error(`Stock insuficiente. Disponible: ${Math.max(0, availableFor(order, product) - otherLines)} unidades`);
      }
    }

    const updatedItems = order.items.map(item => {
      if (item.id !== itemId) return item;
      // Producto de caja sin tara: las cajas siguen a la cantidad.
      const product = products.find(p => p.id === item.product_id);
      const cajas = boxesFollowQuantity(product, item) ? { cajas: boxesForQuantity(newQuantity) } : {};
      return { ...item, quantity: newQuantity, total: newQuantity * item.unit_price, ...cajas };
    });

    const subtotal = updatedItems.reduce((sum, item) => sum + item.total, 0);
    return {
      ...order,
      items: updatedItems,
      subtotal,
      total: subtotal - order.discount_total
    };
  };

  // Corrige la tara de un renglón desde el botón de tara del pedido: cambia la
  // cantidad (peso neto), los kilos de tara y las cajas; el precio se queda.
  const updateItemTara = (order: POSOrder, itemId: string, newQuantity: number, taraInfo: TaraInfo): POSOrder => {
    if (!order || newQuantity <= 0) throw new Error('Cantidad inválida');

    const item = order.items.find(i => i.id === itemId);
    if (!item) throw new Error('El producto ya no está en el pedido');
    const product = products.find(p => p.id === item.product_id);
    const otherLines = quantityInOrder(order.items, item.product_id, itemId);
    if (product && otherLines + newQuantity > availableFor(order, product)) {
      throw new Error(`Stock insuficiente. Disponible: ${Math.max(0, availableFor(order, product) - otherLines)} unidades`);
    }

    const updatedItems = order.items.map(i => {
      if (i.id !== itemId) return i;
      const { tara: _tara, cajas: _cajas, ...rest } = i;
      return {
        ...rest,
        quantity: newQuantity,
        total: newQuantity * i.unit_price,
        ...addTara(undefined, taraInfo)
      };
    });

    const subtotal = updatedItems.reduce((sum, i) => sum + i.total, 0);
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
      const saleItemsFor = (saleId: string, extra: Record<string, any>, ids?: string[]) => order.items.map((item, index) => ({
        ...(ids ? { id: ids[index] } : {}),
        sale_id: saleId,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        price: item.unit_price,
        total: item.total,
        ...('price_level' in extra ? { price_level: item.price_level || null } : {}),
        ...('tara' in extra ? { tara: item.tara || 0, cajas: item.cajas || 0 } : {})
      }));
      // Columnas tara y cajas: sql/sale_items_tara_cajas.sql. Mientras no existan,
      // el pedido se guarda sin ellas.
      const hasTara = order.items.some(item => (item.tara || 0) > 0 || (item.cajas || 0) > 0);
      const insertItems = (saleId: string, ids?: string[]) => writeWithFallbacks(
        extra => supabase.from('sale_items').insert(saleItemsFor(saleId, extra, ids)),
        hasTara ? [{ price_level: true, tara: true }, { price_level: true }] : [{ price_level: true }]
      );

      // Antes de escribir nada: cada producto de la nota debe seguir en el catálogo.
      // Uno que se unificó o se borró haría fallar el guardado a medias.
      const productIds = orderProductIds(order.items);
      if (productIds.length > 0) {
        const { data: existingProducts, error: productsError } = await supabase
          .from('products').select('id').in('id', productIds);
        // Sin respuesta (p. ej. sin conexión) no se bloquea: la base valida al escribir.
        if (!productsError && existingProducts) {
          const missing = missingProductNames(order.items, existingProducts.map((p: { id: string }) => p.id));
          if (missing.length > 0) throw new Error(missingProductsMessage(missing));
        }
      }

      let isNewOrder = order.id.startsWith('temp-');
      if (isNewOrder) {
        // Un pedido nuevo se guarda como 'saved' hasta que se cobre. Así, si el cobro
        // falla, queda en Guardados y no aparece como deuda de crédito.
        const realOrderId = order.sale_id || newId();
        order = { ...order, sale_id: realOrderId };
        const { error: saleError } = await writeWithOptional(
          extra => supabase.from('sales').insert([{
            id: realOrderId,
            client_id: order.client_id,
            client_name: order.client_name,
            date: order.date || getMexicoCityDateString(),
            total: order.total,
            status: order.status === 'draft' ? 'saved' : order.status,
            amount_paid: 0,
            remaining_balance: order.total,
            created_by: user?.id,
            caja_id: cashRegister?.id || null,
            ...extra
          }]),
          orderExtras(order)
        );

        // 23505: ya se había guardado con este mismo id (doble clic): se actualiza,
        // salvo que ya se haya cobrado.
        if (saleError?.code === '23505') {
          const { data: existing } = await supabase.from('sales').select('status').eq('id', realOrderId).maybeSingle();
          if (existing && existing.status !== 'saved' && existing.status !== 'draft') {
            throw new Error(`Este pedido ya se cobró (folio ${realOrderId.slice(-6).toUpperCase()}). Cierre esta pestaña y revíselo en Mis Pedidos.`);
          }
          order = { ...order, id: realOrderId };
          isNewOrder = false;
        } else if (saleError) {
          throw saleError;
        }
      }

      if (isNewOrder) {
        const realOrderId = order.sale_id!;
        const { error: itemsError } = await insertItems(realOrderId);
        if (itemsError) {
          await supabase.from('sales').delete().eq('id', realOrderId);
          throw itemsError;
        }

        // Note: Stock is not affected when saving, only when payment is confirmed

        return {
          ...order,
          id: realOrderId,
          sale_id: realOrderId,
          status: order.status || 'draft'
        };
      } else {
        // Un pedido ya cobrado no se vuelve a guardar: quedaría como "sin cobrar"
        // y al cancelarlo no regresaría inventario ni deuda.
        const { data: current, error: currentError } = await supabase
          .from('sales').select('status').eq('id', order.id).maybeSingle();
        if (currentError) throw currentError;
        if (!current) {
          throw new Error('Este pedido ya no existe: otra caja lo eliminó o lo cambió. Cierre esta pestaña y revise Mis Pedidos.');
        }
        if (current.status !== 'saved' && current.status !== 'draft') {
          throw new Error(`Este pedido ya se cobró (folio ${order.id.slice(-6).toUpperCase()}). Cierre esta pestaña y revíselo en Mis Pedidos.`);
        }

        // For existing orders, update items only
        
        // Los renglones nuevos se escriben ANTES de borrar los anteriores: si la
        // escritura falla, la nota se queda como estaba y no pierde sus productos.
        const { data: previousRows, error: previousError } = await supabase
          .from('sale_items')
          .select('id')
          .eq('sale_id', order.id);
        if (previousError) throw previousError;

        const newItemIds = order.items.map(() => newId());
        const { error: itemsError } = await insertItems(order.id, newItemIds);
        if (itemsError) throw itemsError;

        const previousIds = (previousRows || []).map((row: { id: string }) => row.id);
        if (previousIds.length > 0) {
          const { error: deleteItemsError } = await supabase
            .from('sale_items')
            .delete()
            .in('id', previousIds);
          if (deleteItemsError) {
            // Se quitan los renglones recién escritos para no dejar la nota duplicada.
            await supabase.from('sale_items').delete().in('id', newItemIds);
            throw deleteItemsError;
          }
        }

        const { error: updateError } = await writeWithOptional(
          extra => supabase
            .from('sales')
            .update({
              client_id: order.client_id,
              client_name: order.client_name,
              total: order.total,
              status: order.status === 'draft' ? 'saved' : order.status,
              remaining_balance: order.total, // Update remaining balance
              ...extra
            })
            .eq('id', order.id),
          orderExtras(order)
        );

        if (updateError) throw updateError;

        // Note: Stock is not affected when saving, only when payment is confirmed
        
        return order;
      }
    } catch (err) {
      console.error('Error in saveOrder:', err);
      // Los errores de Supabase no son Error: se conserva su mensaje para la caja.
      const message = err instanceof Error ? err.message
        : (err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : '');
      throw new Error(message || 'Error saving order');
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
    selectedVales?: any[];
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
    /** Id que tendrá la venta nueva (el mismo folio del ticket). */
    saleId?: string;
    orderInfo?: Partial<POSOrder>;
    cardAmount?: number;
    chequeAmount?: number;
    creditAmount?: number;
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

        // El reparto por almacén es por producto: se descuenta una vez por
        // producto con la suma de todos sus renglones.
        for (const item of mergeByProduct(items)) {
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
      
      if (isNewOrder) {
        // Todo cobro se hace sobre un pedido ya guardado: la caja lo guarda antes de cobrar.
        throw new Error('El pedido debe guardarse antes de cobrarse. Intente de nuevo.');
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
      // Otra caja pudo haberlo cobrado mientras este pedido estaba abierto.
      if (orderData.status !== 'saved' && orderData.status !== 'draft') {
        throw new Error(`Este pedido ya fue cobrado (folio ${orderId.slice(-6).toUpperCase()}). Revise Mis Pedidos antes de volver a cobrar.`);
      }
      // La venta queda en la caja de quien la cobra (la nota pudo hacerla otra persona).
      const chargedRegister = cashRegister?.id ? { caja_id: cashRegister.id } : {};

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
            status: 'pending', // Mark as pending since there's credit remaining
            ...chargedRegister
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
              status: 'paid', // Mark as paid since no credit
              ...chargedRegister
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
            remaining_balance: orderData.total, // This makes it appear in credit payments modal
            ...chargedRegister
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

        // Se guarda un pago por cada forma: el anticipo y el complemento. El efectivo
        // esperado sale de los totales de la caja, no de estos registros; así el
        // reporte muestra "Efectivo + Anticipo" y una cancelación resta lo correcto.
        const anticipoRef = `ANT-${paymentData.selectedAnticipo.ticket_number || 'VALE'}`;
        const { error: anticipoPaymentError } = await supabase
          .from('payments')
          .insert([
            { amount: anticipoAmount, payment_method: 'anticipo' },
            { amount: cashAmount, payment_method: 'cash' },
            { amount: cardAmount, payment_method: 'card' },
            { amount: transferAmount, payment_method: 'transfer' },
            { amount: chequeAmount, payment_method: 'cheque' }
          ].filter(r => r.amount > 0).map(r => ({
            ...r, sale_id: orderId, reference: anticipoRef, date: getMexicoCityDateString(), created_by: user?.id
          })));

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
            status: hasCredit ? 'pending' : 'paid', // Pending if there's credit
            ...chargedRegister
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
        
        return { newAmountPaid: totalPaidNow, newRemainingBalance: creditAmount, newStatus: hasCredit ? 'pending' : 'paid' };
      } else if (paymentData.method === 'vales' && paymentData.selectedVale) {
        // Pedido pagado con vale: la venta conserva su total completo y el vale es una
        // forma de pago más. El saldo de cada vale lo descuenta la ventana de cobro
        // solo después de que la venta quedó registrada.
        const valeAmount = paymentData.valeAmount || Math.min(paymentData.selectedVale.disponible, orderData.total);
        const cashAmount = typeof paymentData.cashAmount === 'number' ? paymentData.cashAmount : 0;
        const cardAmount = paymentData.cardAmount || 0;
        const transferAmount = paymentData.transferAmount || 0;
        const chequeAmount = paymentData.chequeAmount || 0;
        const creditAmount = paymentData.creditAmount || 0;
        const paidNonCreditAmount = cashAmount + cardAmount + transferAmount + chequeAmount;
        const totalPaid = parseFloat((valeAmount + paidNonCreditAmount).toFixed(2));
        const saleStatus = creditAmount > 0 ? 'pending' : 'paid';
        const today = getMexicoCityDateString();

        const { error: updateError } = await supabase
          .from('sales')
          .update({
            amount_paid: totalPaid,
            remaining_balance: creditAmount,
            status: saleStatus,
            ...chargedRegister
          })
          .eq('id', orderId);
        if (updateError) throw new Error('Error al actualizar la venta');

        // Un renglón por cada vale usado: si la venta se cancela, a cada vale le regresa lo suyo.
        const vales: any[] = paymentData.selectedVales?.length ? paymentData.selectedVales : [paymentData.selectedVale];
        let valePending = valeAmount;
        const valeRows = vales.map(v => {
          const used = Math.min(Number(v.disponible) || 0, valePending);
          valePending = parseFloat((valePending - used).toFixed(2));
          return { amount: parseFloat(used.toFixed(2)), payment_method: 'vales', reference: v.folio_vale };
        });
        const valeRef = paymentData.selectedVale.folio_vale || `VALE-${orderId.slice(-6)}`;
        const rows = [
          ...valeRows,
          ...[
            { amount: cashAmount, payment_method: 'cash' },
            { amount: cardAmount, payment_method: 'card' },
            { amount: transferAmount, payment_method: 'transfer' },
            { amount: chequeAmount, payment_method: 'cheque' }
          ].map(r => ({ ...r, reference: valeRef }))
        ].filter(r => r.amount > 0).map(r => ({
          ...r, sale_id: orderId, date: today, created_by: user?.id
        }));
        if (rows.length > 0) {
          const { error: paymentError } = await supabase.from('payments').insert(rows);
          if (paymentError) throw new Error('No se pudieron registrar los pagos de la venta: ' + paymentError.message);
        }

        if (creditAmount > 0 && orderData.client_id) {
          const { data: clientData } = await supabase
            .from('clients').select('balance').eq('id', orderData.client_id).single();
          if (clientData) {
            await supabase.from('clients')
              .update({ balance: (clientData.balance || 0) + creditAmount })
              .eq('id', orderData.client_id);
          }
        }

        await deductItemsStock(orderData.sale_items, warehouseDistribution, `POS-VALE-${orderId.slice(-6).toUpperCase()}`, today);
        await updateCashRegisterTotals('mixed', 0, {
          cash: cashAmount,
          card: cardAmount,
          transfer: transferAmount,
          credit: 0
        }, orderData.total);

        return { newAmountPaid: totalPaid, newRemainingBalance: creditAmount, newStatus: saleStatus, saleId: orderId };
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
            status: newStatus,
            ...chargedRegister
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
        // Abono a una venta a crédito ya cobrada (status 'pending'); un pedido
        // guardado tiene status 'saved' y no es deuda del cliente.
        if (
          paymentData.method !== 'credit' &&
          orderData.client_id &&
          orderData.status === 'pending' &&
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

      // Refresh products to update stock immediately in UI (solo lo que cambió)
      await Promise.all([refreshChangedProducts(), refreshRecentOrders()]);
      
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
    const load = ++ordersLoadRef.current;
    try {
      const { data, error } = await supabase
        .from('sales')
        .select(ORDER_SELECT)
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (load !== ordersLoadRef.current) return;

      const posOrders: POSOrder[] = (data || []).map(toPOSOrder);
      ordersRef.current = posOrders;
      fullOrdersLoadedRef.current = true;
      setOrders(posOrders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching orders');
    }
  };

  // Solo las ventas más recientes: alcanza para el último pedido y lo que se
  // acaba de cobrar, editar o cancelar en cualquier caja.
  const refreshRecentOrders = async () => {
    if (!fullOrdersLoadedRef.current) return fetchOrders();
    const load = ordersLoadRef.current;
    try {
      const { data, error } = await supabase
        .from('sales')
        .select(ORDER_SELECT)
        .order('created_at', { ascending: false })
        .limit(RECENT_ORDERS);
      if (error) throw error;
      if (load !== ordersLoadRef.current) return;
      const merged = mergeRecent(ordersRef.current, (data || []).map(toPOSOrder), RECENT_ORDERS);
      ordersRef.current = merged;
      setOrders(merged);
    } catch (err) {
      console.warn('No se pudieron revisar las ventas recientes:', err);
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

      // total_sales NO se reescribe al cerrar: es la suma de cobros de la caja y los
      // reportes le restan las cancelaciones. Reescribirlo restaba dos veces.

      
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
          // Solo los productos que cambiaron, no el catálogo completo.
          refreshChangedProducts();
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
    updateItemTara,
    updateItemPrice,
    applyDiscount,
    saveOrder,
    openCashRegister,
    closeCashRegister,
    updateProductPrices,
    getEffectivePrice,
    refetch: refreshAllData,
    refreshChanged,
    processPayment,
    processOfflineSale
  };
}