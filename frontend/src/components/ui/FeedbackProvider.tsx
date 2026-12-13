import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CircleAlert, Info, X } from 'lucide-react';
import { Button, CheckMark } from './Button';
import { cn } from './cn';
import { ConfirmContext, ToastContext, type ConfirmOptions, type ToastApi, type ToastTone } from './feedback-context';
import { Modal } from './Modal';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: ReactNode;
  leaving?: boolean;
}

const DURATION: Record<ToastTone, number> = { success: 4200, info: 4500, error: 7000 };
const LEAVE_MS = 200;

const ICONS: Record<ToastTone, ReactNode> = {
  success: (
    <span className="grid size-6 place-items-center rounded-full bg-success-soft text-success-ink">
      <CheckMark className="size-3.5" />
    </span>
  ),
  error: (
    <span className="grid size-6 place-items-center rounded-full bg-danger-soft text-danger-ink">
      <CircleAlert className="size-4" aria-hidden />
    </span>
  ),
  info: (
    <span className="grid size-6 place-items-center rounded-full bg-info-soft text-info-ink">
      <Info className="size-4" aria-hidden />
    </span>
  ),
};

const PROGRESS: Record<ToastTone, string> = { success: 'bg-success-ink/50', info: 'bg-info-ink/45', error: 'bg-danger-ink/50' };

/** One notification: slides in, shows the time left, pauses while hovered, slides out. */
function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const remaining = useRef(DURATION[item.tone]);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useCallback(() => {
    started.current = Date.now();
    timer.current = setTimeout(() => onDismiss(item.id), remaining.current);
  }, [item.id, onDismiss]);
  const pause = () => {
    if (timer.current) clearTimeout(timer.current);
    remaining.current -= Date.now() - started.current;
  };
  useEffect(() => {
    start();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [start]);
  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      data-leaving={item.leaving || undefined}
      onMouseEnter={pause}
      onMouseLeave={start}
      style={{ '--toast-duration': `${DURATION[item.tone]}ms` } as CSSProperties}
      className="toast pointer-events-auto relative flex w-full max-w-sm items-start gap-3 overflow-hidden rounded-xl border border-line bg-surface/95 py-3 pl-3.5 pr-3 shadow-lg backdrop-blur"
    >
      <span className="mt-px shrink-0">{ICONS[item.tone]}</span>
      <div className="min-w-0 flex-1 pt-0.5 text-[14px] leading-snug text-ink">{item.message}</div>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label="Dismiss notification"
        className="-my-1 -mr-1.5 grid size-8 shrink-0 place-items-center rounded-md text-ink-3 transition-colors hover:bg-hover hover:text-ink"
      >
        <X className="size-4" />
      </button>
      <span aria-hidden className={cn('toast-progress absolute inset-x-0 bottom-0 h-0.5', PROGRESS[item.tone])} />
    </div>
  );
}

/** Toast notifications and promise-based confirm dialogs for the whole app. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  // Keeps the last dialog's text on screen while it animates closed.
  const [lastConfirm, setLastConfirm] = useState<ConfirmOptions | null>(null);

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), LEAVE_MS);
  }, []);
  const push = useCallback((tone: ToastTone, message: ReactNode) => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-3), { id, tone, message }]);
  }, []);
  const toast = useMemo<ToastApi>(
    () => ({ success: (m) => push('success', m), error: (m) => push('error', m), info: (m) => push('info', m) }),
    [push],
  );
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setLastConfirm(options);
        setConfirmState({ ...options, resolve });
      }),
    [],
  );
  const closeConfirm = (result: boolean) => {
    confirmState?.resolve(result);
    setConfirmState(null);
  };
  const shown = confirmState ?? lastConfirm;

  return (
    <ToastContext.Provider value={toast}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        <div
          aria-live="polite"
          aria-atomic="false"
          className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex flex-col items-center gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:items-end sm:p-6 sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
        >
          {toasts.map((t) => (
            <Toast key={t.id} item={t} onDismiss={dismiss} />
          ))}
        </div>
        <Modal
          open={!!confirmState}
          onClose={() => closeConfirm(false)}
          title={shown?.title ?? ''}
          size="sm"
          footer={
            <>
              <Button onClick={() => closeConfirm(false)}>{shown?.cancelLabel ?? 'Cancel'}</Button>
              <Button variant={shown?.tone === 'primary' ? 'primary' : 'danger'} onClick={() => closeConfirm(true)} autoFocus>
                {shown?.confirmLabel ?? 'Confirm'}
              </Button>
            </>
          }
        >
          {shown?.message && <div className="text-[14px] leading-relaxed text-ink-2">{shown.message}</div>}
        </Modal>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}
