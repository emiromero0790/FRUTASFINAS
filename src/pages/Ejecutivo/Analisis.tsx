import React, { useMemo, useState } from 'react';
import { Card } from '../../components/Common/Card';
import { useProducts } from '../../hooks/useProducts';
import { supabase } from '../../lib/supabase';
import { getMexicoCityDateString } from '../../utils/timezone';
import { fetchAll } from '../../utils/fetchAll';
import { TrendingUp, TrendingDown, DollarSign, BarChart3, Package } from 'lucide-react';

type Periodo = 'mes' | 'trimestre' | 'año';

interface SaleItemRow { product_id: string | null; product_name: string; quantity: number; total: number }
interface SaleRow { id: string; date: string; total: number; status: string; sale_items: SaleItemRow[] }
interface ExpenseRow { amount: number; category: string; date: string }

const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Rango del periodo actual y del periodo anterior del mismo tamaño (fechas YYYY-MM-DD). */
function periodRanges(periodo: Periodo) {
  const [y, m] = getMexicoCityDateString().split('-').map(Number);
  const months = periodo === 'mes' ? 1 : periodo === 'trimestre' ? 3 : 12;
  const startMonth = periodo === 'mes' ? m - 1 : periodo === 'trimestre' ? Math.floor((m - 1) / 3) * 3 : 0;
  const start = new Date(y, startMonth, 1);
  const end = new Date(y, startMonth + months, 0);
  const prevStart = new Date(y, startMonth - months, 1);
  const prevEnd = new Date(y, startMonth, 0);
  return { start: ymd(start), end: ymd(end), prevStart: ymd(prevStart), prevEnd: ymd(prevEnd) };
}

export function AnalisisResultados() {
  const { products } = useProducts();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [prevSalesTotal, setPrevSalesTotal] = useState(0);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const range = useMemo(() => periodRanges(periodo), [periodo]);

  React.useEffect(() => {
    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const [current, previous, expenseRows] = await Promise.all([
          fetchAll<SaleRow>((from, to) => supabase
            .from('sales')
            .select('id, date, total, status, sale_items(product_id, product_name, quantity, total)')
            .in('status', ['paid', 'pending'])
            .gte('date', range.start).lte('date', range.end)
            .order('date').range(from, to)),
          fetchAll<{ total: number }>((from, to) => supabase
            .from('sales')
            .select('total')
            .in('status', ['paid', 'pending'])
            .gte('date', range.prevStart).lte('date', range.prevEnd)
            .range(from, to)),
          fetchAll<ExpenseRow>((from, to) => supabase
            .from('expenses')
            .select('amount, category, date')
            .gte('date', range.start).lte('date', range.end)
            .range(from, to))
        ]);
        setSales(current);
        setPrevSalesTotal(previous.reduce((sum, s) => sum + Number(s.total || 0), 0));
        setExpenses(expenseRows);
      } catch (err) {
        console.error('Error loading analysis:', err);
        setLoadError(err instanceof Error ? err.message : 'Error al cargar los datos');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [range]);

  const costById = useMemo(() => new Map(products.map(p => [p.id, Number(p.cost || 0)])), [products]);

  const totalVentas = sales.reduce((sum, s) => sum + Number(s.total || 0), 0);
  const totalGastos = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  // Costo de lo vendido con el costo actual de cada producto (aproximado).
  const costoVendido = sales.reduce((sum, s) => sum + (s.sale_items || []).reduce(
    (acc, item) => acc + Number(item.quantity || 0) * (item.product_id ? costById.get(item.product_id) || 0 : 0), 0), 0);
  const utilidadBruta = totalVentas - costoVendido;
  const margenBruto = totalVentas > 0 ? (utilidadBruta / totalVentas) * 100 : 0;
  const crecimiento = prevSalesTotal > 0 ? ((totalVentas - prevSalesTotal) / prevSalesTotal) * 100 : null;

  const dias = Math.max(1, new Set(sales.map(s => s.date)).size);
  const valorInventario = products.reduce((sum, p) => sum + Math.max(0, p.stock) * Number(p.cost || 0), 0);

  const categorias = Object.entries(expenses.reduce((acc, e) => {
    const key = e.category || 'Sin categoría';
    acc[key] = (acc[key] || 0) + Number(e.amount || 0);
    return acc;
  }, {} as Record<string, number>))
    .map(([categoria, monto]) => ({ categoria, monto, porcentaje: totalGastos > 0 ? (monto / totalGastos) * 100 : 0 }))
    .sort((a, b) => b.monto - a.monto);

  const topProductos = Object.values(sales.reduce((acc, s) => {
    for (const item of s.sale_items || []) {
      const key = item.product_id || item.product_name;
      const row = acc[key] || (acc[key] = { nombre: item.product_name, cantidad: 0, importe: 0, costo: 0 });
      row.cantidad += Number(item.quantity || 0);
      row.importe += Number(item.total || 0);
      row.costo += Number(item.quantity || 0) * (item.product_id ? costById.get(item.product_id) || 0 : 0);
    }
    return acc;
  }, {} as Record<string, { nombre: string; cantidad: number; importe: number; costo: number }>))
    .sort((a, b) => b.importe - a.importe)
    .slice(0, 8);

  const etiquetaPeriodo = periodo === 'mes' ? 'mes' : periodo === 'trimestre' ? 'trimestre' : 'año';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Análisis de Resultados</h1>
          <p className="text-sm text-gray-500">Del {range.start} al {range.end}. Ventas cobradas (contado y crédito).</p>
        </div>
        <select
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value as Periodo)}
          className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="mes">Este Mes</option>
          <option value="trimestre">Este Trimestre</option>
          <option value="año">Este Año</option>
        </select>
      </div>

      {loadError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          No se pudieron cargar los datos: {loadError}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            <Card title="Ventas del periodo">
              <div className="flex items-center">
                <div className="p-3 bg-green-100 rounded-lg mr-4">
                  <DollarSign className="h-8 w-8 text-green-600" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-green-600">{money(totalVentas)}</div>
                  <div className={`text-sm flex items-center ${crecimiento !== null && crecimiento < 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {crecimiento === null ? 'Sin ventas en el periodo anterior' : (
                      <>
                        {crecimiento >= 0 ? <TrendingUp size={16} className="mr-1" /> : <TrendingDown size={16} className="mr-1" />}
                        {crecimiento >= 0 ? '+' : ''}{crecimiento.toFixed(1)}% vs {etiquetaPeriodo} anterior
                      </>
                    )}
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Costo de lo vendido">
              <div className="flex items-center">
                <div className="p-3 bg-orange-100 rounded-lg mr-4">
                  <Package className="h-8 w-8 text-orange-600" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-orange-600">{money(costoVendido)}</div>
                  <div className="text-sm text-gray-600">Con el costo actual de cada producto</div>
                </div>
              </div>
            </Card>

            <Card title="Utilidad bruta">
              <div className="flex items-center">
                <div className="p-3 bg-blue-100 rounded-lg mr-4">
                  <BarChart3 className="h-8 w-8 text-blue-600" />
                </div>
                <div>
                  <div className={`text-2xl font-bold ${utilidadBruta >= 0 ? 'text-blue-600' : 'text-red-600'}`}>{money(utilidadBruta)}</div>
                  <div className="text-sm text-gray-600">Margen: {margenBruto.toFixed(1)}%</div>
                </div>
              </div>
            </Card>

            <Card title="Gastos del periodo">
              <div className="flex items-center">
                <div className="p-3 bg-red-100 rounded-lg mr-4">
                  <TrendingDown className="h-8 w-8 text-red-600" />
                </div>
                <div>
                  <div className="text-2xl font-bold text-red-600">{money(totalGastos)}</div>
                  <div className="text-sm text-gray-600">
                    {totalVentas > 0 ? `${((totalGastos / totalVentas) * 100).toFixed(1)}% de las ventas` : 'Sin ventas en el periodo'}
                  </div>
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="Resumen del periodo">
              <div className="space-y-3">
                <div className="flex justify-between"><span className="text-gray-600">Ventas</span><span className="font-bold text-green-600">{money(totalVentas)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">Costo de lo vendido</span><span className="font-bold text-orange-600">-{money(costoVendido)}</span></div>
                <div className="flex justify-between border-t pt-2"><span className="text-gray-900 font-semibold">Utilidad bruta</span><span className="font-bold">{money(utilidadBruta)}</span></div>
                <div className="flex justify-between"><span className="text-gray-600">Gastos registrados</span><span className="font-bold text-red-600">-{money(totalGastos)}</span></div>
                <p className="text-xs text-gray-500">
                  Los gastos incluyen las compras de mercancía registradas en Contabilidad; por eso no se restan de nuevo al costo.
                </p>
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <div className="bg-gray-50 p-3 rounded-lg text-center">
                    <div className="text-xl font-bold text-blue-600">{sales.length}</div>
                    <div className="text-sm text-gray-600">Ventas</div>
                  </div>
                  <div className="bg-gray-50 p-3 rounded-lg text-center">
                    <div className="text-xl font-bold text-yellow-600">{money(totalVentas / dias)}</div>
                    <div className="text-sm text-gray-600">Promedio por día con ventas</div>
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Distribución de Gastos">
              <div className="space-y-4">
                {categorias.length === 0 && <p className="text-sm text-gray-500">Sin gastos en el periodo.</p>}
                {categorias.map((categoria, index) => (
                  <div key={categoria.categoria} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-gray-700">{categoria.categoria}</span>
                      <span className="text-sm text-gray-600">{money(categoria.monto)} ({categoria.porcentaje.toFixed(1)}%)</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div
                        className={`h-2 rounded-full ${index === 0 ? 'bg-red-500' : index === 1 ? 'bg-orange-500' : index === 2 ? 'bg-yellow-500' : 'bg-blue-500'}`}
                        style={{ width: `${categoria.porcentaje}%` }}
                      ></div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="Productos más vendidos del periodo">
              <div className="space-y-3">
                {topProductos.length === 0 && <p className="text-sm text-gray-500">Sin ventas en el periodo.</p>}
                {topProductos.map(p => (
                  <div key={p.nombre} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                    <div>
                      <div className="font-medium text-gray-900">{p.nombre}</div>
                      <div className="text-sm text-gray-500">{p.cantidad.toLocaleString('es-MX', { maximumFractionDigits: 3 })} vendidos</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-green-600">{money(p.importe)}</div>
                      <div className="text-xs text-gray-500">
                        Margen {p.importe > 0 ? (((p.importe - p.costo) / p.importe) * 100).toFixed(1) : '0.0'}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card title="Inventario">
              <div className="space-y-3">
                <div className="bg-blue-50 p-4 rounded-lg">
                  <h4 className="font-semibold text-gray-900 mb-1">Valor del inventario (a costo)</h4>
                  <div className="text-2xl font-bold text-blue-600">{money(valorInventario)}</div>
                </div>
                <div className="flex justify-between p-3 bg-gray-50 rounded-lg">
                  <span className="text-gray-700">Productos activos</span>
                  <span className="font-bold text-blue-600">{products.filter(p => p.status === 'active').length}</span>
                </div>
                <div className="flex justify-between p-3 bg-gray-50 rounded-lg">
                  <span className="text-gray-700">Productos con existencia negativa</span>
                  <span className="font-bold text-red-600">{products.filter(p => p.stock < 0).length}</span>
                </div>
                <div className="flex justify-between p-3 bg-gray-50 rounded-lg">
                  <span className="text-gray-700">Productos con stock bajo (menos de 20)</span>
                  <span className="font-bold text-yellow-600">{products.filter(p => p.stock >= 0 && p.stock < 20).length}</span>
                </div>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
