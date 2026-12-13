import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assessmentComponents, combineComponents, type AccessComponents } from '@shared/accessibility';
import {
  EFFORT_HINTS,
  EFFORT_LABELS,
  EFFORT_LEVELS,
  MONTHS,
  PWD_FEATURE_LABELS,
  PWD_FEATURES,
  ROAD_ACCESS,
  ROAD_ACCESS_LABELS,
  SITE_FACILITIES,
  SITE_FACILITY_LABELS,
  type EffortLevel,
  type PwdFeature,
  type RoadAccess,
  type SiteFacility,
} from '@shared/constants';
import { assessmentInputSchema, type AssessmentInput } from '@shared/schemas';
import type { AssessmentDTO } from '@shared/types';
import { GradeBadge } from '@/components/domain/Badges';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, ChipGroup, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { todayIso } from '@/lib/format';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

function Group({ title, hint, error, children }: { title: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-[13px] font-medium text-ink">{title}</legend>
      {hint && <p className="-mt-1 text-[12.5px] text-ink-3">{hint}</p>}
      {children}
      {error && (
        <p role="alert" className="text-[12.5px] text-danger-ink">
          {error}
        </p>
      )}
    </fieldset>
  );
}

const MONTH_OPTIONS = MONTHS.map((label, i) => ({ value: String(i + 1), label }));

/** Invalidated after an assessment changes: the destination, its score everywhere, and the assessors' work list. */
const ASSESSMENT_KEYS = ['destination', 'destinations', 'admin-destinations', 'cluster-destinations', 'assessments', 'assessment-overview', 'map-points', 'admin-summary', 'stats'];

/**
 * Record (or correct) an on-site accessibility assessment. While the assessor fills it in, the panel shows what the
 * destination's score will become – the same formula the API stores (shared/accessibility.ts).
 */
export function AssessmentFormModal({
  open,
  onClose,
  destination,
  assessment,
}: {
  open: boolean;
  onClose: () => void;
  destination: { id: number; name: string; networkComponents: AccessComponents };
  /** Editing an earlier assessment; omitted to record a new one. */
  assessment?: AssessmentDTO | null;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={assessment ? 'Edit the assessment' : 'Record an accessibility assessment'}
      description={`${destination.name} – what you found on site.`}
    >
      {/* Mounted only while open, so each opening starts from the saved values. */}
      {open && <AssessmentFields destination={destination} assessment={assessment ?? null} onDone={onClose} />}
    </Modal>
  );
}

function AssessmentFields({
  destination,
  assessment: a,
  onDone,
}: {
  destination: { id: number; name: string; networkComponents: AccessComponents };
  assessment: AssessmentDTO | null;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [assessedOn, setAssessedOn] = useState(a?.assessedOn ?? todayIso());
  const [roadAccess, setRoadAccess] = useState<RoadAccess | ''>(a?.roadAccess ?? '');
  const [effort, setEffort] = useState<EffortLevel | ''>(a?.effort ?? '');
  const [lastMile, setLastMile] = useState(a?.lastMileMinutes == null ? '' : String(a.lastMileMinutes));
  const [publicTransport, setPublicTransport] = useState(a?.publicTransport ?? false);
  const [facilities, setFacilities] = useState<SiteFacility[]>(a?.facilities ?? []);
  const [pwdFeatures, setPwdFeatures] = useState<PwdFeature[]>(a?.pwdFeatures ?? []);
  const [closedMonths, setClosedMonths] = useState<number[]>(a?.closedMonths ?? []);
  const [seasonalNotes, setSeasonalNotes] = useState(a?.seasonalNotes ?? '');
  const [notes, setNotes] = useState(a?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const minutes = lastMile.trim() === '' ? null : Number(lastMile);
  const preview =
    roadAccess && effort
      ? combineComponents({
          ...destination.networkComponents,
          ...assessmentComponents({ roadAccess, effort, lastMileMinutes: Number.isFinite(minutes) ? minutes : null, publicTransport, facilities, pwdFeatures }),
        })
      : null;

  const save = useMutation({
    mutationFn: (input: AssessmentInput) =>
      a ? api.put<{ assessment: AssessmentDTO }>(`/api/assessments/${a.id}`, input) : api.post<{ assessment: AssessmentDTO }>(`/api/destinations/${destination.id}/assessments`, input),
    onSuccess: async () => {
      toast.success(a ? 'Assessment updated – the score was recalculated.' : 'Assessment recorded – the score was recalculated.');
      await qc.invalidateQueries({ predicate: (q) => ASSESSMENT_KEYS.includes(String(q.queryKey[0])) });
      onDone();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });

  const submit = () => {
    const input = {
      assessedOn,
      roadAccess: roadAccess || undefined,
      effort: effort || undefined,
      lastMileMinutes: minutes,
      publicTransport,
      facilities,
      pwdFeatures,
      closedMonths,
      seasonalNotes,
      notes,
    } as AssessmentInput;
    const parsed = assessmentInputSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(input);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="space-y-5 pb-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date of the visit" htmlFor="as-date" required error={errors.assessedOn}>
            <Input id="as-date" type="date" max={todayIso()} value={assessedOn} invalid={!!errors.assessedOn} onChange={(e) => setAssessedOn(e.target.value)} />
          </Field>
          <Field label="Way to the site" htmlFor="as-road" required error={errors.roadAccess}>
            <Select id="as-road" value={roadAccess} invalid={!!errors.roadAccess} onChange={(e) => setRoadAccess(e.target.value as RoadAccess | '')}>
              <option value="">Choose…</option>
              {ROAD_ACCESS.map((r) => (
                <option key={r} value={r}>
                  {ROAD_ACCESS_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Transfer from the jump-off point"
            htmlFor="as-minutes"
            optional
            error={errors.lastMileMinutes}
            hint="Minutes by tricycle, boat or on foot from the last town or terminal."
          >
            <Input
              id="as-minutes"
              type="number"
              inputMode="numeric"
              min={0}
              max={720}
              value={lastMile}
              suffix="min"
              invalid={!!errors.lastMileMinutes}
              onChange={(e) => setLastMile(e.target.value)}
            />
          </Field>
          <div className="flex items-end pb-1">
            <Checkbox label="Public transport reaches the site" checked={publicTransport} onChange={(e) => setPublicTransport(e.target.checked)} />
          </div>
        </div>

        <Group title="Physical effort on site" error={errors.effort}>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Physical effort on site">
            {EFFORT_LEVELS.map((level) => (
              <label
                key={level}
                className="flex cursor-pointer gap-2.5 rounded-lg border border-line p-3 transition-colors hover:border-line-strong has-[:checked]:border-accent has-[:checked]:bg-accent-soft/50"
              >
                <input type="radio" name="effort" value={level} checked={effort === level} onChange={() => setEffort(level)} className="mt-0.5 accent-[var(--accent)]" />
                <span className="text-[13px]">
                  <span className="font-medium text-ink">{EFFORT_LABELS[level]}</span>
                  <span className="mt-0.5 block text-ink-3">{EFFORT_HINTS[level]}</span>
                </span>
              </label>
            ))}
          </div>
        </Group>

        <Group title="Visitor facilities present" hint="Tick what a visitor can actually use today.">
          <ChipGroup<SiteFacility>
            label="Visitor facilities present"
            size="sm"
            value={facilities}
            onChange={setFacilities}
            options={SITE_FACILITIES.map((f) => ({ value: f, label: SITE_FACILITY_LABELS[f] }))}
          />
        </Group>

        <Group title="For persons with disability, seniors and families">
          <ChipGroup<PwdFeature>
            label="Features for persons with disability, seniors and families"
            size="sm"
            value={pwdFeatures}
            onChange={setPwdFeatures}
            options={PWD_FEATURES.map((f) => ({ value: f, label: PWD_FEATURE_LABELS[f] }))}
          />
        </Group>

        <Group title="Closed or unsafe months" hint="Typhoon season closures, trail rest periods, rough seas.">
          <ChipGroup<string>
            label="Closed or unsafe months"
            size="sm"
            value={closedMonths.map(String)}
            onChange={(v) => setClosedMonths(v.map(Number).sort((x, y) => x - y))}
            options={MONTH_OPTIONS}
          />
        </Group>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Seasonal notes" htmlFor="as-seasonal" optional error={errors.seasonalNotes}>
            <Textarea id="as-seasonal" rows={3} maxLength={500} value={seasonalNotes} onChange={(e) => setSeasonalNotes(e.target.value)} />
          </Field>
          <Field label="Assessor notes" htmlFor="as-notes" optional error={errors.notes} hint="Shown to staff only.">
            <Textarea id="as-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </div>

      {/* Stays in view at the bottom of the dialog while the fields scroll. */}
      <footer className="sticky bottom-0 -mx-6 -mb-3 flex flex-wrap items-center gap-3 border-t border-line bg-surface px-6 py-3.5">
        <div className="mr-auto min-w-0 text-[13px] text-ink-2" aria-live="polite">
          {preview ? (
            <span className="flex flex-wrap items-center gap-2">
              Score with this assessment: <GradeBadge grade={preview.grade} score={preview.score} size="sm" />
              {a && <span className="text-[12px] text-ink-3">(if it is the latest one)</span>}
            </span>
          ) : (
            <span className="text-ink-3">Choose the way to the site and the effort to preview the score.</span>
          )}
        </div>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {a ? 'Save changes' : 'Record assessment'}
        </Button>
      </footer>
    </form>
  );
}
