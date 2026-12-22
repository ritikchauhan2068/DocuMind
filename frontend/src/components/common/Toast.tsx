import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import clsx from 'clsx';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'error' | 'warning' | 'info';
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const ToastItem: React.FC<{ toast: ToastMessage; onDismiss: (id: string) => void }> = ({
  toast,
  onDismiss,
}) => {
  useEffect(() => {
    const t = window.setTimeout(() => onDismiss(toast.id), 4200);
    return () => window.clearTimeout(t);
  }, [toast.id, onDismiss]);

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'error'
        ? XCircle
        : toast.tone === 'warning'
          ? AlertTriangle
          : Info;

  return (
    <div
      className={clsx(
        'w-80 rounded-lg border bg-surface p-3 shadow-xl flex items-start gap-2.5 text-xs transition-all',
        toast.tone === 'success' && 'border-success/40',
        toast.tone === 'error' && 'border-error/40',
        toast.tone === 'warning' && 'border-warning/40',
        toast.tone === 'info' && 'border-border-strong',
      )}
    >
      <Icon
        className={clsx(
          'w-4 h-4 shrink-0 mt-0.5',
          toast.tone === 'success' && 'text-success',
          toast.tone === 'error' && 'text-error',
          toast.tone === 'warning' && 'text-warning',
          toast.tone === 'info' && 'text-accent',
        )}
      />
      <div className="flex-1 min-w-0">
        <div className="font-medium text-text">{toast.title}</div>
        {toast.description && (
          <div className="text-text-muted mt-0.5 break-words">{toast.description}</div>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="text-text-muted hover:text-text"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
};
