import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Info, X } from 'lucide-react';

type ToastKind = 'ok' | 'error' | 'info';
interface Toast { id: number; text: string; kind: ToastKind; }

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Pide un texto obligatorio, por ejemplo el motivo de una cancelación. */
  reasonLabel?: string;
}
export interface ConfirmResult { confirmed: boolean; reason: string; }
interface PendingConfirm extends ConfirmOptions { resolve: (result: ConfirmResult) => void; }

let pushToast: ((text: string) => void) | null = null;
let openConfirm: ((pending: PendingConfirm) => void) | null = null;

/** Aviso que no detiene al cajero. Sustituye a la ventana nativa del navegador. */
export const notify = (message: unknown): void => {
  const text = String(message ?? '');
  if (pushToast) pushToast(text);
  else console.warn(text);
};

/** Pregunta con los botones del sistema en lugar de la ventana nativa. */
export const askConfirm = (options: ConfirmOptions): Promise<ConfirmResult> =>
  new Promise(resolve => {
    if (openConfirm) openConfirm({ ...options, resolve });
    else resolve({ confirmed: window.confirm(options.message), reason: '' });
  });

export const confirmDialog = async (options: ConfirmOptions): Promise<boolean> =>
  (await askConfirm(options)).confirmed;

const kindOf = (text: string): ToastKind => {
  if (/error|no se (puede|pudo|pudieron)|insuficiente|excede|supera|no hay|⚠|❌|inválid|incorrect/i.test(text)) return 'error';
  if (/éxito|exitosa|correctamente|✅/i.test(text)) return 'ok';
  return 'info';
};

const STYLE: Record<ToastKind, string> = {
  ok: 'border-green-500 bg-green-50 text-green-900',
  error: 'border-red-500 bg-red-50 text-red-900',
  info: 'border-blue-500 bg-blue-50 text-blue-900'
};

export function AppDialogs() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [reason, setReason] = useState('');
  const nextId = useRef(1);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const reasonInput = useRef<HTMLInputElement>(null);

  const dismiss = (id: number) => setToasts(prev => prev.filter(t => t.id !== id));

  useEffect(() => {
    pushToast = (text) => {
      const id = nextId.current++;
      const kind = kindOf(text);
      setToasts(prev => [...prev.filter(t => t.text !== text), { id, text, kind }].slice(-4));
      window.setTimeout(() => dismiss(id), kind === 'error' ? 12000 : 6000);
    };
    openConfirm = (next) => {
      setReason('');
      setPending(prev => {
        prev?.resolve({ confirmed: false, reason: '' });
        return next;
      });
    };
    return () => { pushToast = null; openConfirm = null; };
  }, []);

  useEffect(() => {
    if (!pending) return;
    (pending.reasonLabel ? reasonInput.current : confirmButton.current)?.focus();
  }, [pending]);

  const answer = (confirmed: boolean) => {
    if (!pending) return;
    if (confirmed && pending.reasonLabel && !reason.trim()) {
      reasonInput.current?.focus();
      return;
    }
    pending.resolve({ confirmed, reason: reason.trim() });
    setPending(null);
  };

  // Mientras la pregunta está abierta, las teclas no llegan a la venta de atrás.
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); answer(false); }
      if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON') { e.preventDefault(); answer(true); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pending, reason]);

  return (
    <>
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[1000] w-[min(92vw,30rem)] space-y-2 pointer-events-none" role="status" aria-live="polite">
        {toasts.map(toast => (
          <div key={toast.id} className={`pointer-events-auto flex items-start gap-2 rounded-lg border-l-4 p-3 shadow-lg text-sm ${STYLE[toast.kind]}`}>
            {toast.kind === 'ok' ? <CheckCircle size={18} className="mt-0.5 shrink-0" />
              : toast.kind === 'error' ? <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              : <Info size={18} className="mt-0.5 shrink-0" />}
            <div className="flex-1 whitespace-pre-line break-words">{toast.text}</div>
            <button onClick={() => dismiss(toast.id)} aria-label="Cerrar aviso" className="shrink-0 opacity-60 hover:opacity-100">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>

      {pending && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black bg-opacity-50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg bg-white shadow-xl">
            <div className="p-5">
              <h3 className="mb-2 text-lg font-bold text-gray-900">{pending.title || 'Confirmar'}</h3>
              <p className="whitespace-pre-line text-sm text-gray-700">{pending.message}</p>
              {pending.reasonLabel && (
                <label className="mt-4 block text-sm font-medium text-gray-700">
                  {pending.reasonLabel}
                  <input
                    ref={reasonInput}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    maxLength={200}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 rounded-b-lg bg-gray-50 px-5 py-3">
              <button onClick={() => answer(false)} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                {pending.cancelLabel || 'Cancelar'}
              </button>
              <button
                ref={confirmButton}
                onClick={() => answer(true)}
                disabled={!!pending.reasonLabel && !reason.trim()}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 ${pending.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-orange-500 hover:bg-orange-600'}`}
              >
                {pending.confirmLabel || 'Aceptar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
