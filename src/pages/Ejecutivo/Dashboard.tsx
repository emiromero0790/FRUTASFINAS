import React, { useState } from 'react';
import { Card } from '../../components/Common/Card';
import { useProducts } from '../../hooks/useProducts';
import { supabase } from '../../lib/supabase';
import { formatDateMX, getMexicoCityDateString } from '../../utils/timezone';
import { fetchAll } from '../../utils/fetchAll';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Package,
  ShoppingCart,
  AlertTriangle,
  Wallet
} from 'lucide-react';

interface SaleRow { id: string; client_name: string; date: string; total: number; status: string; created_at: string }
interface ExpenseRow { id: string; concept: string; category: string; amount: number; date: string }

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Ventas cobradas (contado o crédito). Un pedido guardado todavía no es venta. */
const isRealSale = (s: SaleRow) => s.status === 'paid' || s.status === 'pending';

export function Dashboard() {
  const { products, loading: productsLoading } = useProducts();

  const [sales, setSales] = useState<SaleRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [anticipos, setAnticipos] = useState(0);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  React.useEffect(() => {
    const load = async () => {
      try {
        const [salesRows, expenseRows, advanceRows] = await Promise.all([
          fetchAll<SaleRow>((from, to) => supabase
            .from('sales')
            .select('id, client_name, date, total, status, created_at')
            .in('status', ['paid', 'pending'])
            .order('created_at', { ascending: false })
            .range(from, to)),
          fetchAll<ExpenseRow>((from, to) => supabase
            .from('expenses')
            .select('id, concept, category, amount, date')
            .order('date', { ascending: false })
            .range(from, to)),
          fetchAll<{ monto: number }>((from, to) => supabase
            .from('cash_movements')
            .select('monto')
            .eq('cargo', 'Anticipo de Cliente')
            .neq('estatus', false)
            .range(from, to))
        ]);
        setSales(salesRows.filter(isRealSale));
        setExpenses(expenseRows);
        setAnticipos(advanceRows.reduce((sum, m) => sum + Math.abs(Number(m.monto || 0)), 0));
      } catch (err) {
        console.error('Error loading dashboard:', err);
        setLoadError(err instanceof Error ? err.message : 'Error al cargar los datos');
      } finally {
        setLoadingData(false);
      }
    };
    load();
  }, []);

  if (productsLoading || loadingData) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  // Ventas: total de lo vendido (contado y crédito). Los anticipos son dinero que el
  // cliente dejó a cuenta: se muestran aparte y no se suman, porque cuando se usan
  // ya forman parte de una venta.
  const totalVentas = sales.reduce((sum, s) => sum + Number(s.total || 0), 0);
  // Gastos: solo lo registrado en Contabilidad > Gastos (ahí llegan también los gastos
  // y pagos a proveedor del punto de venta). Un depósito al banco no es gasto.
  const totalGastos = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const diferencia = totalVentas - totalGastos;
  const margen = totalVentas > 0 ? (diferencia / totalVentas) * 100 : 0;

  // Últimos 6 meses con datos reales.
  const today = getMexicoCityDateString();
  const [year, month] = today.split('-').map(Number);
  const monthKeys = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(year, month - 1 - (5 - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const byMonth = monthKeys.map(key => ({
    key,
    label: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}`,
    ventas: sales.filter(s => (s.date || '').startsWith(key)).reduce((sum, s) => sum + Number(s.total || 0), 0),
    gastos: expenses.filter(e => (e.date || '').startsWith(key)).reduce((sum, e) => sum + Number(e.amount || 0), 0)
  }));
  const maxMonth = Math.max(1, ...byMonth.map(m => Math.max(m.ventas, m.gastos)));
  const thisMonth = byMonth[byMonth.length - 1];
  const lastMonth = byMonth[byMonth.length - 2];
  const gastoChange = lastMonth.gastos > 0 ? ((thisMonth.gastos - lastMonth.gastos) / lastMonth.gastos) * 100 : null;
  const ventasHoy = sales.filter(s => s.date === today);

  const productosStockBajo = products.filter(p => p.stock < 20);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl lg:text-2xl font-bold text-gray-900">Dashboard Ejecutivo</h1>
        <div className="text-xs lg:text-sm text-gray-500">
          Última actualización: {new Date().toLocaleString('es-MX')}
        </div>
      </div>

      {loadError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          No se pudieron cargar todos los datos: {loadError}
        </div>
      )}

      {/* KPIs Principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
        <Card title="Ventas Totales">
          <div className="flex items-center">
            <div className="p-2 lg:p-3 bg-green-100 rounded-lg mr-3 lg:mr-4">
              <DollarSign className="h-8 w-8 text-green-600" />
            </div>
            <div>
              <div className="text-xl lg:text-3xl font-bold text-gray-900">{money(totalVentas)}</div>
              <div className="text-xs lg:text-sm text-green-600">
                {sales.length} ventas (contado y crédito)
              </div>
            </div>
          </div>
        </Card>

        <Card title="Gastos Totales">
          <div className="flex items-center">
            <div className="p-2 lg:p-3 bg-red-100 rounded-lg mr-3 lg:mr-4">
              <TrendingDown className="h-8 w-8 text-red-600" />
            </div>
            <div>
              <div className="text-xl lg:text-3xl font-bold text-gray-900">{money(totalGastos)}</div>
              <div className="text-xs lg:text-sm text-red-600">
                {gastoChange === null
                  ? `Este mes: ${money(thisMonth.gastos)}`
                  : `Este mes: ${money(thisMonth.gastos)} (${gastoChange >= 0 ? '+' : ''}${gastoChange.toFixed(1)}% vs mes anterior)`}
              </div>
            </div>
          </div>
        </Card>

        <Card title="Ventas menos gastos">
          <div className="flex items-center">
            <div className="p-2 lg:p-3 bg-blue-100 rounded-lg mr-3 lg:mr-4">
              <TrendingUp className="h-8 w-8 text-blue-600" />
            </div>
            <div>
              <div className="text-xl lg:text-3xl font-bold text-gray-900">{money(diferencia)}</div>
              <div className="text-xs lg:text-sm text-blue-600">
                {margen.toFixed(1)}% de las ventas
              </div>
            </div>
          </div>
        </Card>

        <Card title="Anticipos de clientes">
          <div className="flex items-center">
            <div className="p-2 lg:p-3 bg-teal-100 rounded-lg mr-3 lg:mr-4">
              <Wallet className="h-8 w-8 text-teal-600" />
            </div>
            <div>
              <div className="text-xl lg:text-3xl font-bold text-gray-900">{money(anticipos)}</div>
              <div className="text-xs lg:text-sm text-gray-600">
                Recibidos; no se suman a las ventas
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Gráficos y Alertas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        <div className="lg:col-span-2">
          <Card title="Ventas vs Gastos (últimos 6 meses)">
            <div className="h-48 lg:h-64 bg-gray-50 rounded-lg p-3 lg:p-4">
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-end mb-4 space-x-4 text-xs">
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-green-500 rounded mr-1"></div>
                    <span>Ventas</span>
                  </div>
                  <div className="flex items-center">
                    <div className="w-3 h-3 bg-red-500 rounded mr-1"></div>
                    <span>Gastos</span>
                  </div>
                </div>

                <div className="flex-1 flex items-end justify-between space-x-2">
                  {byMonth.map(m => (
                    <div key={m.key} className="flex-1 flex flex-col items-center">
                      <div className="w-full flex justify-center space-x-1 mb-2" style={{ height: '120px' }}>
                        <div className="flex flex-col justify-end">
                          <div
                            className="bg-green-500 rounded-t w-3 lg:w-4"
                            style={{ height: `${(m.ventas / maxMonth) * 100}%` }}
                            title={`Ventas ${m.label}: ${money(m.ventas)}`}
                          ></div>
                        </div>
                        <div className="flex flex-col justify-end">
                          <div
                            className="bg-red-500 rounded-t w-3 lg:w-4"
                            style={{ height: `${(m.gastos / maxMonth) * 100}%` }}
                            title={`Gastos ${m.label}: ${money(m.gastos)}`}
                          ></div>
                        </div>
                      </div>
                      <span className="text-xs text-gray-600">{m.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 lg:mt-6 grid grid-cols-2 gap-3 lg:gap-4">
              <div className="bg-green-50 p-4 rounded-lg">
                <p className="text-xs lg:text-sm text-gray-600">Ventas de este mes</p>
                <p className="text-lg lg:text-xl font-bold text-green-600">{money(thisMonth.ventas)}</p>
              </div>
              <div className="bg-red-50 p-4 rounded-lg">
                <p className="text-xs lg:text-sm text-gray-600">Gastos de este mes</p>
                <p className="text-lg lg:text-xl font-bold text-red-600">{money(thisMonth.gastos)}</p>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Alertas y Notificaciones">
            <div className="space-y-4">
              {productosStockBajo.length > 0 && (
                <div className="flex items-start space-x-3 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
                  <AlertTriangle className="h-5 w-5 text-yellow-600 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-yellow-800">Stock Bajo</p>
                    <p className="text-xs text-yellow-700">
                      {productosStockBajo.length} productos con stock menor a 20 unidades
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-start space-x-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                <ShoppingCart className="h-5 w-5 text-blue-600 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-blue-800">Ventas de hoy</p>
                  <p className="text-xs text-blue-700">
                    {ventasHoy.length} ventas por {money(ventasHoy.reduce((sum, s) => sum + Number(s.total || 0), 0))}
                  </p>
                </div>
              </div>

              <div className="flex items-start space-x-3 p-3 bg-purple-50 border border-purple-200 rounded-lg">
                <Package className="h-5 w-5 text-purple-600 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-purple-800">Productos activos</p>
                  <p className="text-xs text-purple-700">
                    {products.filter(p => p.status === 'active').length} de {products.length}
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Resumen de Operaciones */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
        <Card title="Ventas Recientes">
          <div className="space-y-3">
            {sales.slice(0, 3).map(sale => (
              <div key={sale.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <div className="font-medium text-gray-900">{sale.client_name}</div>
                  <div className="text-sm text-gray-500">{formatDateMX(sale.date)}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-green-600">{money(Number(sale.total || 0))}</div>
                  <div className={`text-xs ${sale.status === 'paid' ? 'text-green-600' : 'text-yellow-600'}`}>
                    {sale.status === 'paid' ? 'Pagado' : 'Crédito con saldo'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Gastos Recientes">
          <div className="space-y-3">
            {expenses.slice(0, 3).map(expense => (
              <div key={expense.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <div className="font-medium text-gray-900">{expense.concept}</div>
                  <div className="text-sm text-gray-500">{expense.category}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-red-600">{money(Number(expense.amount || 0))}</div>
                  <div className="text-xs text-gray-500">{formatDateMX(expense.date)}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
