import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarHeart,
  ClipboardList,
  Clock,
  ExternalLink,
  Globe,
  Lightbulb,
  Map as MapIcon,
  MapPin,
  MessageSquareWarning,
  Navigation,
  Pencil,
  Phone,
  Plus,
  Share2,
  Ticket,
  Trash2,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ACTIVITY_LABELS,
  EFFORT_LABELS,
  FACILITY_KIND_LABELS,
  MONTHS,
  PWD_FEATURE_LABELS,
  ROAD_ACCESS_LABELS,
  SITE_FACILITY_LABELS,
  regionLabel,
} from '@shared/constants';
import { formatDistance, formatDuration, formatLatLng } from '@shared/geo';
import type { ArticleSummary, AssessmentDTO, DestinationDetail, Paginated } from '@shared/types';
import { SeasonStrip } from '@/components/charts/SeasonStrip';
import { AccessBreakdown } from '@/components/domain/AccessBreakdown';
import { CategoryBadge, EventCategoryBadge, GradeBadge } from '@/components/domain/Badges';
import { PhotoMosaic } from '@/components/domain/PhotoGallery';
import { Stars } from '@/components/domain/StarRating';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { ArticleThumb } from '@/features/learn/ArticleCover';
import { Markdown } from '@/features/learn/Markdown';
import { PublishButtons, PublishNotice } from '@/features/publishing/PublishControls';
import { AddToTrip } from '@/features/trips/AddToTrip';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { siteName, sourceRecord } from '@/lib/credits';
import { FACILITY_ICONS, feeText, monthRanges, networkComponents, ratingText } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';
import { useStatusScope } from '@/services/queries';
import { AssessmentFormModal } from './AssessmentForm';
import { FavoriteButton } from './favorites';
import { NearbyPlaces } from './NearbyPlaces';
import { useDestination } from './queries';
import { ReviewsSection } from './ReviewsSection';
import { WeatherCard } from './WeatherCard';

/** The network components of the stored score (airports, ports, hospitals) – the base an assessment adds to. */

function ShareButton({ name }: { name: string }) {
  const toast = useToast();
  return (
    <IconButton
      label="Share this place"
      icon={<Share2 />}
      variant="secondary"
      onClick={() => {
        const url = window.location.href;
        if (typeof navigator.share === 'function') {
          navigator.share({ title: name, url }).catch(() => undefined);
          return;
        }
        navigator.clipboard.writeText(url).then(
          () => toast.success('Link copied – paste it anywhere to share.'),
          () => toast.error('Could not copy the link.'),
        );
      }}
    />
  );
}

/** How to get there: the nearest airport, port, terminal and hospital, with distance and an estimated drive. */
function GettingThere({ d }: { d: DestinationDetail }) {
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}`;
  return (
    <Card
      reveal
      title="Getting there"
      description="Nearest gateways and services, as the crow flies, with an estimated drive."
      actions={
        <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline">
          <Navigation className="size-4" aria-hidden /> Directions
          <span className="sr-only">(opens Google Maps in a new tab)</span>
        </a>
      }
    >
      {d.nearestFacilities.length === 0 ? (
        <p className="text-[13.5px] text-ink-3">No airports, ports or hospitals are on record nearby yet.</p>
      ) : (
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {d.nearestFacilities.map((n) => {
            const Icon = FACILITY_ICONS[n.kind];
            return (
              <li key={n.kind} className="flex items-start gap-3 rounded-lg bg-subtle/70 p-3">
                {/* The same symbol and colour as on the map. */}
                <span className="facility-pin mt-0.5 shrink-0" data-kind={n.kind} aria-hidden>
                  <Icon />
                </span>
                <div className="min-w-0 text-[13px]">
                  <p className="text-[11.5px] font-medium uppercase tracking-wide text-ink-3">{FACILITY_KIND_LABELS[n.kind]}</p>
                  <p className="truncate font-medium text-ink" title={n.facility.name}>
                    {n.facility.name}
                    {n.facility.code && <span className="ml-1 text-ink-3">({n.facility.code})</span>}
                  </p>
                  <p className="tabular text-ink-2">
                    {formatDistance(n.distanceM)} · about {formatDuration(n.minutes)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {d.travelTips && (
        <div className="mt-4 flex gap-2.5 rounded-lg border border-sun/40 bg-sun/10 p-3.5 text-[13.5px] text-ink-2">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-sun" aria-hidden />
          <div className="min-w-0">
            <p className="font-semibold text-ink">Travel tips</p>
            <Markdown source={d.travelTips} className="mt-1 text-[13.5px]" />
          </div>
        </div>
      )}
    </Card>
  );
}

/** What the latest on-site assessment found (the details behind the score). */
function AssessmentFacts({ a }: { a: AssessmentDTO }) {
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="mb-3 text-[12.5px] text-ink-3">
        Assessed on site on {fmt.date(a.assessedOn)}
        {a.assessedBy && ` by ${a.assessedBy.fullName}`}
      </p>
      <DescriptionList
        items={[
          { label: 'Way to the site', value: ROAD_ACCESS_LABELS[a.roadAccess] },
          { label: 'Transfer', value: a.lastMileMinutes == null ? null : `${a.lastMileMinutes} min from the jump-off point`, hidden: a.lastMileMinutes == null },
          { label: 'Public transport', value: a.publicTransport ? 'Reaches the site' : 'Does not reach the site' },
          { label: 'Physical effort', value: EFFORT_LABELS[a.effort] },
          {
            label: 'Facilities',
            value: a.facilities.length ? a.facilities.map((f) => SITE_FACILITY_LABELS[f]).join(', ') : 'None recorded',
          },
          {
            label: 'For persons with disability',
            value: a.pwdFeatures.length ? a.pwdFeatures.map((f) => PWD_FEATURE_LABELS[f]).join(', ') : 'None recorded',
          },
          { label: 'Closed or unsafe', value: a.closedMonths.map((m) => MONTHS[m - 1]).join(', '), hidden: a.closedMonths.length === 0 },
          { label: 'Seasonal notes', value: a.seasonalNotes, hidden: !a.seasonalNotes },
        ]}
      />
    </div>
  );
}

/** Staff: every assessment of the place, newest first – and the button to record a new one. */
function AssessmentHistory({ d }: { d: DestinationDetail }) {
  const { can, user, canPublish } = useManage();
  const [editing, setEditing] = useState<AssessmentDTO | null>(null);
  const [recording, setRecording] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['assessments', d.id],
    queryFn: async () => (await api.get<{ items: AssessmentDTO[] }>(`/api/destinations/${d.id}/assessments`)).items,
  });
  const record = can('assessments.record');
  const target = { id: d.id, name: d.name, networkComponents: networkComponents(d.access.components) };
  return (
    <Card
      reveal
      id="assessments"
      className="scroll-mt-4"
      title="Assessment history"
      description="Visible to staff only. The latest assessment sets the score."
      actions={
        record && (
          <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setRecording(true)}>
            Record assessment
          </Button>
        )
      }
    >
      {error ? (
        <ErrorState error={error} />
      ) : isLoading ? (
        <p className="text-[13px] text-ink-3">Loading…</p>
      ) : !data?.length ? (
        <p className="text-[13.5px] text-ink-3">Nobody has assessed this place on site yet – its score is provisional.</p>
      ) : (
        <ol className="divide-y divide-line">
          {data.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
              <span className="tabular font-medium text-ink">{fmt.date(a.assessedOn)}</span>
              {i === 0 && <Badge tone="accent">Latest</Badge>}
              <span className="text-ink-2">
                {ROAD_ACCESS_LABELS[a.roadAccess]} · {EFFORT_LABELS[a.effort]} effort
              </span>
              <span className="text-ink-3">{a.assessedBy?.fullName ?? 'Former staff'}</span>
              {record && (a.assessedBy?.id === user?.id || canPublish) && (
                <Button size="sm" variant="ghost" icon={<Pencil />} className="ml-auto" onClick={() => setEditing(a)}>
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
      <AssessmentFormModal open={recording} onClose={() => setRecording(false)} destination={target} />
      <AssessmentFormModal open={!!editing} onClose={() => setEditing(null)} destination={target} assessment={editing} />
    </Card>
  );
}

function RelatedGuides({ id }: { id: number }) {
  const scope = useStatusScope('articles');
  const { data } = useQuery({
    queryKey: ['destination-guides', id, scope],
    queryFn: () => api.get<Paginated<ArticleSummary>>('/api/articles', { destinationId: id, pageSize: 4, status: scope }),
  });
  if (!data?.items.length) return null;
  return (
    <Card reveal title="Guides about this place">
      <ul className="space-y-3">
        {data.items.map((a) => (
          <li key={a.id}>
            <Link to={`/guides/${a.slug}`} className="group flex items-center gap-3">
              <ArticleThumb article={a} className="size-14 shrink-0 rounded-lg" />
              <span className="min-w-0">
                <span className="line-clamp-2 text-[13.5px] font-medium leading-snug text-ink group-hover:text-accent-ink">{a.title}</span>
                <span className="text-[12px] text-ink-3">{a.readingMinutes} min read</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * A destination's page. Public Portal: photos, what to expect, how to get there, how accessible it is, the weather,
 * reviews and places nearby. Admin Panel: the same page with editing, publishing and on-site assessments.
 */
export default function DestinationDetailPage() {
  const { ref } = useParams();
  const { inAdmin, isStaff, can, canEdit, canPublish } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { data: d, isLoading, error, refetch } = useDestination(ref);

  if (isLoading) return <LoadingPage />;
  if (error || !d) {
    return (
      <Page>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Page>
    );
  }

  const fee = feeText(d.entranceFee);
  const months = monthRanges(d.bestMonths);
  const record = sourceRecord(d.source, d.sourceRef);
  const editable = canEdit('destinations') && (d.status !== 'published' || canPublish);
  const back = inAdmin
    ? canEdit('destinations')
      ? { to: paths.destinations(), label: 'Destinations' }
      : { to: '/admin', label: 'Dashboard' }
    : { to: paths.destinations(), label: 'All destinations' };

  const remove = async () => {
    if (!(await confirm({ title: `Delete ${d.name}?`, message: 'Its photos, reviews, assessments and trip stops are deleted too. This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.del(`/api/destinations/${d.id}`);
      qc.removeQueries({ queryKey: ['destination'] });
      await qc.invalidateQueries({ predicate: (q) => ['destinations', 'map-points', 'admin-summary', 'favorites'].includes(String(q.queryKey[0])) });
      toast.success(`${d.name} was deleted.`);
      void navigate(paths.destinations());
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PublishNotice type="destinations" id={d.id} title={d.name} status={d.status} adminHref={`/admin/destinations/${d.id}`} />
      <PageHeader
        back={back}
        documentTitle={d.name}
        eyebrow={
          <div className="flex flex-wrap items-center gap-2">
            <CategoryBadge category={d.category} />
            <span className="text-[12.5px] text-ink-3">{regionLabel(d.regionCode)}</span>
          </div>
        }
        title={d.name}
        description={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-4 shrink-0 text-ink-3" aria-hidden />
              {d.municipality}, {d.province}
            </span>
            {d.ratingCount > 0 && (
              <a href="#reviews" className="inline-flex items-center gap-1.5 hover:underline">
                <Stars value={d.ratingAvg} size="sm" />
                <span className="tabular font-medium text-ink">{ratingText(d.ratingAvg)}</span>
                <span className="text-ink-3">({fmt.plural(d.ratingCount, 'review')})</span>
              </a>
            )}
          </div>
        }
        actions={
          <>
            {d.status === 'published' && !inAdmin && (
              <>
                <FavoriteButton id={d.id} name={d.name} saved={d.isFavorite} variant="button" />
                <AddToTrip destinationId={d.id} name={d.name} />
              </>
            )}
            <ShareButton name={d.name} />
            {editable && (
              <LinkButton to={paths.destinationEdit(d.id)} icon={<Pencil />}>
                Edit
              </LinkButton>
            )}
            <PublishButtons type="destinations" id={d.id} title={d.name} status={d.status} size="md" />
            {inAdmin && can('content.delete') && <IconButton label={`Delete ${d.name}`} icon={<Trash2 />} variant="secondary" onClick={() => void remove()} />}
          </>
        }
      />

      <PhotoMosaic photos={d.photos} alt={d.name} category={d.category} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card reveal title="About">
            {/* Descriptions from Wikipedia begin with their own summary: said once is enough. */}
            {!d.description?.startsWith(d.summary) && <p className="mb-3 text-[15px] leading-relaxed text-ink">{d.summary}</p>}
            {d.description && <Markdown source={d.description} />}
            {d.activities.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-[13px] font-semibold text-ink">Things to do</h3>
                <ul className="flex flex-wrap gap-1.5">
                  {d.activities.map((a) => (
                    <li key={a}>
                      <Link
                        to={paths.destinations({ activity: a })}
                        className="inline-flex rounded-full border border-line bg-surface px-2.5 py-1 text-[12.5px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                      >
                        {ACTIVITY_LABELS[a]}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(d.sourceUrl || d.attribution || record) && (
              <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1.5 border-t border-dashed border-line pt-3 text-[12.5px] text-ink-3">
                {d.sourceUrl && (
                  <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent-ink hover:underline">
                    Read more on {siteName(d.sourceUrl)}
                    <ExternalLink className="size-3 shrink-0" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                )}
                {d.attribution && <span>{d.attribution}</span>}
                {record && (
                  <span>
                    Location and facts:{' '}
                    <a href={record.url} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
                      {record.label}
                    </a>
                  </span>
                )}
              </div>
            )}
          </Card>

          <GettingThere d={d} />

          <NearbyPlaces d={d} />

          <Card
            reveal
            id="accessibility"
            title="Accessibility"
            description="How easy this place is to reach and to enjoy, from 0 to 100."
            actions={
              <Link to="/accessibility" className="text-[13px] font-medium text-accent-ink hover:underline">
                How it is rated
              </Link>
            }
          >
            <AccessBreakdown score={d.access.score} grade={d.access.grade} provisional={d.access.provisional} components={d.access.components} notes={d.access.notes} />
            {d.latestAssessment && <AssessmentFacts a={d.latestAssessment} />}
            {!inAdmin && d.status === 'published' && (
              <p className="mt-4 text-[12.5px] text-ink-3">
                Know something about ramps, roads or facilities here?{' '}
                <Link to={paths.suggest({ kind: 'accessibility', destinationId: d.id })} className="font-medium text-accent-ink hover:underline">
                  Tell us
                </Link>
                .
              </p>
            )}
          </Card>

          {isStaff && <AssessmentHistory d={d} />}

          <div id="reviews" className="scroll-mt-4">
            <ReviewsSection destination={d} />
          </div>
        </div>

        <aside className="min-w-0 space-y-6" aria-label="Details">
          <Card reveal title="Plan your visit">
            <DescriptionList
              className="xs:grid-cols-[minmax(6.5rem,auto)_1fr]"
              items={[
                {
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Ticket className="size-3.5" aria-hidden /> Entrance
                    </span>
                  ),
                  value: (
                    <>
                      {fee ?? 'Not known'}
                      {d.feeNotes && <span className="mt-0.5 block text-[12.5px] text-ink-3">{d.feeNotes}</span>}
                    </>
                  ),
                },
                {
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="size-3.5" aria-hidden /> Open
                    </span>
                  ),
                  value: d.openingHours,
                  hidden: !d.openingHours,
                },
                {
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarHeart className="size-3.5" aria-hidden /> Best time
                    </span>
                  ),
                  value: months,
                  hidden: !months,
                },
                {
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="size-3.5" aria-hidden /> Phone
                    </span>
                  ),
                  value: d.contactPhone && (
                    <a href={`tel:${d.contactPhone.replace(/[^\d+]/g, '')}`} className="text-accent-ink hover:underline">
                      {d.contactPhone}
                    </a>
                  ),
                  hidden: !d.contactPhone,
                },
                {
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Globe className="size-3.5" aria-hidden /> Website
                    </span>
                  ),
                  value: d.website && (
                    <a href={d.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-accent-ink hover:underline">
                      {d.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                      <ExternalLink className="size-3 shrink-0" aria-hidden />
                    </a>
                  ),
                  hidden: !d.website,
                },
                { label: 'Address', value: d.address, hidden: !d.address },
              ]}
            />
            {(d.bestMonths.length > 0 || (d.latestAssessment?.closedMonths.length ?? 0) > 0) && (
              <div className="mt-4 border-t border-line pt-4">
                <h3 className="mb-2 text-[13px] font-semibold text-ink">When to go</h3>
                <SeasonStrip best={d.bestMonths} closed={d.latestAssessment?.closedMonths ?? []} />
              </div>
            )}
          </Card>

          <Card reveal title="Location" padded={false}>
            <div className="px-5 pb-4 pt-3">
              <MiniMap lat={d.latitude} lng={d.longitude} zoom={12} className="h-48 overflow-hidden rounded-lg" />
              <p className="tabular mt-2 text-[12.5px] text-ink-3">{formatLatLng(d.latitude, d.longitude, 4)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <LinkButton to={paths.map({ focus: d.id })} size="sm" icon={<MapIcon />}>
                  Show on map
                </LinkButton>
                {!inAdmin && d.status === 'published' && (
                  <LinkButton to={paths.suggest({ kind: 'update', destinationId: d.id })} size="sm" variant="ghost" icon={<MessageSquareWarning />}>
                    Suggest a correction
                  </LinkButton>
                )}
              </div>
            </div>
          </Card>

          <WeatherCard lat={d.latitude} lng={d.longitude} />

          {d.upcomingEvents.length > 0 && (
            <Card reveal title="Coming up">
              <ul className="space-y-3">
                {d.upcomingEvents.map((e) => (
                  <li key={e.id}>
                    <Link to={paths.event(e)} className="group block">
                      <span className="block text-[13.5px] font-medium text-ink group-hover:text-accent-ink">{e.title}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-3">
                        {fmt.dateRange(e.startsOn, e.endsOn)} <EventCategoryBadge category={e.category} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <RelatedGuides id={d.id} />

          {d.nearby.length > 0 && (
            <Card reveal title="Nearby">
              <ul className="divide-y divide-line">
                {d.nearby.map(({ destination: n, distanceM }) => (
                  <li key={n.id}>
                    <Link to={paths.destination(n)} className="group flex items-center gap-3 py-2.5">
                      <GradeBadge grade={n.access.grade} provisional={n.access.provisional} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium text-ink group-hover:text-accent-ink">{n.name}</span>
                        <span className="block truncate text-[12px] text-ink-3">{n.municipality}</span>
                      </span>
                      <span className="tabular shrink-0 text-[12.5px] text-ink-3">{formatDistance(distanceM)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {inAdmin && (
            <Card title="Record" className="text-[12.5px]">
              <DescriptionList
                className="text-[13px]"
                items={[
                  { label: 'Added', value: `${fmt.date(d.createdAt)}${d.createdBy ? ` by ${d.createdBy.fullName}` : ''}` },
                  { label: 'Last change', value: fmt.dateTime(d.updatedAt) },
                  { label: 'Published', value: d.publishedAt ? fmt.date(d.publishedAt) : 'Not yet' },
                  { label: 'Public page', value: d.status === 'published' ? <Link to={`/destinations/${d.slug}`} className="text-accent-ink hover:underline">/destinations/{d.slug}</Link> : 'Not public' },
                ]}
              />
              {!can('assessments.record') && d.access.provisional && (
                <p className="mt-3 flex items-start gap-1.5 text-warning-ink">
                  <ClipboardList className="mt-px size-3.5 shrink-0" aria-hidden /> Waiting for an on-site assessment.
                </p>
              )}
            </Card>
          )}

          {!inAdmin && (
            <p className="flex items-start gap-1.5 px-1 text-[12px] text-ink-3">
              <BookOpen className="mt-px size-3.5 shrink-0" aria-hidden />
              Fees, hours and access can change. Check with the local tourism office before you travel.
            </p>
          )}
        </aside>
      </div>
    </Page>
  );
}
