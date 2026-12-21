import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, Package, Edit } from 'lucide-react';
import { POSProduct } from '../../types/pos';
import { POSEditItemModal } from './POSEditItemModal';
import { normalizeSearchText, searchWords, containsAllWords } from '../../utils/textSearch';
import { money } from '../../utils/money';

interface POSProductPanelProps {
  products: POSProduct[];
  searchTerm: string;
  quantity: number;
  selectedPriceLevel: 1 | 2 | 3 | 4 | 5;
  onSearchChange: (term: string) => void;
  onQuantityChange: (quantity: number) => void;
  onPriceLevelChange: (level: 1 | 2 | 3 | 4 | 5) => void;
  onAddProduct: (product: POSProduct) => void;
  onProductSelect: (product: POSProduct) => void;
  onEditProduct?: (product: POSProduct) => void;
  onGetEffectivePrice?: (product: POSProduct, level: 1 | 2 | 3 | 4 | 5) => number;
  selectedClient?: { default_price_level: 1 | 2 | 3 | 4 | 5 } | null;
  /** Cambia cada vez que se agrega un producto: la cantidad vuelve a quedar vacía. */
  resetSignal?: number;
  /** Cambia al pasar a otra nota: se muestra la cantidad que tenía esa nota. */
  tabSignal?: number;
}

export function POSProductPanel({
  products,
  searchTerm,
  quantity,
  selectedPriceLevel,
  onSearchChange,
  onQuantityChange,
  onPriceLevelChange,
  onAddProduct,
  onProductSelect,
  onEditProduct,
  onGetEffectivePrice,
  selectedClient,
  resetSignal,
  tabSignal
}: POSProductPanelProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<POSProduct | null>(null);
  // Vacío = 1. El campo muestra "CANTIDAD" hasta que se escribe un número.
  const [quantityInput, setQuantityInput] = useState(quantity === 0 || quantity === 1 ? '' : String(quantity));
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const STEP = 0.5;
  const [showZeroStock, setShowZeroStock] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  // Si el producto se eligió con las flechas. Con el buscador vacío, Enter solo
  // agrega si se eligió así: un Enter de más no mete el primer producto del catálogo.
  const pickedWithArrowsRef = useRef(false);

  useEffect(() => {
    // Mientras se escribe en el campo no se toca lo escrito.
    if (document.activeElement === quantityInputRef.current) return;
    setQuantityInput(prev =>
      quantity === 0 || (quantity === 1 && prev === '') ? '' : String(Number(quantity.toFixed(3)))
    );
  }, [quantity]);

  // Después de agregar un producto, la cantidad queda vacía para la siguiente compra.
  useEffect(() => {
    setQuantityInput('');
  }, [resetSignal]);

  // Al pasar a otra nota se muestra la cantidad de esa nota (vacía si es 1).
  useEffect(() => {
    if (tabSignal === undefined) return;
    setQuantityInput(quantity === 0 || quantity === 1 ? '' : String(Number(quantity.toFixed(3))));
    pickedWithArrowsRef.current = false;
  }, [tabSignal]);

  // Use client's default price level or fallback to selectedPriceLevel
  const effectivePriceLevel = selectedClient?.default_price_level || selectedPriceLevel;
  // Búsqueda igual a la de clientes: cada palabra puede ir incompleta, en otro
  // orden y sin acentos ("man gol" encuentra MANDARINA GOLDEN y MANZ. GOLDEN).
  // Busca en el nombre, el código y la línea. El texto de cada producto se
  // prepara una sola vez para que escribir siga siendo rápido.
  const productSearchText = useMemo(
    () => new Map(products.map(product => [
      product.id,
      normalizeSearchText([product.name, product.code, product.line].filter(Boolean).join(' '))
    ])),
    [products]
  );
  const filteredProducts = useMemo(() => {
    const words = searchWords(searchTerm);
    return products.filter(product => {
      if (!showZeroStock && product.stock <= 0) return false;
      return containsAllWords(productSearchText.get(product.id) ?? '', words);
    });
  }, [products, productSearchText, searchTerm, showZeroStock]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip ALL shortcuts when any modal/overlay is open
      if (document.querySelector('.fixed.inset-0')) return;

      if (e.key === 'F5') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      // Skip catalog shortcuts when user is typing in any input/textarea/select outside catalog search
      const target = e.target as HTMLElement | null;
      const isEditable = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );
      const isCatalogSearch = target === searchInputRef.current;

      if (isEditable && !isCatalogSearch) return;
      if (isCatalogSearch && (e.key === '+' || e.key === '-')) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        pickedWithArrowsRef.current = true;
        setSelectedIndex(prev => Math.min(prev + 1, filteredProducts.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        pickedWithArrowsRef.current = true;
        setSelectedIndex(prev => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter' && filteredProducts[selectedIndex]) {
        e.preventDefault();
        if (!searchTerm.trim() && !pickedWithArrowsRef.current) return;
        if (!selectedClient) {
          alert('Debe seleccionar un cliente antes de agregar productos');
          return;
        }
        onAddProduct(filteredProducts[selectedIndex]);
        pickedWithArrowsRef.current = false;
      } else if (e.key === '+') {
        e.preventDefault();
        onQuantityChange(Math.round((quantity + STEP) * 1000) / 1000);
      } else if (e.key === '-') {
        e.preventDefault();
        onQuantityChange(Math.max(0.001, Math.round((quantity - STEP) * 1000) / 1000));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredProducts, selectedIndex, quantity, onQuantityChange, onAddProduct, selectedClient, searchTerm]);

  // Auto-scroll to selected item
  useEffect(() => {
    if (tableRef.current) {
      const selectedRow = tableRef.current.querySelector(`[data-index="${selectedIndex}"]`);
      if (selectedRow) {
        selectedRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  // Reset selection when search changes
  useEffect(() => {
    setSelectedIndex(0);
    pickedWithArrowsRef.current = false;
  }, [searchTerm]);

  const getPriceForLevel = (product: POSProduct, level: 1 | 2 | 3 | 4 | 5) => {
    // Use effective price from usePOS hook if available
    if (onGetEffectivePrice) {
      return onGetEffectivePrice(product, level);
    }
    return product.prices[`price${level}`];
  };

  const handleEditClick = (product: POSProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingProduct(product);
    setShowEditModal(true);
  };

  const handleEditSave = (updatedItem: any) => {
    // This would update the product in the context
    if (onEditProduct && editingProduct) {
      onEditProduct(editingProduct);
    }
    setShowEditModal(false);
    setEditingProduct(null);
  };

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header */}
      <div className="bg-gradient-to-br from-orange-400 via-red-500 to-red-400 p-2 lg:p-4">
        <h2 className="text-white font-bold text-sm sm:text-base lg:text-lg mb-1 sm:mb-2 lg:mb-3">Catálogo de Productos</h2>
        
        {/* Controls */}
        <div className="grid grid-cols-12 gap-1 sm:gap-2 lg:gap-3">
          {/* Quantity */}
          <div className="col-span-3 sm:col-span-2">
            <label className="block text-orange-50 text-[10px] sm:text-xs mb-0.5 sm:mb-1 font-medium">Cant.</label>
            <input
              autoComplete="off"
              ref={quantityInputRef}
              id="product-quantity"
              type="text"
              inputMode="decimal"
              placeholder="CANTIDAD"
              value={quantityInput}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '' || val === '.') {
                  setQuantityInput(val);
                  if (val === '') onQuantityChange(1);
                  return;
                }
                // Allow any positive decimal up to 3 decimal places (e.g. 0.333, 0.5, 1.25)
                if (/^\d*(?:\.\d{0,3})?$/.test(val)) {
                  setQuantityInput(val);
                  const parsed = parseFloat(val);
                  if (!isNaN(parsed) && parsed > 0) {
                    onQuantityChange(parsed);
                  }
                }
              }}
              onBlur={(e) => {
                const raw = parseFloat(e.target.value);
                if (isNaN(raw) || raw <= 0) {
                  onQuantityChange(1);
                  setQuantityInput('');
                } else {
                  const normalized = parseFloat(raw.toFixed(3));
                  onQuantityChange(normalized);
                  setQuantityInput(String(normalized));
                }
              }}
              onKeyDown={(e) => {
                // Enter pasa a la búsqueda del producto.
                if (e.key === 'Enter') {
                  e.preventDefault();
                  searchInputRef.current?.focus();
                  searchInputRef.current?.select();
                }
              }}
              onFocus={(e) => e.target.select()}
              className="w-full bg-white border-2 border-orange-400 text-gray-900 px-1 py-1 sm:py-1.5 rounded-lg text-center font-bold text-xs sm:text-sm placeholder:text-gray-400 placeholder:font-semibold placeholder:text-[10px] sm:placeholder:text-xs focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
            />
          </div>

          {/* Search */}
          <div className="col-span-8 sm:col-span-9 lg:col-span-9">
            <label className="block text-orange-50 text-[10px] sm:text-xs mb-0.5 sm:mb-1 font-medium">
              <span className="hidden md:inline">Búsqueda (F5)</span>
              <span className="md:hidden">Buscar</span>
            </label>
            <div className="relative">
              <Search className="absolute left-1 sm:left-2 lg:left-3 top-1 sm:top-1.5 lg:top-2.5 h-3 w-3 sm:h-4 sm:w-4 text-gray-400" />
              <input
                autoComplete="off"
                ref={searchInputRef}
                id="product-search"
                type="text"
                value={searchTerm}
                onChange={(e) => onSearchChange(e.target.value)}
                className="w-full bg-white border border-orange-300 text-gray-900 pl-5 sm:pl-7 lg:pl-10 pr-1 sm:pr-2 lg:pr-3 py-0.5 sm:py-1 lg:py-2 rounded-lg text-[10px] sm:text-xs lg:text-sm focus:outline-none focus:ring-1 sm:focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                placeholder="Buscar producto..."
              />
            </div>
          </div>

        </div>

        {/* Zero-stock toggle */}
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() => setShowZeroStock(prev => !prev)}
            className={`relative inline-flex h-4 w-8 shrink-0 rounded-full transition-colors duration-200 focus:outline-none ${
              showZeroStock ? 'bg-white' : 'bg-white/30'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform duration-200 ${
                showZeroStock ? 'translate-x-4 bg-orange-500' : 'translate-x-0 bg-white'
              }`}
            />
          </button>
          <span className="text-orange-50 text-[10px] sm:text-sm select-none">
            Mostrar productos con stock 0
          </span>
        </div>

      </div>

  
      {/* Products Table */}
      <div className="flex-1 overflow-hidden">
        <div ref={tableRef} className="h-full overflow-y-auto">
          <table className="w-full text-[10px] sm:text-xs lg:text-sm">
            <thead className="bg-gray-700 sticky top-0">
              <tr>
                <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 w-12 sm:w-16 lg:w-20 font-semibold bg-gradient-to-r from-orange-50 to-red-50">Código</th>
                <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 w-14 sm:w-16 lg:w-24 font-semibold bg-gradient-to-r from-orange-50 to-red-50 hidden md:table-cell">Pres.</th>
                <th className="text-left p-1 sm:p-2 lg:p-3 text-gray-700 font-semibold bg-gradient-to-r from-orange-50 to-red-50">Artículo</th>
                <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 w-12 sm:w-16 lg:w-20 font-semibold bg-gradient-to-r from-orange-50 to-red-50">Stock</th>
                <th className="text-right p-1 sm:p-2 lg:p-3 text-gray-700 w-16 sm:w-20 lg:w-24 font-semibold bg-gradient-to-r from-orange-50 to-red-50">Precio</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((product, index) => {
                const currentPrice = getPriceForLevel(product, effectivePriceLevel);
                const isSelected = index === selectedIndex;
                const isLowStock = product.stock < 10;
                const displayPrice = getPriceForLevel(product, effectivePriceLevel);
                
                return (
                  <tr
                    key={product.id}
                    data-index={index}
                    onDoubleClick={() => { onProductSelect(product); onAddProduct(product); }}
                    className={`border-b border-orange-100 cursor-pointer transition-all duration-200 ${
                      isSelected 
                        ? ' bg-gradient-to-br from-orange-400 via-red-500 to-red-400 text-white shadow-sm' 
                        : index % 2 === 0 
                          ? 'bg-white hover:bg-gradient-to-r hover:from-orange-50 hover:to-red-50' 
                          : 'bg-gray-50 hover:bg-gradient-to-r hover:from-orange-50 hover:to-red-50'
                    }`}
                  >
                    <td className="p-1 sm:p-2 lg:p-3 font-mono text-[10px] sm:text-xs text-black">
                      {product.code}
                    </td>
                    <td className="p-1 sm:p-2 lg:p-3 text-black hidden md:table-cell">
                      {product.unit}
                    </td>
                    <td className="p-1 sm:p-2 lg:p-3">
                      <div className={`font-medium ${isSelected ? 'text-white' : 'text-gray-900'}`}>
                        <span className="md:hidden">
                          {product.name.length > 15 ? `${product.name.substring(0, 15)}...` : product.name}
                        </span>
                        <span className="hidden md:inline">{product.name}</span>
                      </div>
                      <div className={`text-[8px] sm:text-xs hidden lg:block ${isSelected ? 'text-orange-100' : 'text-gray-500'}`}>
                        {product.line} - {product.subline}
                      </div>
                      <div className={`text-[8px] sm:text-xs md:hidden ${isSelected ? 'text-orange-100' : 'text-gray-500'}`}>
                        {product.unit}
                      </div>
                        
                    </td>
                    <td className="p-1 sm:p-2 lg:p-3 text-right">
                      <span
                        className={`inline-flex items-center justify-center w-10 sm:w-12 lg:w-14 h-6 sm:h-7 lg:h-8 
                                    rounded-full text-xs sm:text-sm font-semibold shadow 
                                    ${
                                      isLowStock
                                        ? 'bg-red-500 text-white'
                                        : product.stock > 50
                                          ? 'bg-green-500 text-white'
                                          : 'bg-yellow-400 text-gray-800'
                                    }`}
                      >
                        {product.stock % 1 === 0 ? product.stock.toString() : product.stock.toFixed(2)}
                      </span>






                    </td>
                    <td className="p-1 sm:p-2 lg:p-3 text-right">
                      <span className={`font-mono font-bold ${
                        isSelected ? 'text-yellow-200' : 'text-green-600'
                      }`}>
                        {money(displayPrice)}
                      </span>
                      {selectedClient && (
                        <div className={`text-[8px] sm:text-[10px] ${isSelected ? 'text-orange-100' : 'text-orange-600'}`}>
                          P{effectivePriceLevel}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-2 sm:p-4 lg:p-8 text-center text-gray-500 bg-gradient-to-r from-orange-25 to-red-25">
                    <Package size={24} className="sm:w-8 sm:h-8 lg:w-12 lg:h-12 mx-auto mb-1 sm:mb-2 opacity-50" />
                    <div>No se encontraron productos</div>
                    <div className="text-[10px] sm:text-xs">Intenta con otro término de búsqueda</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>


      {/* Footer Info */}
      <div className="bg-gradient-to-r from-orange-50 to-red-50 p-1 sm:p-2 lg:p-3 border-t border-orange-200">
        <div className="flex items-center justify-between text-[10px] sm:text-xs text-gray-600">
          <div>
            Productos: {filteredProducts.length} de {products.length}
          </div>
          <div className="text-center">
            {selectedClient ? (
              <span className="text-orange-600 font-semibold">
                Cliente: {selectedClient.name} (P{selectedClient.default_price_level})
              </span>
            ) : (
              <span className="text-red-600 font-semibold">
                ⚠️ Seleccione un cliente
              </span>
            )}
          </div>
          <div className="hidden md:flex items-center space-x-2 lg:space-x-4">
            <span className="bg-white px-1 sm:px-2 py-0.5 sm:py-1 rounded border border-orange-200 text-[8px] sm:text-xs">↑↓ Navegar</span>
            <span className="bg-white px-1 sm:px-2 py-0.5 sm:py-1 rounded border border-orange-200 text-[8px] sm:text-xs">Enter: Agregar</span>
            <span className="bg-white px-1 sm:px-2 py-0.5 sm:py-1 rounded border border-orange-200 text-[8px] sm:text-xs">+/- Cantidad</span>
            <span className="bg-white px-1 sm:px-2 py-0.5 sm:py-1 rounded border border-orange-200 text-[8px] sm:text-xs">F5: Buscar</span>
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {showEditModal && editingProduct && (
        <POSEditItemModal
          item={{
            id: 'temp',
            product_id: editingProduct.id,
            product_name: editingProduct.name,
            product_code: editingProduct.code,
            quantity: quantity,
            price_level: effectivePriceLevel,
            unit_price: editingProduct.prices[`price${effectivePriceLevel}`],
            total: quantity * editingProduct.prices[`price${effectivePriceLevel}`]
          }}
          product={editingProduct}
          onClose={() => {
            setShowEditModal(false);
            setEditingProduct(null);
          }}
          onSave={handleEditSave}
        />
      )}
    </div>
  );
}