import { useQuery } from '@tanstack/react-query';
import { Droplets, Info, TriangleAlert, Wind } from 'lucide-react';
import type { WeatherForecast } from '@shared/types';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Skeleton } from '@/components/ui/Spinner';
import { fmt, toDate } from '@/lib/format';
import { travelNote, weatherInfo } from '@/lib/weather';
import { api, errorMessage } from '@/services/api';

const dayName = new Intl.DateTimeFormat('en-PH', { weekday: 'short' });
const deg = (v: number | null) => (v == null ? '–' : `${Math.round(v)}°`);

/** The forecast for the coming days at a destination (Open-Meteo through the API), with a plain-language travel note. */
export function WeatherCard({ lat, lng }: { lat: number; lng: number }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['weather', lat.toFixed(2), lng.toFixed(2)],
    queryFn: ({ signal }) => api.get<WeatherForecast>('/api/geo/weather', { lat, lng }, signal),
    staleTime: 30 * 60_000,
    retry: 1,
  });
  const note = data ? travelNote(data.days) : null;
  const now = data?.current;
  const current = now ? weatherInfo(now.code, now.isDay) : null;

  return (
    <Card title="Weather" description={data ? `Forecast by ${data.source}` : 'The next days at this place'}>
      {error ? (
        <p className="text-[13px] text-ink-3">{errorMessage(error, 'The forecast is unavailable right now.')}</p>
      ) : isLoading || !data ? (
        <div className="space-y-3">
          <Skeleton className="h-12" />
          <Skeleton className="h-20" />
        </div>
      ) : (
        <div className="space-y-4">
          {now && current && (
            <div className="flex items-center gap-3">
              <current.icon className="size-10 shrink-0 text-sun" strokeWidth={1.6} aria-hidden />
              <div className="min-w-0">
                <p className="tabular text-[1.6rem] font-semibold leading-none text-ink">{deg(now.temperature)}</p>
                <p className="mt-1 text-[13px] text-ink-2">{current.label} now</p>
              </div>
              <div className="ml-auto space-y-0.5 text-right text-[12.5px] text-ink-3">
                {now.humidity != null && (
                  <p className="flex items-center justify-end gap-1">
                    <Droplets className="size-3.5" aria-hidden /> {Math.round(now.humidity)}% humidity
                  </p>
                )}
                {now.windKmh != null && (
                  <p className="flex items-center justify-end gap-1">
                    <Wind className="size-3.5" aria-hidden /> {Math.round(now.windKmh)} km/h
                  </p>
                )}
              </div>
            </div>
          )}
          <ol className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 lg:grid-cols-4" aria-label="Daily forecast">
            {data.days.slice(0, 7).map((d, i) => {
              const w = weatherInfo(d.code);
              return (
                <li key={d.date} className={cn('rounded-lg bg-subtle px-1 py-2 text-center', i >= 4 && 'max-sm:hidden lg:hidden')}>
                  <p className="text-[11.5px] font-medium text-ink-3">{i === 0 ? 'Today' : dayName.format(toDate(d.date))}</p>
                  <w.icon className="mx-auto my-1 size-5 text-ink-2" aria-label={w.label} />
                  <p className="tabular text-[12.5px] text-ink">
                    {deg(d.tempMax)} <span className="text-ink-3">{deg(d.tempMin)}</span>
                  </p>
                  {d.rainChance != null && d.rainChance >= 20 && <p className="tabular text-[11px] text-info-ink">{d.rainChance}% rain</p>}
                </li>
              );
            })}
          </ol>
          {note && (
            <p
              className={cn(
                'flex gap-2 rounded-lg p-2.5 text-[12.5px] leading-snug',
                note.tone === 'warning' ? 'bg-warning-soft text-warning-ink' : 'bg-info-soft text-info-ink',
              )}
            >
              {note.tone === 'warning' ? <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden /> : <Info className="mt-px size-4 shrink-0" aria-hidden />}
              {note.text}
            </p>
          )}
          <p className="text-[11.5px] text-ink-3">Updated {fmt.time(data.fetchedAt)} · Forecasts change – check again before you go.</p>
        </div>
      )}
    </Card>
  );
}
