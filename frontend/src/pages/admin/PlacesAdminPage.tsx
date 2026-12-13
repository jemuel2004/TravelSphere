import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseZap, Pencil, Plus, Store, Trash2 } from 'lucide-react';
import {
  PLACE_GROUP_KINDS,
  PLACE_GROUP_LABELS,
  PLACE_GROUPS,
  PLACE_KIND_LABELS,
  PLACE_KINDS,
  type PlaceGroup,
  type PlaceKind,
} from '@shared/constants';
import { placeInputSchema, type PlaceInput } from '@shared/schemas';
import type { PlaceDTO, PlaceList } from '@shared/types';
import { ProvinceSelect } from '@/components/domain/ProvinceSelect';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import L from '@/components/map/leaflet';
import { placeIcon } from '@/components/map/markers';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input, SearchInput, Select } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { PLACE_ICONS } from '@/lib/destinations';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';

const PAGE_SIZE = 50;
type GroupFilter = 'all' | PlaceGroup;

/**
 * Admin Panel → Places to stay & eat: hotels, resorts, inns, restaurants, cafés, banks and ATMs shown near
 * destinations and on the map. Most come from OpenStreetMap through Import data; officers correct and add them here.
 * Tens of thousands of rows: searched, filtered and paged on the server.
 */
export default function PlacesAdminPage() {
  const [group, setGroup] = useState<GroupFilter>('all');
  const [kind, setKind] = useState<PlaceKind | ''>('');
  const [province, setProvince] = useState('');
  const [q, setQ] = useState('');
  const debounced = useDebounced(q.trim(), 250);
  // Any change to the filters starts again at the first page.
  const filterKey = JSON.stringify([group, kind, province, debounced]);
  const [paging, setPaging] = useState({ key: filterKey, page: 1 });
  const page = paging.key === filterKey ? paging.page : 1;
  const setPage = (p: number) => setPaging({ key: filterKey, page: p });
  const [editing, setEditing] = useState<PlaceDTO | 'new' | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const { can } = useManage();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const removal = useRemoval();

  const kinds = kind ? [kind] : group === 'all' ? undefined : [...PLACE_GROUP_KINDS[group]];
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-places', { kinds, province, q: debounced, page }],
    queryFn: () => api.get<PlaceList>('/api/places', { kind: kinds?.join(','), province, q: debounced, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const counts = data?.counts ?? {};
  const groupCount = (g: PlaceGroup) => PLACE_GROUP_KINDS[g].reduce((n, k) => n + (counts[k] ?? 0), 0);
  const total = PLACE_KINDS.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const items = data?.items ?? [];

  const refresh = () => qc.invalidateQueries({ predicate: (query) => ['admin-places', 'place-points', 'nearby-places', 'destination', 'stats'].includes(String(query.queryKey[0])) });
  const remove = async (p: PlaceDTO) => {
    const ok = await confirm({ title: `Delete ${p.name}?`, message: 'It is removed from the map and from the destination pages nearby.', confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    try {
      await removal.run(p.id, () => api.del(`/api/places/${p.id}`), refresh);
      toast.success(`${p.name} was deleted.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Places to stay & eat"
        description="Hotels, resorts and inns, restaurants and cafés, banks and ATMs – listed near each destination and shown on the map. Most come from OpenStreetMap; correct or add them here, or bring in a whole file with Import data."
        actions={
          <>
            <LinkButton to="/admin/import" icon={<DatabaseZap />}>
              Import data
            </LinkButton>
            <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>
              Add a place
            </Button>
          </>
        }
      />
      <Tabs<GroupFilter>
        label="Kind of place"
        value={group}
        onChange={(g) => {
          setGroup(g);
          setKind('');
        }}
        className="mb-4"
        tabs={[{ value: 'all', label: 'All', count: total }, ...PLACE_GROUPS.map((g) => ({ value: g, label: PLACE_GROUP_LABELS[g], count: groupCount(g) }))]}
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search by name, town or address" label="Search places" className="lg:w-80" />
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as PlaceKind | '')} className="lg:w-56">
          <option value="">{group === 'all' ? 'Every kind' : `Every kind of ${PLACE_GROUP_LABELS[group].toLowerCase()}`}</option>
          {(group === 'all' ? PLACE_KINDS : PLACE_GROUP_KINDS[group]).map((k) => (
            <option key={k} value={k}>
              {PLACE_KIND_LABELS[k]} ({fmt.number(counts[k] ?? 0)})
            </option>
          ))}
        </Select>
        <ProvinceSelect value={province} onChange={setProvince} label="Province" emptyLabel="Every province" className="lg:w-64" />
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {items.length === 0 ? (
            <EmptyState icon={<Store />} title="No places match" description="Try another kind, province or search." />
          ) : (
            <div className={isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
              <Card padded={false}>
                <DataTable
                  caption="Places"
                  rows={items}
                  rowKey={(p) => p.id}
                  exiting={(p) => removal.isExiting(p.id)}
                  columns={[
                    {
                      key: 'name',
                      header: 'Place',
                      cell: (p) => {
                        const Icon = PLACE_ICONS[p.kind];
                        return (
                          <button type="button" onClick={() => setSelected(p.id)} className="group flex w-full min-w-0 items-center gap-2.5 text-left">
                            <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{p.name}</span>
                              <span className="block truncate text-[12.5px] text-ink-3">{[p.address, p.municipality, p.province].filter(Boolean).join(', ') || 'No town on record'}</span>
                            </span>
                          </button>
                        );
                      },
                    },
                    { key: 'kind', header: 'Kind', mobile: false, cell: (p) => <span className="whitespace-nowrap text-ink-2">{PLACE_KIND_LABELS[p.kind]}</span> },
                    {
                      key: 'source',
                      header: 'Source',
                      mobile: false,
                      wideOnly: true,
                      cell: (p) => (p.source === 'osm' ? <Badge tone="info">OpenStreetMap</Badge> : p.source ? <Badge>{p.source}</Badge> : <Badge tone="accent">Added here</Badge>),
                    },
                  ]}
                  actions={(p) => (
                    <>
                      <Button size="sm" icon={<Pencil />} onClick={() => setEditing(p)}>
                        Edit
                      </Button>
                      {can('content.delete') && (
                        <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Delete ${p.name}`} onClick={() => void remove(p)}>
                          <span className="sr-only">Delete</span>
                        </Button>
                      )}
                    </>
                  )}
                />
              </Card>
              {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}
            </div>
          )}
          <div className="xl:sticky xl:top-4">
            <PlacesMap items={items} selected={selected} onSelect={(id) => setEditing(items.find((p) => p.id === id) ?? null)} />
            <p className="mt-2 text-[12.5px] text-ink-3">The places on this page. Click a name to find it on the map; click a symbol to edit it.</p>
          </div>
        </div>
      )}

      <PlaceModal place={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </Page>
  );
}

function PlacesMap({ items, selected, onSelect }: { items: PlaceDTO[]; selected: number | null; onSelect: (id: number) => void }) {
  const { ref, map } = useLeafletMap({ scale: true });
  const markers = useRef(new Map<number, L.Marker>());
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!map) return;
    const group = L.featureGroup().addTo(map);
    const byId = markers.current;
    byId.clear();
    for (const p of items) {
      // Names come from open data and staff: shown as text, never as HTML.
      const label = document.createElement('span');
      label.textContent = `${p.name} · ${PLACE_KIND_LABELS[p.kind]}`;
      const marker = L.marker([p.latitude, p.longitude], { icon: placeIcon(p.kind), alt: p.name })
        .bindTooltip(label, { direction: 'top', offset: [0, -10] })
        .on('click', () => onSelectRef.current(p.id))
        .addTo(group);
      byId.set(p.id, marker);
    }
    if (items.length) map.fitBounds(group.getBounds(), { padding: [28, 28], maxZoom: 14 });
    return () => {
      group.remove();
    };
  }, [map, items]);

  useEffect(() => {
    if (!map || selected == null) return;
    const marker = markers.current.get(selected);
    if (!marker) return;
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 15), { animate: true });
    marker.openTooltip();
  }, [map, selected]);

  return <div ref={ref} className="z-0 h-[26rem] w-full overflow-hidden rounded-xl border border-line shadow-xs xl:h-[calc(100dvh-14rem)] xl:min-h-[26rem]" role="region" aria-label="Map of the places on this page" />;
}

function toInput(p: PlaceDTO): PlaceInput {
  return {
    name: p.name,
    kind: p.kind,
    latitude: p.latitude,
    longitude: p.longitude,
    province: p.province,
    municipality: p.municipality,
    address: p.address,
    openingHours: p.openingHours,
    rooms: p.rooms,
    beds: p.beds,
    phone: p.phone,
    website: p.website,
  };
}

function PlaceModal({ place, onClose, onSaved }: { place: PlaceDTO | 'new' | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const editing = place && place !== 'new' ? place : null;
  return (
    <Modal open={place != null} onClose={onClose} size="lg" title={editing ? `Edit ${editing.name}` : 'Add a place'} description="Shown near the destinations within 5 km and on the map.">
      {place != null && <PlaceFields key={editing?.id ?? 'new'} place={editing} onDone={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

const numberOrNull = (s: string) => (s.trim() === '' ? null : Number(s));

function PlaceFields({ place, onDone, onSaved }: { place: PlaceDTO | null; onDone: () => void; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const [values, setValues] = useState<PlaceInput>(() =>
    place
      ? toInput(place)
      : { name: '', kind: 'hotel', latitude: Number.NaN, longitude: Number.NaN, province: null, municipality: null, address: null, openingHours: null, rooms: null, beds: null, phone: null, website: null },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<PlaceInput>) => setValues((v) => ({ ...v, ...patch }));
  const location: PickedLocation | null = Number.isFinite(values.latitude) && Number.isFinite(values.longitude) ? { lat: values.latitude, lng: values.longitude, source: 'map' } : null;
  const stay = PLACE_GROUP_KINDS.stay.includes(values.kind);

  const save = useMutation({
    mutationFn: (input: PlaceInput) => (place ? api.put<{ place: PlaceDTO }>(`/api/places/${place.id}`, input) : api.post<{ place: PlaceDTO }>('/api/places', input)),
    onSuccess: async ({ place: saved }) => {
      await onSaved();
      toast.success(place ? `${saved.name} was saved.` : `${saved.name} was added.`);
      onDone();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const parsed = placeInputSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(values);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="pl-name" required error={errors.name} className="sm:col-span-2">
          <Input id="pl-name" maxLength={200} invalid={!!errors.name} value={values.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Kind" htmlFor="pl-kind" required error={errors.kind}>
          <Select id="pl-kind" value={values.kind} onChange={(e) => set({ kind: e.target.value as PlaceKind })}>
            {PLACE_GROUPS.map((g) => (
              <optgroup key={g} label={PLACE_GROUP_LABELS[g]}>
                {PLACE_GROUP_KINDS[g].map((k) => (
                  <option key={k} value={k}>
                    {PLACE_KIND_LABELS[k]}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Opening hours" htmlFor="pl-hours" optional error={errors.openingHours} hint="e.g. Mo-Su 07:00-22:00">
          <Input id="pl-hours" maxLength={200} value={values.openingHours ?? ''} onChange={(e) => set({ openingHours: e.target.value || null })} />
        </Field>
      </div>

      <div role="group" aria-labelledby="pl-location-label" className="flex flex-col gap-1.5">
        <p id="pl-location-label" className="flex items-baseline gap-1 text-[13px] font-medium text-ink">
          Location
          <span className="text-danger-ink" aria-hidden>
            *
          </span>
        </p>
        <LocationPicker value={location} onChange={(v) => set({ latitude: v.lat, longitude: v.lng })} height="h-60" />
        {errors.latitude || errors.longitude ? (
          <p role="alert" className="text-[12.5px] text-danger-ink">
            {errors.latitude ?? errors.longitude}
          </p>
        ) : (
          <p className="text-[12.5px] text-ink-3">Click the map or drag the pin onto the entrance.</p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Province" htmlFor="pl-province" optional error={errors.province}>
          <ProvinceSelect id="pl-province" value={values.province ?? ''} onChange={(v) => set({ province: v || null })} emptyLabel="Not set" />
        </Field>
        <Field label="City or municipality" htmlFor="pl-town" optional error={errors.municipality}>
          <Input id="pl-town" maxLength={80} value={values.municipality ?? ''} onChange={(e) => set({ municipality: e.target.value || null })} />
        </Field>
        <Field label="Address" htmlFor="pl-address" optional error={errors.address} className="sm:col-span-2">
          <Input id="pl-address" maxLength={200} value={values.address ?? ''} onChange={(e) => set({ address: e.target.value || null })} />
        </Field>
        {stay && (
          <>
            <Field label="Rooms" htmlFor="pl-rooms" optional error={errors.rooms}>
              <Input id="pl-rooms" type="number" min={0} max={10000} inputMode="numeric" value={values.rooms ?? ''} onChange={(e) => set({ rooms: numberOrNull(e.target.value) })} />
            </Field>
            <Field label="Beds" htmlFor="pl-beds" optional error={errors.beds}>
              <Input id="pl-beds" type="number" min={0} max={20000} inputMode="numeric" value={values.beds ?? ''} onChange={(e) => set({ beds: numberOrNull(e.target.value) })} />
            </Field>
          </>
        )}
        <Field label="Phone" htmlFor="pl-phone" optional error={errors.phone}>
          <Input id="pl-phone" type="tel" maxLength={60} value={values.phone ?? ''} onChange={(e) => set({ phone: e.target.value || null })} />
        </Field>
        <Field label="Website" htmlFor="pl-web" optional error={errors.website}>
          <Input id="pl-web" type="url" maxLength={500} placeholder="https://" value={values.website ?? ''} onChange={(e) => set({ website: e.target.value || null })} />
        </Field>
      </div>

      {place?.source === 'osm' && (
        <p className="rounded-lg bg-info-soft px-3 py-2.5 text-[13px] text-info-ink">
          From OpenStreetMap ({place.sourceRef}). A later import of a newer OpenStreetMap export updates this place again.
        </p>
      )}

      <div className="sticky bottom-0 -mx-6 -mb-3 flex justify-end gap-2 border-t border-line bg-surface px-6 py-3">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {place ? 'Save changes' : 'Add place'}
        </Button>
      </div>
    </form>
  );
}
