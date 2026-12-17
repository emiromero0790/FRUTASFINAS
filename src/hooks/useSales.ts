import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Sale, SaleItem } from '../types';
import { fetchAll } from '../utils/fetchAll';
import { resolvePriceLevel } from '../utils/priceLevel';

export function useSales() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSales = async () => {
    try {
      setLoading(true);
      // Supabase entrega máximo 1000 filas por consulta: se piden todas por páginas.
      const data = await fetchAll<any>((from, to) => supabase
        .from('sales')
        .select(`
          *,
          sale_items (
            *,
            products ( price1, price2, price3, price4, price5 )
          )
        `)
        .order('created_at', { ascending: false })
        .range(from, to));

      const formattedSales: Sale[] = data.map(item => ({
        id: item.id,
        client_id: item.client_id,
        client_name: item.client_name,
        date: item.date,
        created_at: item.created_at,
        total: item.total,
        amount_for_total: item.amount_for_total, // For anticipo/vale payments, only this amount counts as new revenue
        status: item.status,
        payment_method: item.payment_method,
        items: item.sale_items.map((saleItem: any) => ({
          product_id: saleItem.product_id,
          product_name: saleItem.product_name,
          quantity: saleItem.quantity,
          price: saleItem.price,
          total: saleItem.total,
          ...(Number(saleItem.tara) > 0 ? { tara: Number(saleItem.tara) } : {}),
          ...(Number(saleItem.cajas) > 0 ? { cajas: Number(saleItem.cajas) } : {}),
          // Nivel de precio guardado; en ventas anteriores se deduce comparando con los precios del producto.
          price_level: resolvePriceLevel(
            saleItem.price,
            saleItem.products ? [saleItem.products.price1, saleItem.products.price2, saleItem.products.price3, saleItem.products.price4, saleItem.products.price5] : [],
            saleItem.price_level
          )
        }))
      }));

      setSales(formattedSales);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching sales');
    } finally {
      setLoading(false);
    }
  };

  const createSale = async (saleData: Omit<Sale, 'id'>) => {
    try {
      // Create the sale
      const { data: saleRecord, error: saleError } = await supabase
        .from('sales')
        .insert([{
          client_id: saleData.client_id,
          client_name: saleData.client_name,
          date: saleData.date,
          total: saleData.total,
          status: saleData.status
        }])
        .select()
        .single();

      if (saleError) throw saleError;

      // Create sale items
      const saleItems = saleData.items.map(item => ({
        sale_id: saleRecord.id,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        price: item.price,
        total: item.total
      }));

      const { error: itemsError } = await supabase
        .from('sale_items')
        .insert(saleItems);

      if (itemsError) throw itemsError;

      const newSale: Sale = {
        id: saleRecord.id,
        client_id: saleRecord.client_id,
        client_name: saleRecord.client_name,
        date: saleRecord.date,
        total: saleRecord.total,
        status: saleRecord.status,
        items: saleData.items
      };

      setSales(prev => [newSale, ...prev]);
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return newSale;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error creating sale');
    }
  };

  const updateSaleStatus = async (id: string, status: Sale['status']) => {
    try {
      const { data, error } = await supabase
        .from('sales')
        .update({ status })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      setSales(prev => prev.map(s => s.id === id ? { ...s, status } : s));
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return data;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error updating sale status');
    }
  };

  const updateSale = async (id: string, updates: Partial<Sale>) => {
    try {
      const { data, error } = await supabase
        .from('sales')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      // Update local state
      setSales(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return data;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error updating sale');
    }
  };
  useEffect(() => {
    fetchSales();
    
    // Listen for manual sync events
    const handleRefresh = () => {
      fetchSales();
    };
    
    // Listen for real-time updates from POS
    const handlePOSUpdate = () => {
      fetchSales();
    };
    
    // Listen for manual sync from header
    const handleManualSync = () => {
      fetchSales();
    };
    
    window.addEventListener('refreshData', handleRefresh);
    window.addEventListener('posDataUpdate', handlePOSUpdate);
    window.addEventListener('manualSync', handleManualSync);
    
    return () => {
      window.removeEventListener('refreshData', handleRefresh);
      window.removeEventListener('posDataUpdate', handlePOSUpdate);
      window.removeEventListener('manualSync', handleManualSync);
    };
  }, []);

  return {
    sales,
    loading,
    error,
    createSale,
    updateSaleStatus,
    updateSale,
    refetch: fetchSales
  };
}