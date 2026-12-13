import { ChevronDown, RotateCcw } from 'lucide-react';
import {
  ACCESS_GRADE_LABELS,
  ACCESS_GRADES,
  ACTIVITIES,
  ACTIVITY_LABELS,
  DESTINATION_CATEGORIES,
  DESTINATION_CATEGORY_LABELS,
  DESTINATION_THEME_LABELS,
  DESTINATION_THEMES,
  FEE_LEVEL_LABELS,
  FEE_LEVELS,
  ISLAND_GROUP_LABELS,
  ISLAND_GROUPS,
  MONTH_NAMES,
  PROVINCES,
  PUBLISH_STATUS_LABELS,
  PUBLISH_STATUSES,
  REGION_CODES,
  REGIONS,
  regionLabel,
  type AccessGrade,
  type Activity,
  type DestinationCategory,
  type DestinationTheme,
  type RegionCode,
} from '@shared/constants';
import { Button } from '@/components/ui/Button';
import { Checkbox, ChipGroup, Field, Select } from '@/components/ui/Form';
import { useManage } from '@/hooks/auth';
import { CATEGORY_ICONS, THEME_COLOR, gradeColor, gradeInk } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import { CLEAR_FILTERS, joinList, listOf, type Filters } from './filters';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/**
 * The destination filters (theme, type, place, accessibility, season, budget, rating, activities). Used beside the
 * destination list and in the map's filter panel, so both narrow the same way.
 */
export function FilterFields({ filters: f, onChange, count }: { filters: Filters; onChange: (patch: Filters) => void; count: number | null }) {
  const { canEdit } = useManage();
  const region = f.region && f.region in REGIONS ? (f.region as RegionCode) : null;
  const provinces = region ? [...REGIONS[region].provinces].sort((a, b) => a.localeCompare(b)) : PROVINCES;
  const activities = listOf<Activity>(f.activity);
  return (
    <div className="space-y-5">
      <Section title="Kind of trip">
        <ChipGroup<DestinationTheme>
          label="Kind of trip"
          size="sm"
          value={listOf(f.theme)}
          onChange={(v) => onChange({ theme: joinList(v) })}
          options={DESTINATION_THEMES.map((t) => ({
            value: t,
            label: (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: THEME_COLOR[t] }} />
                {DESTINATION_THEME_LABELS[t]}
              </span>
            ),
          }))}
        />
      </Section>

      <Section title="Type of place">
        <ChipGroup<DestinationCategory>
          label="Type of place"
          size="sm"
          value={listOf(f.category)}
          onChange={(v) => onChange({ category: joinList(v) })}
          options={DESTINATION_CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICONS[c];
            return {
              value: c,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="size-3.5" aria-hidden />
                  {DESTINATION_CATEGORY_LABELS[c]}
                </span>
              ),
            };
          })}
        />
      </Section>

      <Section title="Where">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Island group" htmlFor="f-island">
            <Select id="f-island" value={f.islandGroup ?? ''} onChange={(e) => onChange({ islandGroup: e.target.value || undefined })}>
              <option value="">Anywhere</option>
              {ISLAND_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {ISLAND_GROUP_LABELS[g]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Region" htmlFor="f-region">
            <Select
              id="f-region"
              value={region ?? ''}
              onChange={(e) => {
                const next = e.target.value as RegionCode | '';
                const keepProvince = next && f.province && (REGIONS[next].provinces as readonly string[]).includes(f.province);
                onChange({ region: next || undefined, ...(next && !keepProvince ? { province: undefined } : {}) });
              }}
            >
              <option value="">All regions</option>
              {ISLAND_GROUPS.map((g) => (
                <optgroup key={g} label={ISLAND_GROUP_LABELS[g]}>
                  {REGION_CODES.filter((r) => REGIONS[r].group === g).map((r) => (
                    <option key={r} value={r}>
                      {regionLabel(r)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Province" htmlFor="f-province" className="sm:col-span-2">
            <Select id="f-province" value={f.province ?? ''} onChange={(e) => onChange({ province: e.target.value || undefined })}>
              <option value="">{region ? `All provinces in ${REGIONS[region].short}` : 'All provinces'}</option>
              {provinces.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="Accessibility">
        <ChipGroup<AccessGrade>
          label="Accessibility grade"
          size="sm"
          value={listOf(f.grade)}
          onChange={(v) => onChange({ grade: joinList(v) })}
          options={ACCESS_GRADES.map((g) => ({
            value: g,
            title: ACCESS_GRADE_LABELS[g],
            label: (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="grid size-4 place-items-center rounded text-[10px] font-bold" style={{ background: gradeColor(g), color: gradeInk(g) }}>
                  {g}
                </span>
                {ACCESS_GRADE_LABELS[g]}
              </span>
            ),
          }))}
        />
        <div className="space-y-2 pt-1">
          <Checkbox
            label="Features for persons with disability"
            description="Ramps, accessible restrooms, assistance …"
            checked={f.pwd === 'true'}
            onChange={(e) => onChange({ pwd: e.target.checked ? 'true' : undefined })}
          />
          <Checkbox
            label="Checked on site"
            description="An assessor has visited and confirmed the grade"
            checked={f.assessed === 'true'}
            onChange={(e) => onChange({ assessed: e.target.checked ? 'true' : undefined })}
          />
        </div>
      </Section>

      <Section title="When and budget">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Good time to visit" htmlFor="f-month">
            <Select id="f-month" value={f.month ?? ''} onChange={(e) => onChange({ month: e.target.value || undefined })}>
              <option value="">Any month</option>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Entrance fee" htmlFor="f-fee">
            <Select id="f-fee" value={f.fee ?? ''} onChange={(e) => onChange({ fee: e.target.value || undefined })}>
              <option value="">Any fee</option>
              {FEE_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {FEE_LEVEL_LABELS[l]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Visitor rating" htmlFor="f-rating">
            <Select id="f-rating" value={f.minRating ?? ''} onChange={(e) => onChange({ minRating: e.target.value || undefined })}>
              <option value="">Any rating</option>
              <option value="3">3 stars and up</option>
              <option value="4">4 stars and up</option>
              <option value="4.5">4.5 stars and up</option>
            </Select>
          </Field>
          {canEdit('destinations') && (
            <Field label="Publishing status" htmlFor="f-status">
              <Select id="f-status" value={f.status ?? 'all'} onChange={(e) => onChange({ status: e.target.value === 'all' ? undefined : e.target.value })}>
                <option value="all">Any status</option>
                {PUBLISH_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PUBLISH_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Section>

      <details className="group" open={activities.length > 0}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <span>
            Activities{activities.length > 0 && <span className="ml-1.5 font-normal text-ink-3">({activities.length} chosen)</span>}
          </span>
          <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="pt-2">
          <ChipGroup<Activity>
            label="Activities"
            size="sm"
            value={activities}
            onChange={(v) => onChange({ activity: joinList(v) })}
            options={ACTIVITIES.map((a) => ({ value: a, label: ACTIVITY_LABELS[a] }))}
          />
          <p className="mt-2 text-[12px] text-ink-3">Places offering any of the chosen activities.</p>
        </div>
      </details>

      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-[13px] text-ink-2" aria-live="polite">
          {count == null ? 'Loading…' : `${fmt.plural(count, 'destination')} found`}
        </span>
        <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => onChange(CLEAR_FILTERS)}>
          Reset
        </Button>
      </div>
    </div>
  );
}
