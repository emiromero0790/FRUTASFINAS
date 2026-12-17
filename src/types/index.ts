export interface User {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Gerente' | 'Empleado';
  avatar?: string;
  // Permisos del sistema
  permiso_corte_normal?: boolean;
  permiso_des_reimpresion_remisiones?: boolean;
  permiso_cancelaciones?: boolean;
  permiso_cobro_directo?: boolean;
  permiso_precio_libre?: boolean;
  permiso_venta_sin_existencia?: boolean;
  permiso_ventas_credito?: boolean;
  permiso_ventas_especiales?: boolean;
  permiso_antipos?: boolean;
  permiso_ver_imprimir_cortes?: boolean;
  permiso_agregar_clientes?: boolean;
  editar_ventas_pagadas?: boolean;
}

export interface Product {
  id: string;
  name: string;
  code: string;
  line: string;
  subline: string;
  unit: string;
  stock: number; // Now supports decimal values
  cost: number;
  price1?: number;
  price2?: number;
  price3?: number;
  price4?: number;
  price5?: number;
  tara?: boolean;
  status: 'active' | 'disabled';
}

export interface Supplier {
  id: string;
  name: string;
  rfc: string;
  address: string;
  phone: string;
  email: string;
  contact: string;
}

export interface Client {
  id: string;
  name: string;
  rfc: string;
  address: string;
  phone: string;
  email: string;
  zone: string;
  credit_limit: number;
  balance: number;
  default_price_level?: 1 | 2 | 3 | 4 | 5;
}

export interface Sale {
  id: string;
  client_id: string;
  client_name: string;
  date: string;
  created_at?: string;
  total: number;
  amount_for_total?: number; // For anticipo/vale payments, only this amount counts as new revenue
  payment_method?: string;
  status: 'pending' | 'paid' | 'overdue' | 'saved';
  items: SaleItem[];
}

export interface SaleItem {
  product_id: string;
  product_name: string;
  quantity: number;
  price: number;
  total: number;
  /** Nivel de precio usado (1-5); null si fue un precio especial. */
  price_level?: number | null;
  /** Kilos de tara del renglón, si se capturó con tara. */
  tara?: number;
  /** Cajas del renglón, si se capturó con tara. */
  cajas?: number;
}

export interface Expense {
  id: string;
  concept: string;
  amount: number;
  date: string;
  category: string;
  bank_account: string;
  description: string;
}

export interface InventoryMovement {
  id: string;
  product_id: string;
  product_name: string;
  type: 'entrada' | 'salida' | 'ajuste' | 'merma';
  quantity: number;
  date: string;
  reference: string;
  user: string;
  created_at?: string;
  /** Existencia después de este movimiento (Kardex de un solo producto). */
  saldo?: number;
}

export type PuestoEmpleado = 
  | 'AUXILIAR ADMINISTRATIVO'
  | 'AUXILIAR PRODUCCION'
  | 'CHOFER'
  | 'DIRECTOR'
  | 'GERENTE'
  | 'JEFE DE DEPARTAMENTO'
  | 'OPERADOR'
  | 'SUPERVISOR'
  | 'VENDEDOR';

export interface Empleado {
  id: string;
  nombre: string;
  apellido_paterno: string;
  apellido_materno?: string;
  rfc?: string;
  curp?: string;
  empresa?: string;
  puesto?: PuestoEmpleado;
  telefono?: string;
  usuario_asociado?: string;
  created_at?: string;
  updated_at?: string;
}