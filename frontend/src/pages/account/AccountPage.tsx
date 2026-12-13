import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, EyeOff, Heart, KeyRound, LayoutGrid, Lightbulb, Map as MapIcon, MessageSquareText, Route, ShieldCheck, UserRound } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { MyReview } from '@shared/types';
import { Stars } from '@/components/domain/StarRating';
import { Badge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { StatTile } from '@/components/ui/Layout';
import { CountUp } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PrivacySection, ProfileSection, SecuritySection } from '@/features/account/AccountSections';
import { AccessSection } from '@/features/access/RoleAccess';
import { SettingsCard, SettingsShell, type SettingsSection } from '@/features/settings/SettingsShell';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';
import { useMySummary } from '@/services/queries';

type Tab = 'overview' | 'reviews' | 'profile' | 'security' | 'access' | 'privacy';
const TABS: readonly Tab[] = ['overview', 'reviews', 'profile', 'security', 'access', 'privacy'];
const isTab = (v: string | null): v is Tab => TABS.some((t) => t === v);
const whole = (n: number) => fmt.number(Math.round(n));

/** Public Portal → My account: your numbers, your reviews, profile, password, role and privacy. */
export default function AccountPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: Tab = isTab(params.get('tab')) ? (params.get('tab') as Tab) : 'overview';
  if (!user) return null;
  const sections: SettingsSection<Tab>[] = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'reviews', label: 'My reviews', icon: MessageSquareText },
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'security', label: 'Password', icon: KeyRound },
    { id: 'access', label: 'Role & access', icon: BadgeCheck },
    { id: 'privacy', label: 'Privacy & data', icon: ShieldCheck },
  ];
  return (
    <SettingsShell title="My account" sections={sections} active={tab} onChange={(t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })}>
      {tab === 'overview' && <OverviewTab firstName={user.fullName.split(/\s+/)[0] ?? user.fullName} />}
      {tab === 'reviews' && <ReviewsTab />}
      {tab === 'profile' && <ProfileSection user={user} />}
      {tab === 'security' && <SecuritySection />}
      {tab === 'access' && <AccessSection role={user.role} />}
      {tab === 'privacy' && <PrivacySection />}
    </SettingsShell>
  );
}

function OverviewTab({ firstName }: { firstName: string }) {
  const { data: s, isLoading, error, refetch } = useMySummary();
  return (
    <>
      <SettingsCard title={`Hello, ${firstName}`} description="Your places, trips, reviews and suggestions at a glance.">
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} className="py-4" />
        ) : isLoading || !s ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[5.5rem]" />
            ))}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <li>
              <StatTile label="Saved places" icon={<Heart />} to="/account/saved" value={<CountUp value={s.favorites} format={whole} />} className="h-full" />
            </li>
            <li>
              <StatTile label="Trips" icon={<Route />} to="/trips" value={<CountUp value={s.trips} format={whole} />} className="h-full" />
            </li>
            <li>
              <StatTile label="Reviews" icon={<MessageSquareText />} to="/account?tab=reviews" value={<CountUp value={s.reviews} format={whole} />} className="h-full" />
            </li>
            <li>
              <StatTile
                label="Suggestions"
                icon={<Lightbulb />}
                to="/account/suggestions"
                value={<CountUp value={s.suggestions.total} format={whole} />}
                context={s.suggestions.open ? `${fmt.number(s.suggestions.open)} waiting for review` : undefined}
                className="h-full"
              />
            </li>
          </ul>
        )}
      </SettingsCard>
      <SettingsCard title="What next?">
        <div className="flex flex-wrap gap-2">
          <LinkButton to="/trips" variant="primary" icon={<Route />}>
            Plan a trip
          </LinkButton>
          <LinkButton to="/map" icon={<MapIcon />}>
            Explore the map
          </LinkButton>
          <LinkButton to="/suggest" icon={<Lightbulb />}>
            Suggest a place or a correction
          </LinkButton>
        </div>
      </SettingsCard>
    </>
  );
}

function ReviewsTab() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['my-reviews'],
    queryFn: async () => (await api.get<{ items: MyReview[] }>('/api/account/reviews')).items,
  });
  if (isLoading) return <LoadingRows />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data?.length) {
    return (
      <SettingsCard title="My reviews">
        <EmptyState
          className="py-6"
          icon={<MessageSquareText />}
          title="No reviews yet"
          description="Been somewhere? Rate it on its page – how it was, and how easy it was to get there."
          action={<LinkButton to="/destinations">Find a place you visited</LinkButton>}
        />
      </SettingsCard>
    );
  }
  return (
    <SettingsCard title="My reviews" description="To change or delete a review, open the place and edit it there.">
      <ul className="-my-2 divide-y divide-line">
        {data.map((r, i) => (
          <li key={r.id} className="animate-enter py-3.5" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {r.destination.isPublished ? (
                <Link to={`/destinations/${r.destination.slug}#reviews`} className="font-medium text-ink hover:text-accent-ink">
                  {r.destination.name}
                </Link>
              ) : (
                <span className="font-medium text-ink-2">{r.destination.name}</span>
              )}
              <Stars value={r.rating} size="sm" />
              {r.isHidden && (
                <Badge tone="warning" icon={<EyeOff />}>
                  Hidden by a moderator
                </Badge>
              )}
              {!r.destination.isPublished && <Badge>Place not listed now</Badge>}
              <span className="ml-auto text-[12.5px] text-ink-3">
                {r.updatedAt !== r.createdAt ? `Edited ${fmt.date(r.updatedAt)}` : fmt.date(r.createdAt)}
              </span>
            </div>
            <p className="mt-1 line-clamp-3 whitespace-pre-line text-[13.5px] text-ink-2">{r.body}</p>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
