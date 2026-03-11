import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Product } from '../types';

export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchProducts = async () => {
    try {
      setLoading(true);
      const PAGE_SIZE = 1000;
      let allRaw: any[] = [];
      let page = 0;
      let hasMore = true;

      while (hasMore) {
        const from = page * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;

        const { data, error } = await supabase
          .from('products')
          .select('*')
          .order('name', { ascending: true })
          .range(from, to);

        if (error) throw error;

        allRaw = allRaw.concat(data || []);
        hasMore = (data?.length ?? 0) === PAGE_SIZE;
        page++;
      }

      const formattedProducts: Product[] = allRaw.map(item => ({
        id: item.id,
        name: item.name || '',
        code: item.code || '',
        line: item.line || '',
        subline: item.subline || '',
        unit: item.unit || '',
        stock: Number(item.stock) || 0,
        cost: Number(item.cost) || 0,
        price1: Number(item.price1) || Number(item.price) || 0,
        price2: Number(item.price2) || Number(item.price1) || 0,
        price3: Number(item.price3) || Number(item.price1) || 0,
        price4: Number(item.price4) || Number(item.price1) || 0,
        price5: Number(item.price5) || Number(item.price1) || 0,
        tara: item.tara || false,
        status: item.status || ''
      }));

      setProducts(formattedProducts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching products');
    } finally {
      setLoading(false);
    }
  };

  const createProduct = async (productData: Omit<Product, 'id'>) => {
    try {
      const { data, error } = await supabase
        .from('products')
        .insert([productData])
        .select()
        .single();

      if (error) throw error;

      const newProduct: Product = {
        id: data.id,
        name: data.name,
        code: data.code,
        line: data.line,
        subline: data.subline,
        unit: data.unit,
        stock: Number(data.stock) || 0,
        cost: Number(data.cost) || 0,
        price1: Number(data.price1) || Number(data.price) || 0,
        price2: Number(data.price2) || 0,
        price3: Number(data.price3) || 0,
        price4: Number(data.price4) || 0,
        price5: Number(data.price5) || 0,
        tara: data.tara || false,
        status: data.status
      };

      // Create stock_almacenes entries for all warehouses with stock = 0
      const { data: warehouses, error: warehousesError } = await supabase
        .from('almacenes')
        .select('id');

      if (!warehousesError && warehouses && warehouses.length > 0) {
        const stockEntries = warehouses.map((wh: { id: string }) => ({
          product_id: data.id,
          almacen_id: wh.id,
          stock: 0
        }));
        const { error: stockError } = await supabase
          .from('stock_almacenes')
          .insert(stockEntries);
        if (stockError) {
          console.error('Error creating stock_almacenes entries:', stockError);
        }
      }

      setProducts(prev => [newProduct, ...prev]);
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return newProduct;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error creating product');
    }
  };

  const updateProduct = async (id: string, productData: Partial<Product>) => {
    try {
      const { data, error } = await supabase
        .from('products')
        .update(productData)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      const updatedProduct: Product = {
        id: data.id,
        name: data.name,
        code: data.code,
        line: data.line,
        subline: data.subline,
        unit: data.unit,
        stock: Number(data.stock) || 0,
        cost: Number(data.cost) || 0,
        price1: Number(data.price1) || Number(data.price) || 0,
        price2: Number(data.price2) || 0,
        price3: Number(data.price3) || 0,
        price4: Number(data.price4) || 0,
        price5: Number(data.price5) || 0,
        tara: data.tara || false,
        status: data.status
      };

      setProducts(prev => prev.map(p => p.id === id ? updatedProduct : p));
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
      
      return updatedProduct;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error updating product');
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      const { error } = await supabase
        .from('products')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setProducts(prev => prev.filter(p => p.id !== id));
      
      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error deleting product');
    }
  };

  useEffect(() => {
    fetchProducts();
    
    // Listen for manual sync events
    const handleRefresh = () => {
      fetchProducts();
    };
    
    window.addEventListener('refreshData', handleRefresh);
    return () => window.removeEventListener('refreshData', handleRefresh);
  }, []);

  return {
    products,
    loading,
    error,
    createProduct,
    updateProduct,
    deleteProduct,
    refetch: fetchProducts
  };
}