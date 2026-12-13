import { useQuery } from '@tanstack/react-query';
import { MapPin, Plane } from 'lucide-react';
import type { DestinationSummary } from '@shared/types';
import { DestinationImage } from '@/components/domain/DestinationCover';
import { cn } from '@/components/ui/cn';
import { api } from '@/services/api';

/**
 * The picture beside the sign-in and registration forms: one of the destinations (a different one every day) with a
 * welcome over a sunset-to-sea gradient, its name and the photo credit. Decorative; hidden on small screens.
 */
export function AuthPhoto({ className }: { className?: string }) {
  const spotlight = useQuery({
    queryKey: ['destinations', 'spotlight', 'auth'],
    queryFn: () => api.get<{ items: DestinationSummary[] }>('/api/destinations/spotlight', { count: 1 }),
    staleTime: 60 * 60_000,
  });
  const d = spotlight.data?.items[0];
  return (
    <div className={cn('relative overflow-hidden bg-navy', className)}>
      {d && <DestinationImage cover={d.cover} category={d.category} alt="" eager sizes="50vw" className="absolute inset-0 animate-fade-in" />}
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgb(15_34_52/0.15)_0%,rgb(15_34_52/0.05)_35%,rgb(15_34_52/0.88)_100%)]" />
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(90%_60%_at_100%_0%,rgb(226_85_42/0.35),transparent_60%)]" />
      <div className="absolute inset-x-0 bottom-0 p-10 text-on-navy xl:p-14">
        <p className="inline-flex items-center gap-2 font-display text-[1.25rem] italic text-[#ffcfb4]">
          <Plane className="size-5 -rotate-12" aria-hidden /> Mabuhay!
        </p>
        <p className="mt-2 max-w-lg font-display text-[2.6rem] font-semibold leading-[1.05] tracking-[-0.015em]">
          Discover, compare and plan trips across the islands.
        </p>
        {d && (
          <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-on-navy-2">
            <MapPin className="size-4 text-[#ffb08a]" aria-hidden />
            <span className="font-semibold text-on-navy">{d.name}</span>
            <span>
              {d.municipality}, {d.province}
            </span>
            {d.cover?.credit && <span className="w-full pl-6 text-[11.5px] opacity-80">Photo: {d.cover.credit}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
