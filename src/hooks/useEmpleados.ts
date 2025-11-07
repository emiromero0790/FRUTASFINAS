import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Empleado } from '../types';

export function useEmpleados() {
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEmpleados = async () => {
    try {
      setLoading(true);
      setError(null);

      const { data, error: fetchError } = await supabase
        .from('empleados')
        .select('*')
        .order('nombre');

      if (fetchError) throw fetchError;

      const formattedEmpleados: Empleado[] = (data || []).map(emp => ({
        id: emp.id,
        nombre: emp.nombre,
        apellido_paterno: emp.apellido_paterno,
        apellido_materno: emp.apellido_materno || undefined,
        rfc: emp.rfc || undefined,
        curp: emp.curp || undefined,
        empresa: emp.empresa || undefined,
        puesto: emp.puesto || undefined,
        telefono: emp.telefono || undefined,
        usuario_asociado: emp.usuario_asociado || undefined,
        created_at: emp.created_at,
        updated_at: emp.updated_at
      }));

      setEmpleados(formattedEmpleados);
    } catch (err) {
      console.error('Error fetching empleados:', err);
      setError(err instanceof Error ? err.message : 'Error fetching empleados');
    } finally {
      setLoading(false);
    }
  };

  const createEmpleado = async (empleadoData: Omit<Empleado, 'id' | 'created_at' | 'updated_at'>): Promise<Empleado> => {
    try {
      const { data, error: createError } = await supabase
        .from('empleados')
        .insert([{
          nombre: empleadoData.nombre,
          apellido_paterno: empleadoData.apellido_paterno,
          apellido_materno: empleadoData.apellido_materno || null,
          rfc: empleadoData.rfc || null,
          curp: empleadoData.curp || null,
          empresa: empleadoData.empresa || null,
          puesto: empleadoData.puesto || null,
          telefono: empleadoData.telefono || null,
          usuario_asociado: empleadoData.usuario_asociado || null
        }])
        .select()
        .single();

      if (createError) throw createError;

      const newEmpleado: Empleado = {
        id: data.id,
        nombre: data.nombre,
        apellido_paterno: data.apellido_paterno,
        apellido_materno: data.apellido_materno || undefined,
        rfc: data.rfc || undefined,
        curp: data.curp || undefined,
        empresa: data.empresa || undefined,
        puesto: data.puesto || undefined,
        telefono: data.telefono || undefined,
        usuario_asociado: data.usuario_asociado || undefined,
        created_at: data.created_at,
        updated_at: data.updated_at
      };

      setEmpleados(prev => [newEmpleado, ...prev]);

      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }

      return newEmpleado;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error creating empleado');
    }
  };

  const updateEmpleado = async (id: string, updates: Partial<Omit<Empleado, 'id' | 'created_at' | 'updated_at'>>): Promise<void> => {
    try {
      const { data, error: updateError } = await supabase
        .from('empleados')
        .update({
          nombre: updates.nombre,
          apellido_paterno: updates.apellido_paterno,
          apellido_materno: updates.apellido_materno || null,
          rfc: updates.rfc || null,
          curp: updates.curp || null,
          empresa: updates.empresa || null,
          puesto: updates.puesto || null,
          telefono: updates.telefono || null,
          usuario_asociado: updates.usuario_asociado || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)
        .select()
        .single();

      if (updateError) throw updateError;

      const updatedEmpleado: Empleado = {
        id: data.id,
        nombre: data.nombre,
        apellido_paterno: data.apellido_paterno,
        apellido_materno: data.apellido_materno || undefined,
        rfc: data.rfc || undefined,
        curp: data.curp || undefined,
        empresa: data.empresa || undefined,
        puesto: data.puesto || undefined,
        telefono: data.telefono || undefined,
        usuario_asociado: data.usuario_asociado || undefined,
        created_at: data.created_at,
        updated_at: data.updated_at
      };

      setEmpleados(prev => prev.map(emp => emp.id === id ? updatedEmpleado : emp));

      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error updating empleado');
    }
  };

  const deleteEmpleado = async (id: string): Promise<void> => {
    try {
      // Hard delete - remove from database
      const { error: deleteError } = await supabase
        .from('empleados')
        .delete()
        .eq('id', id);

      if (deleteError) throw deleteError;
      
      // Remove from local state
      setEmpleados(prev => prev.filter(emp => emp.id !== id));

      // Trigger automatic sync
      if (window.triggerSync) {
        window.triggerSync();
      }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Error deleting empleado');
    }
  };

  useEffect(() => {
    fetchEmpleados();
  }, []);

  return {
    empleados,
    loading,
    error,
    fetchEmpleados,
    createEmpleado,
    updateEmpleado,
    deleteEmpleado
  };
}
