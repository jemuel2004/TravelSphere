import { Link } from 'react-router';
import { Map as MapIcon } from 'lucide-react';
import { PLACE_GROUP_KINDS, PLACE_GROUP_LABELS, PLACE_GROUPS, PLACE_KIND_LABELS, type PlaceGroup } from '@shared/constants';
import { formatDistance } from '@shared/geo';
import type { DestinationDetail, NearbyPlace } from '@shared/types';
import { Card } from '@/components/ui/Card';
import { usePaths } from '@/lib/area';
import { PLACE_GROUP_ICONS, PLACE_ICONS } from '@/lib/destinations';
import { fmt } from '@/lib/format';

/**
 * Places to stay, eat and get cash around a destination: how many there are within the radius and the closest few of
 * each group, from OpenStreetMap.
 */
export function NearbyPlaces({ d }: { d: DestinationDetail }) {
  const paths = usePaths();
  const near = d.nearbyPlaces;
  const countOf = (group: PlaceGroup) => PLACE_GROUP_KINDS[group].reduce((sum, kind) => sum + (near.counts[kind] ?? 0), 0);
  const total = PLACE_GROUPS.reduce((sum, g) => sum + countOf(g), 0);
  return (
    <Card
      reveal
      title="Stay, eat & get cash"
      description={`Within ${formatDistance(near.radiusM)} as the crow flies, closest first.`}
      actions={
        total > 0 && (
          <Link to={paths.map({ focus: d.id, places: PLACE_GROUPS.join(',') })} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline">
            <MapIcon className="size-4" aria-hidden /> Show on map
          </Link>
        )
      }
    >
      {total === 0 ? (
        <p className="text-[13.5px] text-ink-3">No hotels, restaurants or banks are on record within {formatDistance(near.radiusM)} yet.</p>
      ) : (
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-3">
          {PLACE_GROUPS.map((group) => (
            <Group key={group} group={group} items={near[group]} count={countOf(group)} />
          ))}
        </div>
      )}
      <p className="mt-4 border-t border-dashed border-line pt-3 text-[12px] text-ink-3">
        From{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
          © OpenStreetMap contributors
        </a>
        . Hours, prices and even names change – check with the place before you go.
      </p>
    </Card>
  );
}

function Group({ group, items, count }: { group: PlaceGroup; items: NearbyPlace[]; count: number }) {
  const Icon = PLACE_GROUP_ICONS[group];
  const id = `nearby-${group}`;
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h3 id={id} className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        {/* The same symbol and colour as on the map. */}
        <span className="place-pin shrink-0" data-group={group} aria-hidden>
          <Icon />
        </span>
        {PLACE_GROUP_LABELS[group]}
      </h3>
      <p className="tabular mt-1 text-[12px] text-ink-3">{count === 0 ? 'None on record nearby' : `${fmt.number(count)} nearby`}</p>
      {items.length > 0 && (
        <ul className="mt-1.5 divide-y divide-dashed divide-line">
          {items.map((p) => {
            const KindIcon = PLACE_ICONS[p.kind];
            return (
              <li key={p.id} className="flex items-start gap-2 py-2">
                <KindIcon className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink" title={p.name}>
                    {p.name}
                  </span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {PLACE_KIND_LABELS[p.kind]}
                    {p.address ? ` · ${p.address}` : ''}
                  </span>
                </span>
                <span className="tabular shrink-0 text-[12px] text-ink-3">{formatDistance(p.distanceM)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
