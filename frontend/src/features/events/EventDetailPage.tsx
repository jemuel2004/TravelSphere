import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarPlus, Download, ExternalLink, MapPin, Pencil, Share2, Sparkles, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { regionLabel } from '@shared/constants';
import { formatLatLng } from '@shared/geo';
import type { EventDetail } from '@shared/types';
import { EventCategoryBadge } from '@/components/domain/Badges';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { Menu } from '@/components/ui/Menu';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { Markdown } from '@/features/learn/Markdown';
import { PublishButtons, PublishNotice } from '@/features/publishing/PublishControls';
import { WeatherCard } from '@/features/destinations/WeatherCard';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { downloadBlob, googleCalendarUrl, hasEnded, icsFile, isHappening } from './calendar';
import { EventDateBadge } from './EventCard';

/** Days from today until a date (negative when it has passed). */
function daysUntil(iso: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((new Date(y!, m! - 1, d).getTime() - today.getTime()) / 86_400_000);
}

/**
 * A festival or event. Public Portal: dates, where it happens, add it to a calendar, the weather when it is close.
 * Admin Panel: the same page with editing, publishing and deleting.
 */
export default function EventDetailPage() {
  const { ref } = useParams();
  const { inAdmin, can, canPublish } = useManage();
  const paths = usePaths();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: ev, isLoading, error, refetch } = useQuery({
    queryKey: ['event', String(ref)],
    queryFn: async () => (await api.get<{ event: EventDetail }>(`/api/events/${ref}`)).event,
  });

  if (isLoading) return <LoadingPage />;
  if (error || !ev) {
    return (
      <Page>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Page>
    );
  }

  const ended = hasEnded(ev);
  const now = isHappening(ev);
  const days = daysUntil(ev.startsOn);
  const editable = can('events.edit') && (ev.status !== 'published' || canPublish);
  const publicUrl = `${window.location.origin}/events/${ev.slug}`;

  const remove = async () => {
    if (!(await confirm({ title: `Delete ${ev.title}?`, message: 'The event is removed from the calendar for good.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.del(`/api/events/${ev.id}`);
      qc.removeQueries({ queryKey: ['event'] });
      await qc.invalidateQueries({ predicate: (q) => ['events', 'admin-events', 'admin-summary', 'destination'].includes(String(q.queryKey[0])) });
      toast.success('Event deleted.');
      void navigate(paths.events);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const share = () => {
    if (typeof navigator.share === 'function') {
      navigator.share({ title: ev.title, url: publicUrl }).catch(() => undefined);
      return;
    }
    navigator.clipboard.writeText(publicUrl).then(
      () => toast.success('Link copied – paste it anywhere to share.'),
      () => toast.error('Could not copy the link.'),
    );
  };

  return (
    <Page wide>
      <PublishNotice type="events" id={ev.id} title={ev.title} status={ev.status} adminHref={`/admin/events/${ev.id}`} />
      <PageHeader
        back={{ to: paths.events, label: inAdmin ? 'Events' : 'Festivals & events' }}
        documentTitle={ev.title}
        eyebrow={
          <div className="flex flex-wrap items-center gap-1.5">
            <EventCategoryBadge category={ev.category} />
            {now && (
              <Badge tone="success" icon={<Sparkles />}>
                Happening now
              </Badge>
            )}
            {ended && <Badge>Ended</Badge>}
          </div>
        }
        title={ev.title}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="tabular font-medium text-ink">{fmt.dateRange(ev.startsOn, ev.endsOn)}</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-4 text-ink-3" aria-hidden /> {ev.locationName}, {ev.province}
            </span>
          </span>
        }
        actions={
          <>
            {!ended && ev.status === 'published' && (
              <Menu
                items={[
                  {
                    key: 'ics',
                    label: 'Apple, Outlook or phone (.ics)',
                    icon: <Download />,
                    onSelect: () => downloadBlob(icsFile(ev, publicUrl), `${ev.slug}.ics`),
                  },
                  {
                    key: 'google',
                    label: 'Google Calendar',
                    icon: <ExternalLink />,
                    onSelect: () => window.open(googleCalendarUrl(ev, publicUrl), '_blank', 'noopener,noreferrer'),
                  },
                ]}
                trigger={({ open, toggle, id }) => (
                  <Button variant="primary" icon={<CalendarPlus />} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}>
                    Add to calendar
                  </Button>
                )}
              />
            )}
            {ev.status === 'published' && <IconButton label="Share this event" icon={<Share2 />} variant="secondary" onClick={share} />}
            {inAdmin && editable && (
              <LinkButton to={`/admin/events/${ev.id}/edit`} icon={<Pencil />}>
                Edit
              </LinkButton>
            )}
            <PublishButtons type="events" id={ev.id} title={ev.title} status={ev.status} size="md" />
            {inAdmin && editable && <IconButton label={`Delete ${ev.title}`} icon={<Trash2 />} variant="secondary" onClick={() => void remove()} />}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card reveal title="About">
            <div className="flex gap-4">
              <EventDateBadge iso={ev.startsOn} className="max-sm:hidden" />
              <div className="min-w-0">
                <p className="text-[15px] leading-relaxed text-ink">{ev.summary}</p>
                {ev.description && <Markdown source={ev.description} className="mt-3" />}
              </div>
            </div>
            {!ended && (
              <p className="mt-4 rounded-lg bg-subtle px-3.5 py-2.5 text-[13px] text-ink-2">
                {now
                  ? 'It is on right now.'
                  : days === 1
                    ? 'It starts tomorrow.'
                    : `It starts in ${fmt.plural(days, 'day')}.`}{' '}
                Dates and programs can change – confirm with the organisers or the local tourism office before you travel.
              </p>
            )}
          </Card>

          {ev.destination && (
            <Link
              to={paths.destination(ev.destination)}
              className="group flex items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-ink-3">Where it happens</p>
                <p className="mt-0.5 text-[15.5px] font-semibold text-ink group-hover:text-accent-ink">{ev.destination.name}</p>
                <p className="mt-0.5 text-[13px] text-ink-2">Getting there, accessibility, reviews and places nearby.</p>
              </div>
              <ArrowRight className="size-5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-1" aria-hidden />
            </Link>
          )}
        </div>

        <aside className="min-w-0 space-y-6" aria-label="Details">
          <Card reveal title="Where & when">
            <MiniMap lat={ev.latitude} lng={ev.longitude} zoom={13} className="mb-4 h-44 overflow-hidden rounded-lg" />
            <DescriptionList
              className="xs:grid-cols-[minmax(5.5rem,auto)_1fr]"
              items={[
                { label: 'Dates', value: fmt.dateRange(ev.startsOn, ev.endsOn) },
                { label: 'Venue', value: ev.locationName },
                { label: 'Province', value: `${ev.province} · ${regionLabel(ev.regionCode)}` },
                { label: 'Coordinates', value: <span className="tabular">{formatLatLng(ev.latitude, ev.longitude, 4)}</span> },
                {
                  label: 'Website',
                  value: ev.website && (
                    <a href={ev.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-accent-ink hover:underline">
                      {ev.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                      <ExternalLink className="size-3 shrink-0" aria-hidden />
                    </a>
                  ),
                  hidden: !ev.website,
                },
                { label: 'Added by', value: ev.createdBy?.fullName, hidden: !inAdmin || !ev.createdBy },
                { label: 'Last change', value: fmt.dateTime(ev.updatedAt), hidden: !inAdmin },
              ]}
            />
            {ev.destination && (
              <LinkButton to={paths.map({ focus: ev.destination.id })} size="sm" className="mt-4">
                Show the place on the map
              </LinkButton>
            )}
          </Card>

          {/* The forecast only reaches about a week ahead. */}
          {!ended && days <= 7 && <WeatherCard lat={ev.latitude} lng={ev.longitude} />}
        </aside>
      </div>
    </Page>
  );
}
