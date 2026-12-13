import {
  ArrowRight,
  BedDouble,
  BookOpenText,
  CalendarPlus,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  DatabaseZap,
  FileChartColumn,
  FilePenLine,
  Lightbulb,
  MapPinPlus,
  Megaphone,
  Map as MapIcon,
  Plane,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { CONTENT_TYPE_LABELS, type ContentType, type Role } from '@shared/constants';
import { can } from '@shared/permissions';
import type { AdminSummary } from '@shared/types';
import { RoleBadge } from '@/components/domain/Badges';
import { Avatar } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { useAdminSummary } from '@/services/queries';

const CONTENT_PATHS: Record<ContentType, string> = {
  destinations: '/admin/destinations',
  articles: '/admin/guides',
  events: '/admin/events',
  layers: '/admin/layers',
};

/** One line under the greeting: what this person is here to do. */
const ROLE_PURPOSE: Record<Exclude<Role, 'traveler'>, string> = {
  admin: 'You publish what travellers see, manage the accounts and keep the information trustworthy.',
  officer: 'You keep destinations, guides and events up to date and answer travellers’ suggestions.',
  assessor: 'You assess how accessible the destinations are and keep the airports, ports and hospitals current.',
};

type Tone = 'warning' | 'accent';
const TONE_CLASS: Record<Tone, string> = {
  warning: 'bg-warning-soft text-warning-ink',
  accent: 'bg-accent-soft text-accent-ink',
};

interface Task {
  key: string;
  icon: LucideIcon;
  tone: Tone;
  count: number;
  title: string;
  detail: string;
  to: string;
  action: string;
}

/** Work waiting for this person, most urgent first. Only what is not zero – an empty list means all caught up. */
function tasksFor(s: AdminSummary, role: Role | undefined): Task[] {
  const tasks: Task[] = [];
  if (s.suggestions && s.suggestions.open > 0) {
    tasks.push({
      key: 'suggestions',
      icon: Lightbulb,
      tone: 'warning',
      count: s.suggestions.open,
      title: s.suggestions.open === 1 ? 'Suggestion to answer' : 'Suggestions to answer',
      detail: s.suggestions.submittedLast7Days ? `${fmt.plural(s.suggestions.submittedLast7Days, 'new suggestion')} this week` : 'From travellers – accept or decline with a short answer.',
      to: '/admin/suggestions',
      action: 'Answer',
    });
  }
  const drafts = s.content.filter((c) => c.draft > 0);
  if (drafts.length > 0) {
    const publisher = can(role, 'content.publish');
    tasks.push({
      key: 'drafts',
      icon: FilePenLine,
      tone: publisher ? 'warning' : 'accent',
      count: drafts.reduce((n, c) => n + c.draft, 0),
      title: publisher ? 'Drafts ready to publish' : 'Drafts waiting for an administrator',
      detail: drafts.map((c) => `${CONTENT_TYPE_LABELS[c.type]}: ${fmt.number(c.draft)}`).join(' · '),
      to: `${CONTENT_PATHS[drafts[0]!.type]}?status=draft`,
      action: publisher ? 'Publish' : 'Open',
    });
  }
  if (s.assessments && s.assessments.unassessed + s.assessments.stale > 0) {
    const { unassessed, stale } = s.assessments;
    tasks.push({
      key: 'assessments',
      icon: ClipboardCheck,
      tone: 'accent',
      count: unassessed + stale,
      title: 'Destinations due for an assessment',
      detail: [unassessed && `${fmt.number(unassessed)} never assessed`, stale && `${fmt.number(stale)} assessed more than a year ago`].filter(Boolean).join(' · '),
      to: '/admin/assessments?due=true',
      action: 'Assess',
    });
  }
  return tasks;
}

/** The things each role does most often – an even number, for the two columns. */
function actionsFor(role: Role | undefined): { to: string; label: string; icon: LucideIcon }[] {
  if (role === 'admin') {
    return [
      { to: '/admin/destinations/new', label: 'Add a destination', icon: MapPinPlus },
      { to: '/admin/import', label: 'Import data', icon: DatabaseZap },
      { to: '/admin/guides/new?category=advisory', label: 'Post a travel advisory', icon: Megaphone },
      { to: '/admin/events/new', label: 'Add an event', icon: CalendarPlus },
      { to: '/admin/suggestions', label: 'Answer suggestions', icon: Lightbulb },
      { to: '/admin/users', label: 'Manage users', icon: Users },
    ];
  }
  if (role === 'officer') {
    return [
      { to: '/admin/destinations/new', label: 'Add a destination', icon: MapPinPlus },
      { to: '/admin/import', label: 'Import data', icon: DatabaseZap },
      { to: '/admin/guides/new', label: 'Write a travel guide', icon: BookOpenText },
      { to: '/admin/events/new', label: 'Add an event', icon: CalendarPlus },
      { to: '/admin/places', label: 'Places to stay & eat', icon: BedDouble },
      { to: '/admin/suggestions', label: 'Answer suggestions', icon: Lightbulb },
    ];
  }
  return [
    { to: '/admin/assessments?due=true', label: 'Assessments due', icon: ClipboardCheck },
    { to: '/admin/facilities', label: 'Airports, ports & hospitals', icon: Plane },
    { to: '/admin/import', label: 'Import facilities', icon: DatabaseZap },
    { to: '/admin/suggestions', label: 'Answer suggestions', icon: Lightbulb },
    { to: '/admin/map?color=grade', label: 'Accessibility map', icon: MapIcon },
    { to: '/admin/reports', label: 'Statistics & reports', icon: FileChartColumn },
  ];
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** Admin Panel home: what needs doing now, the usual shortcuts and a few numbers – the details live in each module. */
export default function DashboardPage() {
  const { user } = useAuth();
  const summary = useAdminSummary();
  const s = summary.data;
  const role = user?.role;

  return (
    <Page wide>
      <PageHeader
        title={`${greeting()}${user ? `, ${user.fullName.split(' ')[0]}` : ''}`}
        documentTitle="Dashboard"
        description={
          user && user.role !== 'traveler' ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RoleBadge role={user.role} />
              <span>{ROLE_PURPOSE[user.role]}</span>
            </span>
          ) : undefined
        }
      />

      {summary.error ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : !s ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <TaskList tasks={tasksFor(s, role)} />
            {s.recentActivity && <RecentActivity entries={s.recentActivity.slice(0, 6)} />}
          </div>
          <div className="space-y-6">
            <Card title="Shortcuts" className="animate-enter [animation-delay:80ms]">
              <div className="grid grid-cols-2 gap-2">
                {actionsFor(role).map((a) => (
                  <Link
                    key={a.to}
                    to={a.to}
                    className="group flex min-h-[3.25rem] items-center gap-2.5 rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-[13.5px] font-medium leading-snug text-ink transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-accent-line hover:bg-accent-soft/60 active:scale-[0.98]"
                  >
                    <a.icon className="size-[18px] shrink-0 text-accent-ink transition-transform duration-200 group-hover:scale-110" aria-hidden />
                    <span>{a.label}</span>
                  </Link>
                ))}
              </div>
            </Card>
            <AtAGlance s={s} role={role} />
          </div>
        </div>
      )}
    </Page>
  );
}

function TaskList({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) {
    return (
      <Card className="animate-enter">
        <div className="flex items-center gap-4 py-2">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-success-soft text-success-ink">
            <CircleCheck className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-ink">You are all caught up</h2>
            <p className="text-[13.5px] text-ink-2">Nothing needs your attention right now. New work will show up here.</p>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Needs your attention" description="Most urgent first. Click a task to open it." padded={false} className="animate-enter">
      <ul className="divide-y divide-line border-t border-line">
        {tasks.map((t) => (
          <li key={t.key}>
            <Link to={t.to} className="group flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-hover/60">
              <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg [&_svg]:size-5', TONE_CLASS[t.tone])}>
                <t.icon aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium text-ink">{t.title}</span>
                <span className="block text-[12.5px] leading-snug text-ink-3">{t.detail}</span>
              </span>
              <span className="tabular shrink-0 text-[1.35rem] font-semibold leading-none text-ink">{fmt.number(t.count)}</span>
              <span className="hidden shrink-0 items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-[13px] font-medium text-ink-2 transition-colors group-hover:border-accent-line group-hover:text-accent-ink sm:inline-flex">
                {t.action}
                <ArrowRight className="size-3.5" aria-hidden />
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-3 sm:hidden" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AtAGlance({ s, role }: { s: AdminSummary; role: Role | undefined }) {
  const items: { label: string; value: number; to?: string }[] = [
    { label: 'Published destinations', value: s.overview.publishedDestinations, to: can(role, 'destinations.edit') ? '/admin/destinations?status=published' : '/admin/map' },
    { label: 'Places to stay & eat', value: s.overview.places, to: can(role, 'places.edit') ? '/admin/places' : undefined },
    { label: 'Transport, health & safety points', value: s.overview.facilities, to: can(role, 'facilities.edit') ? '/admin/facilities' : undefined },
    { label: 'Reviews, last 30 days', value: s.overview.reviewsLast30Days, to: can(role, 'reviews.moderate') ? '/admin/reviews' : undefined },
    { label: 'Trips planned by travellers', value: s.overview.tripsPlanned },
    ...(s.assessments ? [{ label: 'Assessments, last 30 days', value: s.assessments.recordedLast30Days, to: '/admin/assessments' }] : []),
    { label: 'Registered travellers', value: s.overview.travelers, to: can(role, 'users.manage') ? '/admin/users' : undefined },
  ];
  return (
    <Card
      title="At a glance"
      className="animate-enter [animation-delay:140ms]"
      actions={
        <LinkButton to="/admin/reports" size="sm" variant="ghost" iconRight={<ArrowRight />}>
          Reports
        </LinkButton>
      }
    >
      <ul className="grid grid-cols-2 gap-2">
        {items.map((i, index) => {
          const body = (
            <>
              <span className="tabular block text-[1.35rem] font-semibold leading-none text-ink">{fmt.number(i.value)}</span>
              <span className="mt-1.5 block text-[12.5px] leading-snug text-ink-3">{i.label}</span>
            </>
          );
          const cls = 'block h-full rounded-lg border border-line px-3 py-2.5';
          return (
            // An odd one out: the headline number spans both columns.
            <li key={i.label} className={cn(index === 0 && items.length % 2 === 1 && 'col-span-2')}>
              {i.to ? (
                <Link to={i.to} className={cn(cls, 'transition-colors hover:border-line-strong hover:bg-hover/50')}>
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function RecentActivity({ entries }: { entries: NonNullable<AdminSummary['recentActivity']> }) {
  return (
    <Card
      title="Recent activity"
      className="animate-enter [animation-delay:120ms]"
      actions={
        <LinkButton to="/admin/audit" size="sm" variant="ghost" iconRight={<ArrowRight />}>
          Audit log
        </LinkButton>
      }
      padded={false}
    >
      {entries.length === 0 ? (
        <p className="px-5 pb-5 text-[14px] text-ink-3">Nothing has happened yet.</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {entries.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-5 py-3">
              <Avatar name={a.actor?.fullName ?? 'System'} className="size-7 text-[10.5px]" />
              <span className="min-w-0 flex-1 truncate text-[14px] text-ink" title={a.summary}>
                {a.summary}
              </span>
              <span className="hidden shrink-0 text-[12.5px] text-ink-3 sm:block">{fmt.relative(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
