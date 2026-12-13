import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from './cn';

const CLOSE_MS = 280;

/**
 * Shows/hides a native <dialog> and keeps its content mounted while the close transition plays
 * (the transitions themselves are CSS – see .dialog-modal / .dialog-drawer-* in styles/index.css).
 */
function useAnimatedDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const [closing, setClosing] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setClosing(!open);
  }
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setClosing(false), CLOSE_MS);
    return () => clearTimeout(t);
  }, [closing]);
  return { ref, mounted: open || closing };
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/** Accessible modal built on <dialog>: focus trap, Esc to close and inert background come from the platform. */
export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  const { ref, mounted } = useAnimatedDialog(open);
  const titleId = useId();
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn('dialog-modal m-auto w-[calc(100%-2rem)] overflow-visible rounded-2xl border border-line bg-surface p-0 shadow-lg', width)}
      aria-labelledby={titleId}
    >
      {mounted && (
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <header className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
            <div className="min-w-0">
              <h2 id={titleId} className="text-[17px] font-semibold text-ink">
                {title}
              </h2>
              {description && <p className="mt-1 text-[13.5px] text-ink-3">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-2 -mt-1 grid size-8 shrink-0 place-items-center rounded-md text-ink-3 transition-colors hover:bg-hover hover:text-ink pointer-coarse:size-10"
            >
              <X className="size-[18px]" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 px-6 pb-5 pt-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  label: string;
  side?: 'left' | 'bottom';
  children: ReactNode;
  className?: string;
}

/** Off-canvas panel (navigation on small screens, bottom sheets). It keeps clear of the notch and the home indicator. */
export function Drawer({ open, onClose, label, side = 'left', children, className }: DrawerProps) {
  const { ref, mounted } = useAnimatedDialog(open);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        'max-h-none max-w-none border-line bg-surface p-0 shadow-lg',
        side === 'left'
          ? 'dialog-drawer-left m-0 h-dvh w-[min(20rem,88vw)] border-r pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]'
          : 'dialog-drawer-bottom mx-0 mb-0 mt-auto max-h-[85dvh] w-full rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]',
        className,
      )}
    >
      {mounted && children}
    </dialog>
  );
}
