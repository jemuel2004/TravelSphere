import { useQuery } from '@tanstack/react-query';
import { Accessibility, CalendarDays, ClipboardCheck, Landmark, MapPinned, MessageSquareText, Plane, Star } from 'lucide-react';
import { Link } from 'react-router';
import {
  ACCESS_GRADE_LABELS,
  DESTINATION_CATEGORY_LABELS,
  MONTH_NAMES,
  MONTHS,
  PWD_FEATURE_LABELS,
  regionLabel,
  REGIONS,
} from '@shared/constants';
import type { AreaDestination, PublicStats } from '@shared/types';
import { BarList } from '@/components/charts/BarList';
import { ChartFrame } from '@/components/charts/ChartFrame';
import { LineChart } from '@/components/charts/LineChart';
import { SegmentedBar } from '@/components/charts/SegmentedBar';
import { GradeBadge } from '@/components/domain/Badges';
import { Stars } from '@/components/domain/StarRating';
import { Page, PageHeader, StatTile } from '@/components/ui/Layout';
import { CountUp, Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { gradeColor, gradeInk, ratingText } from '@/lib/destinations';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** Whole numbers, also while CountUp animates through the fractions in between. */
const number = (v: number) => fmt.number(Math.round(v));

function PlaceList({ title, description, items, value }: { title: string; description: string; items: AreaDestination[]; value: (d: AreaDestination) => React.ReactNode }) {
  return (
    <Reveal as="section" className="print-plain rounded-xl border border-line bg-surface p-5 shadow-xs">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>
      {items.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-3">Not enough data yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line">
          {items.map((d, i) => (
            <li key={d.id}>
              <Link to={`/destinations/${d.slug}`} className="group flex items-center gap-3 py-2.5">
                <span className="tabular w-4 text-[12.5px] text-ink-3">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink group-hover:text-accent-ink">{d.name}</span>
                  <span className="block truncate text-[12.5px] text-ink-3">{d.province}</span>
                </span>
                {value(d)}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Reveal>
  );
}

/**
 * Public Portal → Statistics: what TravelSphere covers, how accessible the places are, when they are at their best and
 * what visitors think – counted from published destinations only. Every chart has a table view.
 */
export default function StatisticsPage() {
  const { data: s, isLoading, error, refetch } = useQuery({
    queryKey: ['stats', 'public'],
    queryFn: () => api.get<PublicStats>('/api/stats/public'),
  });

  return (
    <Page wide>
      <PageHeader
        title="Tourism statistics"
        description="What TravelSphere covers and how accessible the destinations are – counted from the published destination profiles and on-site assessments."
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading || !s ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : (
        <Content s={s} />
      )}
    </Page>
  );
}

function Content({ s }: { s: PublicStats }) {
  const t = s.totals;
  const assessedShare = t.destinations ? t.assessed / t.destinations : 0;
  const tiles = [
    { label: 'Destinations', value: t.destinations, icon: <MapPinned />, to: '/destinations', context: `in ${fmt.plural(t.provinces, 'province')}` },
    { label: 'Regions covered', value: t.regions, icon: <Landmark />, context: `of ${Object.keys(REGIONS).length}` },
    { label: 'Assessed on site', value: t.assessed, icon: <ClipboardCheck />, context: `${fmt.percent(assessedShare)} of destinations` },
    { label: 'Average accessibility', value: t.avgAccess ?? 0, icon: <Accessibility />, context: 'score out of 100', format: (n: number) => (t.avgAccess == null ? '–' : n.toFixed(1)) },
    { label: 'Visitor reviews', value: t.reviews, icon: <MessageSquareText /> },
    { label: 'Gateways & services', value: t.facilities, icon: <Plane />, context: 'transport, hospitals, police, tourist offices' },
    { label: 'Upcoming events', value: t.upcomingEvents, icon: <CalendarDays />, to: '/events' },
  ];
  const grades = s.byGrade.map((g) => ({
    key: g.grade,
    label: g.grade === 'unrated' ? 'Not graded' : `${g.grade} – ${ACCESS_GRADE_LABELS[g.grade]}`,
    value: g.count,
    color: gradeColor(g.grade === 'unrated' ? null : g.grade),
    ink: gradeInk(g.grade === 'unrated' ? null : g.grade),
  }));
  const regions = [...s.byRegion].sort((a, b) => b.count - a.count);
  const peak = Math.max(...s.bestMonths);

  return (
    <div className="space-y-6">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <li key={tile.label}>
            <StatTile
              label={tile.label}
              icon={tile.icon}
              to={tile.to}
              context={tile.context}
              value={<CountUp value={tile.value} format={tile.format ?? number} />}
              className="h-full"
            />
          </li>
        ))}
      </ul>

      <ChartFrame
        title="How accessible are the destinations?"
        description="Share of published destinations in each accessibility grade. Grades without an on-site assessment are provisional."
        table={{
          columns: [
            { key: 'grade', label: 'Grade' },
            { key: 'count', label: 'Destinations', align: 'right' },
            { key: 'share', label: 'Share', align: 'right' },
          ],
          rows: grades.map((g) => ({ grade: g.label, count: fmt.number(g.value), share: fmt.percent(t.destinations ? g.value / t.destinations : 0) })),
        }}
        actions={
          <Link to="/accessibility" className="mr-1 text-[12.5px] font-medium text-accent-ink hover:underline">
            How it is rated
          </Link>
        }
      >
        <SegmentedBar segments={grades} ariaLabel="Destinations by accessibility grade" />
      </ChartFrame>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartFrame
          title="Kinds of places"
          description="Published destinations by type."
          table={{
            columns: [
              { key: 'category', label: 'Type' },
              { key: 'count', label: 'Destinations', align: 'right' },
            ],
            rows: s.byCategory.map((c) => ({ category: DESTINATION_CATEGORY_LABELS[c.category], count: fmt.number(c.count) })),
          }}
        >
          <BarList
            ariaLabel="Destinations by type"
            items={s.byCategory.map((c) => ({ key: c.category, label: DESTINATION_CATEGORY_LABELS[c.category], value: c.count, href: `/destinations?category=${c.category}` }))}
          />
        </ChartFrame>

        <ChartFrame
          title="Regions"
          description="Destinations per region, with their average accessibility score and visitor rating."
          table={{
            columns: [
              { key: 'region', label: 'Region' },
              { key: 'count', label: 'Destinations', align: 'right' },
              { key: 'access', label: 'Avg. accessibility', align: 'right' },
              { key: 'rating', label: 'Avg. rating', align: 'right' },
            ],
            rows: regions.map((r) => ({
              region: regionLabel(r.regionCode),
              count: fmt.number(r.count),
              access: r.avgAccess == null ? '–' : r.avgAccess.toFixed(1),
              rating: ratingText(r.avgRating) ?? '–',
            })),
          }}
        >
          <BarList
            ariaLabel="Destinations by region"
            items={regions.map((r) => ({
              key: r.regionCode,
              label: regionLabel(r.regionCode),
              value: r.count,
              href: `/destinations?region=${r.regionCode}`,
              hint: [r.avgAccess != null ? `accessibility ${r.avgAccess.toFixed(0)}` : null, r.avgRating != null ? `rated ${ratingText(r.avgRating)} ★` : null]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
        </ChartFrame>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ChartFrame
          title="When to go"
          description={
            peak > 0
              ? `How many destinations are at their best in each month. Most are in ${MONTH_NAMES[s.bestMonths.indexOf(peak)]}.`
              : 'How many destinations are at their best in each month.'
          }
          table={{
            columns: [
              { key: 'month', label: 'Month' },
              { key: 'count', label: 'Destinations at their best', align: 'right' },
            ],
            rows: s.bestMonths.map((count, i) => ({ month: MONTH_NAMES[i], count: fmt.number(count) })),
          }}
        >
          <LineChart
            ariaLabel="Destinations at their best, by month"
            labels={[...MONTHS]}
            series={[{ key: 'best', label: 'Destinations at their best', color: 'var(--series-1)', values: s.bestMonths }]}
            formatLabel={(l) => MONTH_NAMES[MONTHS.indexOf(l as (typeof MONTHS)[number])] ?? l}
          />
        </ChartFrame>

        <ChartFrame
          title="Features for persons with disability"
          description={`Share of the ${fmt.plural(t.assessed, 'assessed destination')} offering each feature.`}
          table={{
            columns: [
              { key: 'feature', label: 'Feature' },
              { key: 'count', label: 'Destinations', align: 'right' },
              { key: 'share', label: 'Share', align: 'right' },
            ],
            rows: s.pwdFeatures.map((f) => ({ feature: PWD_FEATURE_LABELS[f.feature], count: fmt.number(f.count), share: fmt.percent(t.assessed ? f.count / t.assessed : 0) })),
          }}
        >
          {t.assessed === 0 ? (
            <p className="text-[13px] text-ink-3">No destination has been assessed on site yet.</p>
          ) : (
            <BarList
              ariaLabel="Assessed destinations by feature for persons with disability"
              color="var(--series-1)"
              max={t.assessed}
              formatValue={(v) => fmt.percent(v / t.assessed)}
              items={[...s.pwdFeatures].sort((a, b) => b.count - a.count).map((f) => ({ key: f.feature, label: PWD_FEATURE_LABELS[f.feature], value: f.count }))}
            />
          )}
        </ChartFrame>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <PlaceList
          title="Top rated by visitors"
          description="The highest average rating, among places with reviews."
          items={s.topRated}
          value={(d) => (
            <span className="flex shrink-0 items-center gap-1.5 text-[13px]">
              <Stars value={d.ratingAvg} size="sm" />
              <span className="tabular font-semibold text-ink">{ratingText(d.ratingAvg)}</span>
            </span>
          )}
        />
        <PlaceList
          title="Most accessible"
          description="The highest accessibility scores confirmed on site."
          items={s.mostAccessible}
          value={(d) => <GradeBadge grade={d.access.grade} score={d.access.score} provisional={d.access.provisional} size="sm" />}
        />
      </div>

      <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
        <Star className="size-3.5" aria-hidden /> Figures update as destinations are published, assessed and reviewed.
      </p>
    </div>
  );
}
