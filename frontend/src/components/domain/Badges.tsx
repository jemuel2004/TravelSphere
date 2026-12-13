import { useState, type ReactNode } from 'react';
import { CircleCheck, CircleX, Clock, EyeOff, Globe, PencilLine } from 'lucide-react';
import {
  ACCESS_GRADE_HINTS,
  ACCESS_GRADE_LABELS,
  DESTINATION_CATEGORY_LABELS,
  EVENT_CATEGORY_LABELS,
  PUBLISH_STATUS_HINTS,
  PUBLISH_STATUS_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  SUGGESTION_STATUS_LABELS,
  type AccessGrade,
  type DestinationCategory,
  type EventCategory,
  type PublishStatus,
  type Role,
  type SuggestionStatus,
} from '@shared/constants';
import { Badge, type Tone } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { CATEGORY_ICONS, gradeColor, gradeInk, themeColor } from '@/lib/destinations';
import { ROLE_DISPLAY } from '@/lib/roles';

/** A person's role, e.g. "Tourism officer", in its own colour; hovering explains what the role may do. */
export function RoleBadge({ role }: { role: Role }) {
  const display = ROLE_DISPLAY[role];
  return (
    <Badge tone={display.tone} icon={<display.icon aria-hidden />} title={ROLE_DESCRIPTIONS[role]}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}

/** Draft / Published / Unpublished – the publishing state of content in the Admin Panel. */
export function PublishStatusBadge({ status }: { status: PublishStatus }) {
  const map: Record<PublishStatus, { tone: Tone; icon: ReactNode }> = {
    draft: { tone: 'warning', icon: <PencilLine /> },
    published: { tone: 'success', icon: <Globe /> },
    unpublished: { tone: 'neutral', icon: <EyeOff /> },
  };
  // Pops when the status changes (e.g. right after Publish), not on first render.
  const [shown, setShown] = useState(status);
  const [changed, setChanged] = useState(false);
  if (shown !== status) {
    setShown(status);
    setChanged(true);
  }
  return (
    <Badge key={status} tone={map[status].tone} icon={map[status].icon} title={PUBLISH_STATUS_HINTS[status]} className={changed ? 'animate-pop' : undefined}>
      {PUBLISH_STATUS_LABELS[status]}
    </Badge>
  );
}

export function SuggestionStatusBadge({ status }: { status: SuggestionStatus }) {
  const map: Record<SuggestionStatus, { tone: Tone; icon: ReactNode }> = {
    submitted: { tone: 'warning', icon: <Clock /> },
    accepted: { tone: 'success', icon: <CircleCheck /> },
    rejected: { tone: 'neutral', icon: <CircleX /> },
  };
  return (
    <Badge tone={map[status].tone} icon={map[status].icon}>
      {SUGGESTION_STATUS_LABELS[status]}
    </Badge>
  );
}

/** The category with its symbol on a luggage tag, tinted in the colour of its theme (coast, nature, culture, city, farm). */
export function CategoryBadge({ category, className }: { category: DestinationCategory; className?: string }) {
  const Icon = CATEGORY_ICONS[category];
  return (
    <span
      className={cn('tag max-w-full truncate', className)}
      style={{
        color: `color-mix(in srgb, ${themeColor(category)} 78%, var(--ink))`,
        background: `color-mix(in srgb, ${themeColor(category)} 12%, var(--surface))`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${themeColor(category)} 28%, transparent)`,
      }}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {DESTINATION_CATEGORY_LABELS[category]}
    </span>
  );
}

export function EventCategoryBadge({ category }: { category: EventCategory }) {
  return <Badge tone={category === 'festival' ? 'accent' : category === 'religious' ? 'info' : 'neutral'}>{EVENT_CATEGORY_LABELS[category]}</Badge>;
}

/**
 * The accessibility grade as a passport stamp: a round, slightly tilted stamp with the letter. A provisional grade
 * (no on-site assessment yet) is only outlined, with a dashed edge, and says so on hover and to screen readers.
 */
export function GradeBadge({
  grade,
  score,
  provisional,
  size = 'md',
  showLabel,
  className,
}: {
  grade: AccessGrade | null;
  score?: number | null;
  provisional?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}) {
  const color = gradeColor(grade);
  const dims = { sm: 'size-6 text-[12.5px]', md: 'size-9 text-[17px]', lg: 'size-[3.25rem] text-[25px]' }[size];
  const title = grade
    ? `Accessibility ${grade}${score != null ? ` (${Math.round(score)}/100)` : ''}: ${ACCESS_GRADE_LABELS[grade]}${provisional ? ' – provisional, no on-site assessment yet' : ''}. ${ACCESS_GRADE_HINTS[grade]}`
    : 'Accessibility not rated yet';
  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={title}>
      <span
        aria-hidden
        className={cn('relative grid shrink-0 -rotate-[8deg] place-items-center rounded-full font-display font-bold leading-none', dims)}
        style={
          provisional
            ? { background: `color-mix(in srgb, ${color} 14%, var(--surface))`, color: 'var(--ink)', border: `2px dashed ${color}` }
            : { background: color, color: gradeInk(grade), boxShadow: '0 1px 2px rgb(0 0 0 / 0.18)' }
        }
      >
        {/* The inner ring of the stamp. */}
        {!provisional && size !== 'sm' && <span className="absolute inset-[3px] rounded-full border border-dashed border-current opacity-45" />}
        <span className="relative">{grade ?? '–'}</span>
      </span>
      <span className="sr-only">{title}</span>
      {showLabel && (
        <span className="min-w-0 leading-tight">
          <span className="block text-[13.5px] font-semibold text-ink">{grade ? ACCESS_GRADE_LABELS[grade] : 'Not rated'}</span>
          <span className="block text-[12px] text-ink-3">
            {score != null ? `${Math.round(score)} / 100` : 'No score'}
            {provisional ? ' · provisional' : ''}
          </span>
        </span>
      )}
    </span>
  );
}
