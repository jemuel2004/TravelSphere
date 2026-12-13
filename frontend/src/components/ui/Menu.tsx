import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';

export interface MenuItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

interface MenuProps {
  trigger: (props: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  items: (MenuItem | 'divider')[];
  align?: 'start' | 'end';
  header?: ReactNode;
  className?: string;
}

/** Dropdown menu with keyboard support (arrows, Home/End, Esc) and outside-click dismissal. */
export function Menu({ trigger, items, align = 'end', header, className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    const first = list.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    first?.focus();
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      setOpen(false);
      root.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      buttons[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      buttons.at(-1)?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div ref={root} className={cn('relative', className)} onKeyDown={onKeyDown}>
      {trigger({ open, toggle: () => setOpen((o) => !o), id })}
      {open && (
        <div
          ref={list}
          id={id}
          role="menu"
          className={cn(
            'absolute z-50 mt-1.5 min-w-56 origin-top animate-scale-in overflow-hidden rounded-lg border border-line bg-surface py-1.5 shadow-lg',
            align === 'end' ? 'right-0' : 'left-0',
          )}
        >
          {header && <div className="border-b border-line px-3.5 pb-2.5 pt-1.5">{header}</div>}
          {items.map((item, i) =>
            item === 'divider' ? (
              <div key={`d${i}`} role="separator" className="my-1.5 border-t border-line" />
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[14px] outline-none transition-colors disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
                  item.danger ? 'text-danger-ink hover:bg-danger-soft focus:bg-danger-soft' : 'text-ink hover:bg-hover focus:bg-hover',
                )}
              >
                {item.icon && <span className={item.danger ? '' : 'text-ink-3'}>{item.icon}</span>}
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
