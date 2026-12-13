import { Layers } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { BASEMAPS, type BasemapId } from './leaflet';

export function BasemapSwitcher({ value, onChange, className }: { value: BasemapId; onChange: (v: BasemapId) => void; className?: string }) {
  return (
    <div
      role="radiogroup"
      aria-label="Base map"
      className={cn('flex items-center gap-0.5 rounded-lg border border-line bg-surface/95 p-1 shadow-md backdrop-blur', className)}
    >
      <Layers className="mx-1.5 size-4 text-ink-3" aria-hidden />
      {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={cn(
            'rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors pointer-coarse:py-2.5',
            value === id ? 'bg-accent text-on-accent' : 'text-ink-2 hover:bg-hover hover:text-ink',
          )}
        >
          {BASEMAPS[id].label}
        </button>
      ))}
    </div>
  );
}
