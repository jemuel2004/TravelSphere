import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from './cn';

// On touch screens fields show 16px text instead (styles/index.css), so iOS does not zoom in when one is tapped.
const control =
  'w-full rounded-md border border-line bg-surface px-3 text-[14px] text-ink shadow-xs transition-[border-color,box-shadow] placeholder:text-ink-3 hover:border-line-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)] disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/25';

interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

/** Label + control + hint/error, wired for screen readers via ids. */
export function Field({ label, htmlFor, hint, error, required, optional, children, className }: FieldProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="flex items-baseline gap-1 text-[13px] font-medium text-ink">
        {label}
        {required && (
          <span className="text-danger-ink" aria-hidden>
            *
          </span>
        )}
        {optional && <span className="font-normal text-ink-3">(optional)</span>}
      </label>
      {children}
      {error ? (
        <p id={htmlFor ? `${htmlFor}-error` : undefined} role="alert" className="text-[12.5px] text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={htmlFor ? `${htmlFor}-hint` : undefined} className="text-[12.5px] text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; suffix?: ReactNode; ref?: React.Ref<HTMLInputElement> };

export function Input({ className, invalid, suffix, id, ref, ...rest }: InputProps) {
  const describedBy = id ? `${id}-${invalid ? 'error' : 'hint'}` : undefined;
  const input = (
    <input
      ref={ref}
      id={id}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className={cn(control, 'h-10', suffix && 'pr-12', className)}
      {...rest}
    />
  );
  if (!suffix) return input;
  return (
    <div className="relative">
      {input}
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[13px] text-ink-3">{suffix}</span>
    </div>
  );
}

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean; ref?: React.Ref<HTMLTextAreaElement> };

export function Textarea({ className, invalid, id, rows = 4, ref, ...rest }: TextareaProps) {
  return (
    <textarea
      ref={ref}
      id={id}
      rows={rows}
      aria-invalid={invalid || undefined}
      aria-describedby={id ? `${id}-${invalid ? 'error' : 'hint'}` : undefined}
      className={cn(control, 'py-2 leading-relaxed', className)}
      {...rest}
    />
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; ref?: React.Ref<HTMLSelectElement> };

export function Select({ className, invalid, id, children, ref, ...rest }: SelectProps) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <select
        ref={ref}
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={id ? `${id}-${invalid ? 'error' : 'hint'}` : undefined}
        className={cn(control, 'h-10 cursor-pointer appearance-none truncate pr-9')}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
    </div>
  );
}

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; description?: ReactNode; ref?: React.Ref<HTMLInputElement> };

export function Checkbox({ label, description, className, id, ref, ...rest }: CheckboxProps) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <label
      htmlFor={inputId}
      className={cn('group flex cursor-pointer items-start gap-2.5 py-0.5 pointer-coarse:py-2', rest.disabled && 'cursor-not-allowed opacity-60', className)}
    >
      <span className="relative mt-0.5 grid size-[18px] shrink-0 place-items-center">
        <input
          ref={ref}
          id={inputId}
          type="checkbox"
          className="peer size-[18px] cursor-pointer appearance-none rounded-[5px] border border-line-strong bg-surface transition-colors checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          {...rest}
        />
        <Check className="pointer-events-none absolute size-3.5 text-on-accent opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden />
      </span>
      <span className="min-w-0 text-[14px] leading-snug">
        <span className="text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[12.5px] text-ink-3">{description}</span>}
      </span>
    </label>
  );
}

interface ChipOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Shown after the label, e.g. how many results the option leaves. */
  count?: number;
  /** Read after the label by screen readers, e.g. "3 destinations". */
  countLabel?: string;
  /** Not available right now (an option that is already chosen can always be cleared). */
  disabled?: boolean;
  /** Tooltip, e.g. why the option is not available. */
  title?: string;
}

/** Multi- or single-select toggle chips (a group of pressable buttons). */
export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  multiple = true,
  label,
  size = 'md',
}: {
  options: ChipOption<T>[];
  value: T[];
  onChange: (next: T[]) => void;
  multiple?: boolean;
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = value.includes(o.value);
        const disabled = !!o.disabled && !active;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={o.title}
            onClick={() => onChange(active ? value.filter((v) => v !== o.value) : multiple ? [...value, o.value] : [o.value])}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              size === 'sm' ? 'px-2.5 py-1 text-[12.5px] pointer-coarse:min-h-9' : 'px-3 py-1.5 text-[13px] pointer-coarse:min-h-10',
              active
                ? 'border-accent bg-accent-soft font-medium text-accent-ink'
                : disabled
                  ? 'cursor-not-allowed border-dashed border-line bg-transparent text-ink-3 opacity-60'
                  : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-hover hover:text-ink',
            )}
          >
            {active && <Check className="size-3.5" strokeWidth={2.5} aria-hidden />}
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  'tabular min-w-[1.25rem] rounded-full px-1.5 text-center text-[11px] font-semibold leading-[1.15rem]',
                  active ? 'bg-accent text-on-accent' : disabled ? 'bg-subtle text-ink-3' : 'bg-subtle text-ink-2',
                )}
                aria-hidden={o.countLabel ? true : undefined}
              >
                {o.count}
              </span>
            )}
            {o.countLabel && <span className="sr-only">, {o.countLabel}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // The list filters while typing; on a phone the search key just closes the keyboard so the results show.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && window.matchMedia('(pointer: coarse)').matches) e.currentTarget.blur();
        }}
        placeholder={placeholder}
        aria-label={label}
        className={cn(control, 'h-10 pl-9 pr-10 [&::-webkit-search-cancel-button]:hidden')}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
