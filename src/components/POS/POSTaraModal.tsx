import React, { useState, useEffect, useRef } from 'react';
import { X, Package, Scale, Calculator } from 'lucide-react';
import { POSProduct } from '../../types/pos';
import { useTaras } from '../../hooks/useTaras';
import { TaraInfo } from '../../utils/ticketItems';
import { capturedTaraFor } from '../../utils/boxItems';
import { money } from '../../utils/money';

interface POSTaraModalProps {
  product: POSProduct;
  quantity: number;
  priceLevel: 1 | 2 | 3 | 4 | 5;
  client: { default_price_level: 1 | 2 | 3 | 4 | 5 } | null;
  /** Producto que no usa tara: abre con SIN TARA, los kilos de CANTIDAD en el
   *  peso y el cursor en Cantidad de Cajas. */
  sinTaraPorDefecto?: boolean;
  /** Renglón que ya está en el pedido: abre con su peso, tara, cajas y precio
   *  para revisarlo o corregirlo. */
  edit?: {
    quantity: number;
    tara: number;
    cajas: number;
    unitPrice: number;
    priceLevel: 1 | 2 | 3 | 4 | 5;
  };
  onClose: () => void;
  onConfirm: (product: POSProduct, finalQuantity: number, priceLevel: 1 | 2 | 3 | 4 | 5, finalUnitPrice: number, taraInfo: TaraInfo) => void;
}

const SIN_TARA_NOMBRE = 'SIN TARA/VENTA POR PIEZA';
// Se usa mientras cargan las taras (o sin internet); luego se cambia por la de la lista.
const SIN_TARA_LOCAL = { id: 'sin-tara', nombre: SIN_TARA_NOMBRE, peso: 0 };
const esSinTara = (tara: { nombre?: string } | null | undefined) =>
  !!tara && String(tara.nombre || '').trim().toUpperCase().startsWith('SIN TARA');

export function POSTaraModal({ product, quantity, priceLevel, client, sinTaraPorDefecto = false, edit, onClose, onConfirm }: POSTaraModalProps) {
  const { taras, loading: tarasLoading } = useTaras();
  // Al revisar un renglón se parte de la tara que tiene (o SIN TARA si no tiene).
  const [selectedTara, setSelectedTara] = useState<any>(() => {
    if (edit) return capturedTaraFor(edit, []) || SIN_TARA_LOCAL;
    return sinTaraPorDefecto ? SIN_TARA_LOCAL : null;
  });
  // La cantidad escrita en CANTIDAD llega como peso, tenga o no tara el
  // producto (en uno con tara es el Peso Bruto, en kg). Al revisar un renglón,
  // el peso bruto es su peso neto más su tara.
  const [pesoBruto, setPesoBruto] = useState(() => {
    if (edit) return Math.round((edit.quantity + (edit.tara || 0)) * 1000) / 1000;
    return quantity > 0 ? quantity : 0;
  });
  // Texto del campo Cantidad de Cajas: empieza en 1 y, al entrar al campo, el
  // 1 queda seleccionado para que lo que se escriba lo reemplace.
  const [cajasText, setCajasText] = useState(() => {
    if (!edit) return '1';
    const cajas = Math.round(Number(edit.cajas) || 0);
    return String(edit.tara > 0 ? Math.max(1, cajas) : Math.max(0, cajas));
  });
  // SIN TARA también lleva cajas (no descuentan peso) y ahí se permite 0.
  const isSinTara = esSinTara(selectedTara);
  const minCajas = isSinTara ? 0 : 1;
  const cajasEscritas = parseInt(cajasText);
  const cantidadCajas = Number.isNaN(cajasEscritas) ? 1 : Math.max(minCajas, cajasEscritas);
  const [currentPriceLevel, setCurrentPriceLevel] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [taraInputValue, setTaraInputValue] = useState('');
  const taraInputRef = useRef<HTMLInputElement>(null);
  const pesoInputRef = useRef<HTMLInputElement>(null);
  const cajasInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!client) {
      alert('Debe seleccionar un cliente antes de agregar productos');
      onClose();
      return;
    }
    setCurrentPriceLevel(edit ? edit.priceLevel : client.default_price_level);
  }, [client, onClose]);

  useEffect(() => {
    if (sinTaraPorDefecto || edit) return;
    if (!tarasLoading && taras.length > 0 && taraInputRef.current) {
      taraInputRef.current.focus();
    }
  }, [tarasLoading, taras]);

  // Sin tara: el cursor empieza en Cantidad de Cajas con el 1 seleccionado,
  // así lo que se escriba lo reemplaza.
  useEffect(() => {
    if (!sinTaraPorDefecto || edit) return;
    cajasInputRef.current?.focus();
    cajasInputRef.current?.select();
  }, []);

  // Al revisar un renglón el cursor empieza en el peso bruto, seleccionado.
  useEffect(() => {
    if (!edit) return;
    pesoInputRef.current?.focus();
    pesoInputRef.current?.select();
  }, []);

  // Al revisar un renglón, si una sola tara de la lista pesa lo mismo por caja,
  // se muestra con su nombre.
  useEffect(() => {
    if (!edit || selectedTara?.id !== 'tara-capturada' || taras.length === 0) return;
    const deLaLista = capturedTaraFor(edit, taras);
    if (deLaLista && deLaLista.id !== 'tara-capturada') setSelectedTara(deLaLista);
  }, [taras]);

  // Al llegar la lista de taras se usa su SIN TARA en lugar de la provisional.
  useEffect(() => {
    if (selectedTara?.id !== SIN_TARA_LOCAL.id) return;
    const deLaLista = taras.find(esSinTara);
    if (deLaLista) setSelectedTara(deLaLista);
  }, [taras]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      // Enter en el número de tara solo escoge la tara y pasa al peso (ahora el
      // peso ya viene lleno; sin esto, "1 + Enter" cobraría sin revisarlo).
      if (e.key === 'Enter' && e.target === taraInputRef.current) return;
      if (e.key === 'Enter' && selectedTara && pesoBruto > 0) {
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedTara, pesoBruto, cantidadCajas, currentPriceLevel]);

  // 0 cajas solo aplica a SIN TARA: al cambiar a una tara con cajas, vuelve a 1.
  useEffect(() => {
    if (!isSinTara && cajasText.trim() !== '' && parseInt(cajasText) === 0) setCajasText('1');
  }, [isSinTara]);

  const handleTaraInput = (value: string) => {
    setTaraInputValue(value);
    const num = parseInt(value);
    if (!isNaN(num) && num >= 1 && num <= taras.length) {
      setSelectedTara(taras[num - 1]);
      setTimeout(() => {
        pesoInputRef.current?.focus();
        pesoInputRef.current?.select();
      }, 100);
    }
  };

  const handleTaraKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      const num = parseInt(taraInputValue);
      if (!isNaN(num) && num >= 1 && num <= taras.length) {
        setSelectedTara(taras[num - 1]);
        setTaraInputValue('');
        setTimeout(() => {
          pesoInputRef.current?.focus();
          pesoInputRef.current?.select();
        }, 100);
      }
    }
  };

  const pesoTaraTotal = selectedTara && !isSinTara ? selectedTara.peso * cantidadCajas : 0;
  const pesoNeto = pesoBruto - pesoTaraTotal;
  // Al revisar un renglón se respeta su precio (puede estar editado).
  const precioKilo = edit ? edit.unitPrice : (product.prices[`price${currentPriceLevel}`] || 0);
  const precioFinal = pesoNeto * precioKilo;

  if (!client) {
    return null;
  }

  const handleConfirm = () => {
    if (!selectedTara) {
      alert('Selecciona un tipo de tara');
      return;
    }

    if (pesoBruto <= 0 && !isSinTara) {
      alert('El peso bruto debe ser mayor a 0');
      return;
    }

    let finalQuantity: number;
    let finalUnitPrice: number;
    
    if (isSinTara) {
      if (pesoBruto <= 0) {
        alert('Debe ingresar los kilos para venta sin tara');
        return;
      }
      finalQuantity = parseFloat(pesoBruto.toFixed(3));
      finalUnitPrice = precioKilo;
    } else {
      finalQuantity = parseFloat(pesoNeto.toFixed(3));
      finalUnitPrice = precioKilo;
    }
    
    if (finalQuantity <= 0) {
      alert('La cantidad final no puede ser cero o negativa');
      return;
    }

    window.tempTaraData = {
      product,
      finalQuantity,
      currentPriceLevel,
      finalUnitPrice
    };
    
    // Sin tara las cajas se cuentan, pero no descuentan peso.
    const taraInfo: TaraInfo = isSinTara
      ? { tara: 0, cajas: cantidadCajas }
      : { tara: parseFloat(pesoTaraTotal.toFixed(3)), cajas: cantidadCajas };

    onConfirm(product, finalQuantity, currentPriceLevel, finalUnitPrice, taraInfo);
  };

  const handlePriceLevelChange = (level: 1 | 2 | 3 | 4 | 5) => {
    setCurrentPriceLevel(level);
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto mx-4">
        <div className="p-4 border-b border-gray-200 rounded-t-xl flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="flex items-center space-x-2">
            <Scale className="text-orange-500" size={24} />
            <h2 className="text-gray-800 font-bold text-xl">{edit ? 'Revisar Tara' : 'Configuración de Tara'}</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X size={24} />
          </button>
        </div>

        <div className="p-6">
          <div className="bg-gradient-to-r from-orange-50 to-red-50 rounded-lg p-4 mb-6 border border-orange-200">
            <div className="text-gray-800 font-semibold mb-2 text-lg">{product.name}</div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-gray-600">Código:</span>
                <span className="ml-2 font-mono">{product.code}</span>
              </div>
              <div>
                <span className="text-gray-600">Stock disponible:</span>
                <span className="ml-2 font-bold text-green-600">{product.stock} kg</span>
              </div>
              <div>
                <span className="text-gray-600">Precio por kilo:</span>
                <span className="ml-2 font-bold text-blue-600">{money(precioKilo)}</span>
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-gray-900 mb-4 text-lg">Selección de Tara</h3>
              
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Ingresa el número de tara (1-{taras.length})
                </label>
                <input
                  autoComplete="off"
                  ref={taraInputRef}
                  type="text"
                  value={taraInputValue}
                  onChange={(e) => handleTaraInput(e.target.value)}
                  onKeyDown={handleTaraKeyDown}
                  className="w-full px-4 py-3 border-2 border-orange-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-2xl font-mono text-center bg-orange-50"
                  placeholder="Ej: 1, 2, 3..."
                  autoFocus={!sinTaraPorDefecto}
                />
              </div>
              
              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm max-h-64 overflow-y-auto">
                {tarasLoading ? (
                  <div className="p-8 text-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
                    <p className="text-gray-500">Cargando taras...</p>
                  </div>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="text-center p-2 text-gray-700 font-semibold w-12">#</th>
                        <th className="text-left p-2 text-gray-700 font-semibold">Nombre de Tara</th>
                        <th className="text-right p-2 text-gray-700 font-semibold">Peso (KG)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {taras.map((tara, index) => (
                        <tr
                          key={tara.id}
                          className={`border-b border-gray-200 cursor-pointer transition-colors ${
                            selectedTara?.id === tara.id
                              ? 'bg-orange-100 border-orange-300'
                              : 'hover:bg-gray-50'
                          }`}
                          onClick={() => {
                            setSelectedTara(tara);
                            setTaraInputValue('');
                            setTimeout(() => {
                              pesoInputRef.current?.focus();
                              pesoInputRef.current?.select();
                            }, 100);
                          }}
                        >
                          <td className="p-2 text-center">
                            <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full font-bold ${
                              selectedTara?.id === tara.id
                                ? 'bg-orange-500 text-white'
                                : 'bg-gray-200 text-gray-700'
                            }`}>
                              {index + 1}
                            </span>
                          </td>
                          <td className="p-2 font-medium text-gray-900">{tara.nombre}</td>
                          <td className="p-2 text-right font-mono text-gray-700">{tara.peso.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              
              {selectedTara && (
                <div className="mt-3 p-3 bg-orange-100 rounded-lg border border-orange-300">
                  <div className="text-sm text-orange-800">
                    <strong>Seleccionado:</strong> {selectedTara.nombre} ({selectedTara.peso.toFixed(3)} kg)
                  </div>
                </div>
              )}
            </div>

            <div>
              <h3 className="font-semibold text-gray-900 mb-4 text-lg">Configuración de Peso</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    {isSinTara ? 'Kilos a Vender *' : 'Peso Bruto (KG) *'}
                  </label>
                  <input
                    autoComplete="off"
                    ref={pesoInputRef}
                    type="number"
                    step="0.001"
                    value={pesoBruto || ''}
                    onChange={(e) => setPesoBruto(parseFloat(e.target.value) || 0)}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-lg font-mono text-center"
                    placeholder={isSinTara ? 'Ej: 0.5, 1.4, 2.75' : 'Peso bruto'}
                    min="0"
                  />
                  <p className="mt-1 text-xs text-gray-500">Acepta decimales: 0.5, 1.4, 2.75, etc.</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Cantidad de Cajas{isSinTara ? ' (no descuenta peso)' : ''}
                  </label>
                  <input
                    autoComplete="off"
                    ref={cajasInputRef}
                    type="number"
                    value={cajasText}
                    onChange={(e) => setCajasText(e.target.value.replace(/[^0-9]/g, ''))}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.currentTarget.select()}
                    onBlur={() => setCajasText(String(cantidadCajas))}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-lg font-mono text-center"
                    min={minCajas}
                    step="1"
                  />
                </div>

                <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                  <h4 className="font-semibold text-gray-900 mb-3 flex items-center">
                    <Calculator className="w-4 h-4 mr-2 text-blue-600" />
                    Cálculos Automáticos
                  </h4>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Peso Bruto:</span>
                      <span className="font-mono font-bold text-gray-900">{pesoBruto.toFixed(3)} kg</span>
                    </div>
                    {!isSinTara && (
                    <div className="flex justify-between">
                      <span className="text-gray-600">Peso Tara Total:</span>
                      <span className="font-mono font-bold text-red-600">-{pesoTaraTotal.toFixed(3)} kg</span>
                    </div>
                    )}
                    <div className="border-t border-gray-300 pt-2 flex justify-between">
                      <span className="font-semibold text-gray-900">
                        {isSinTara ? 'Kilos a Vender:' : 'Peso Neto:'}
                      </span>
                      <span className={`font-mono font-bold text-lg ${
                        (isSinTara ? pesoBruto : pesoNeto) > 0 ? 'text-green-600' : 'text-red-600'
                      }`}>
                        {(isSinTara ? pesoBruto : pesoNeto).toFixed(3)} kg
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Precio por kilo:</span>
                      <span className="font-mono font-bold text-blue-600">{money(precioKilo)}</span>
                    </div>
                    <div className="border-t border-gray-300 pt-2 flex justify-between">
                      <span className="font-bold text-gray-900 text-lg">Precio Final:</span>
                      <span className="font-mono font-bold text-orange-600 text-xl">
                        {money(isSinTara ? pesoBruto * precioKilo : precioFinal)}
                      </span>
                    </div>
                  </div>
                </div>

                {!isSinTara && pesoNeto <= 0 && pesoBruto > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                    <div className="flex items-center">
                      <X className="w-4 h-4 text-red-600 mr-2" />
                      <span className="text-red-800 font-medium text-sm">
                        El peso neto no puede ser negativo. Verifica el peso bruto y la tara.
                      </span>
                    </div>
                  </div>
                )}

                {(isSinTara ? pesoBruto : pesoNeto) > product.stock && (
                  <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                    <div className="flex items-center">
                      <Package className="w-4 h-4 text-yellow-600 mr-2" />
                      <span className="text-yellow-800 font-medium text-sm">
                        Stock insuficiente. Disponible: {product.stock} kg
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between mt-8 pt-6 border-t border-gray-200">
            <div className="text-sm text-gray-500">
              <kbd className="px-2 py-1 bg-gray-100 rounded border">ESC</kbd> Cancelar | 
              <kbd className="px-2 py-1 bg-gray-100 rounded border ml-2">Enter</kbd> Confirmar
            </div>
            <div className="flex items-center space-x-4">
              <button
                onClick={onClose}
                className="px-6 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg font-medium"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirm}
                disabled={!selectedTara || (!isSinTara && pesoNeto <= 0) || (isSinTara && pesoBruto <= 0)}
                className="px-6 py-3 bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 disabled:bg-gray-400 disabled:cursor-not-allowed text-white rounded-lg font-bold transition-colors shadow-lg"
              >
                {edit ? 'Guardar Cambios' : 'Agregar al Pedido'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
