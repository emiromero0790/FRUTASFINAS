import React from 'react';
import { X, Smartphone, CheckCircle, AlertTriangle } from 'lucide-react';

interface CuentaBancaria {
  id: string;
  banco: string;
  numero_cuenta: string;
  tipo: string;
}

interface POSTransferConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  amount: number;
  bankAccount: CuentaBancaria | null;
  bancoEmisor: string;
  isProcessing: boolean;
}

export function POSTransferConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  amount,
  bankAccount,
  bancoEmisor,
  isProcessing
}: POSTransferConfirmModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="bg-gradient-to-r from-purple-500 to-purple-700 p-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <Smartphone className="text-white" size={24} />
            <h2 className="text-xl font-bold text-white">Confirmar Transferencia</h2>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="text-white hover:bg-white/20 p-2 rounded-full transition disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="bg-purple-50 border border-purple-200 rounded-lg p-4 text-center">
            <p className="text-gray-600 text-sm mb-1">Monto a recibir por transferencia:</p>
            <p className="text-3xl font-bold text-purple-700">${amount.toFixed(2)}</p>
          </div>

          {bankAccount && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
              <p className="text-sm font-medium text-gray-600 mb-2">Cuenta destino:</p>
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-full bg-purple-500 flex items-center justify-center">
                  <Smartphone className="text-white" size={20} />
                </div>
                <div>
                  <p className="font-semibold text-gray-800">{bankAccount.banco}</p>
                  <p className="text-sm text-gray-500">****{bankAccount.numero_cuenta.slice(-4)} • {bankAccount.tipo}</p>
                </div>
              </div>
            </div>
          )}

          {bancoEmisor && (
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
              <p className="text-sm text-gray-600">
                <span className="font-medium">Banco emisor (cliente):</span> {bancoEmisor}
              </p>
            </div>
          )}

          <div className="bg-yellow-50 border border-yellow-300 rounded-lg p-3 flex items-start space-x-2">
            <AlertTriangle className="text-yellow-600 flex-shrink-0 mt-0.5" size={18} />
            <div className="text-sm text-yellow-800">
              <p className="font-medium mb-1">Nota importante:</p>
              <p>El dinero recibido por transferencia <strong>NO</strong> se sumará al efectivo esperado en caja (ya que no es efectivo físico).</p>
              <p className="mt-1">La venta <strong>SÍ</strong> se registrará en los ingresos totales.</p>
            </div>
          </div>

          <div className="flex space-x-3 pt-2">
            <button
              onClick={onClose}
              disabled={isProcessing}
              className="flex-1 py-3 px-4 bg-gray-200 text-gray-700 rounded-lg font-medium hover:bg-gray-300 transition disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              onClick={onConfirm}
              disabled={isProcessing}
              className="flex-1 py-3 px-4 bg-gradient-to-r from-purple-500 to-purple-600 text-white rounded-lg font-medium hover:from-purple-600 hover:to-purple-700 transition disabled:opacity-50 flex items-center justify-center space-x-2"
            >
              {isProcessing ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                  <span>Procesando...</span>
                </>
              ) : (
                <>
                  <CheckCircle size={20} />
                  <span>Confirmar Pago</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
