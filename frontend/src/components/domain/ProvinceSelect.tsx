import { REGION_CODES, REGIONS, regionLabel } from '@shared/constants';
import { Select } from '@/components/ui/Form';

/** Every province, grouped by region, with an empty choice first. */
export function ProvinceSelect({
  value,
  onChange,
  label,
  emptyLabel,
  className,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Accessible name when no <label htmlFor> points at the select. */
  label?: string;
  emptyLabel: string;
  className?: string;
  id?: string;
}) {
  return (
    <Select id={id} aria-label={id ? undefined : label} value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">{emptyLabel}</option>
      {REGION_CODES.map((r) => (
        <optgroup key={r} label={regionLabel(r)}>
          {[...REGIONS[r].provinces].sort((a, b) => a.localeCompare(b)).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
