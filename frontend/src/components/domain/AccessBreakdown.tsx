import { CircleAlert, CircleCheck, ClipboardList, Radar } from 'lucide-react';
import { ACCESS_COMPONENT_INFO, ACCESS_COMPONENTS, gradeFor, type AccessComponents, type AccessNote } from '@shared/accessibility';
import { ACCESS_GRADE_HINTS, ACCESS_GRADE_LABELS, type AccessGrade } from '@shared/constants';
import { cn } from '@/components/ui/cn';
import { gradeColor } from '@/lib/destinations';
import { GradeBadge } from './Badges';

/** The score as a ring that fills to its value, in the colour of the grade. */
export function ScoreRing({ score, grade, provisional, size = 96 }: { score: number | null; grade: AccessGrade | null; provisional?: boolean; size?: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, score ?? 0));
  const color = gradeColor(grade);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={score == null ? 'No accessibility score' : `Accessibility score ${Math.round(v)} out of 100, grade ${grade}`}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--subtle)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          className="transition-[stroke-dashoffset] duration-1000 ease-out"
          opacity={provisional ? 0.6 : 1}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center leading-none" aria-hidden>
        <div>
          <div className="text-[1.65rem] font-bold tabular text-ink">{score == null ? '–' : Math.round(v)}</div>
          <div className="mt-0.5 text-[10.5px] font-medium uppercase tracking-wider text-ink-3">of 100</div>
        </div>
      </div>
    </div>
  );
}

/**
 * The accessibility index of a place: score, grade, the six components with their weights and sources, and the
 * plain-language strengths and cautions. Components that need an on-site assessment are shown as missing.
 */
export function AccessBreakdown({
  score,
  grade,
  provisional,
  components,
  notes = [],
  compact,
}: {
  score: number | null;
  grade: AccessGrade | null;
  provisional: boolean;
  components: AccessComponents;
  notes?: AccessNote[];
  compact?: boolean;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <ScoreRing score={score} grade={grade} provisional={provisional} size={compact ? 76 : 96} />
        <div className="min-w-0">
          <GradeBadge grade={grade} score={score} provisional={provisional} showLabel />
          <p className="mt-2 text-[13px] text-ink-2">{grade ? ACCESS_GRADE_HINTS[grade] : 'Not enough information to rate this place yet.'}</p>
          {provisional && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-warning-ink">
              <ClipboardList className="mt-px size-3.5 shrink-0" aria-hidden />
              Provisional – based on distances to airports, ports and hospitals only, until an assessor visits the site.
            </p>
          )}
        </div>
      </div>
      <ul className="space-y-3" aria-label="Score components">
        {ACCESS_COMPONENTS.map((key, i) => {
          const info = ACCESS_COMPONENT_INFO[key];
          const value = components[key];
          return (
            <li key={key} className="animate-enter" style={{ animationDelay: `${i * 50}ms` }}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="flex min-w-0 items-center gap-1.5 text-ink" title={info.description}>
                  {info.source === 'network' ? (
                    <Radar className="size-3.5 shrink-0 text-ink-3" aria-label="From the facility network" />
                  ) : (
                    <ClipboardList className="size-3.5 shrink-0 text-ink-3" aria-label="From the on-site assessment" />
                  )}
                  <span className="truncate">{info.label}</span>
                  <span className="shrink-0 text-[11.5px] text-ink-3">{Math.round(info.weight * 100)}%</span>
                </span>
                <span className="tabular shrink-0 font-semibold text-ink">{value == null ? <span className="font-normal text-ink-3">needs assessment</span> : Math.round(value)}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-subtle" aria-hidden>
                {value != null && (
                  <div
                    className="h-full rounded-full transition-[width] duration-700 ease-out"
                    style={{ width: `${Math.max(2, value)}%`, background: gradeColor(gradeFor(value)) }}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {notes.length > 0 && (
        <ul className={cn('grid gap-1.5 text-[13px]', !compact && 'sm:grid-cols-2')}>
          {notes.map((n) => (
            <li key={n.text} className={cn('flex items-start gap-2', n.tone === 'good' ? 'text-success-ink' : 'text-warning-ink')}>
              {n.tone === 'good' ? <CircleCheck className="mt-px size-4 shrink-0" aria-hidden /> : <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />}
              <span className="text-ink-2">{n.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Legend of the five grades (map legend, methodology page). */
export function GradeLegend({ className }: { className?: string }) {
  return (
    <ul className={cn('space-y-1.5', className)}>
      {(['A', 'B', 'C', 'D', 'E'] as const).map((g) => (
        <li key={g} className="flex items-center gap-2.5 text-[13px]">
          <GradeBadge grade={g} size="sm" />
          <span className="text-ink">{ACCESS_GRADE_LABELS[g]}</span>
        </li>
      ))}
    </ul>
  );
}
