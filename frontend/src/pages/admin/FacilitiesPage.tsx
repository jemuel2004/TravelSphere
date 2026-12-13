import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CircleOff, DatabaseZap, Pencil, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import {
  FACILITY_KIND_LABELS,
  FACILITY_KINDS,
  REGION_CODES,
  REGIONS,
  regionLabel,
  type FacilityKind,
} from '@shared/constants';
import { facilityInputSchema, type FacilityInput } from '@shared/schemas';
import type { FacilityDTO, FacilityList } from '@shared/types';
import { ProvinceSelect } from '@/components/domain/ProvinceSelect';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import L from '@/components/map/leaflet';
import { facilityIcon } from '@/components/map/markers';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, SearchInput, Select, Textarea } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { Page, PageHeader, Pagination, Tabs } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { FACILITY_ICONS } from '@/lib/destinations';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

/** Kinds the accessibility grades are measured against – changing one recomputes every destination. */
const NETWORK_KINDS: readonly FacilityKind[] = ['airport', 'seaport', 'terminal', 'hospital'];
/** Everything that shows facilities or a score computed from them. */
const FACILITY_KEYS = ['facilities', 'admin-facilities', 'destination', 'destinations', 'map-points', 'assessment-overview', 'admin-summary', 'stats'];

type KindFilter = 'all' | FacilityKind;
const PAGE_SIZE = 50;

/**
 * Admin Panel → Facilities: the airports, seaports, terminals and hospitals that accessibility is measured against,
 * plus police stations and tourist centres for the map. Deactivating keeps a facility on record without using it.
 */
export default function FacilitiesPage() {
  const [kind, setKind] = useState<KindFilter>('all');
  const [q, setQ] = useState('');
  const [province, setProvince] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const debounced = useDebounced(q.trim(), 250);
  const [editing, setEditing] = useState<FacilityDTO | 'new' | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const { can } = useManage();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const removal = useRemoval();

  // Thousands of facilities from open data: searched, filtered and paged on the server. A change to the filters
  // starts again at the first page.
  const filterKey = JSON.stringify([kind, province, showInactive, debounced]);
  const [paging, setPaging] = useState({ key: filterKey, page: 1 });
  const page = paging.key === filterKey ? paging.page : 1;
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-facilities', { kind, province, showInactive, q: debounced, page }],
    queryFn: () =>
      api.get<FacilityList>('/api/facilities', {
        kind: kind === 'all' ? undefined : kind,
        province,
        active: showInactive ? undefined : true,
        q: debounced,
        page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });
  const counts = data?.counts ?? {};
  const total = FACILITY_KINDS.reduce((n, k) => n + (counts[k] ?? 0), 0);
  const shown = useMemo(() => data?.items ?? [], [data]);

  const refresh = () => qc.invalidateQueries({ predicate: (query) => FACILITY_KEYS.includes(String(query.queryKey[0])) });
  const setActive = useMutation({
    mutationFn: (f: FacilityDTO) => api.put<{ facility: FacilityDTO }>(`/api/facilities/${f.id}`, toInput(f, { isActive: !f.isActive })),
    onSuccess: async ({ facility }) => {
      await refresh();
      toast.success(facility.isActive ? `${facility.name} is in use again.` : `${facility.name} is no longer used for travel times and grades.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = async (f: FacilityDTO) => {
    const ok = await confirm({
      title: `Delete ${f.name}?`,
      message: 'It is also removed from trip plans that use it. Deactivating keeps it on record instead.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await removal.run(f.id, () => api.del(`/api/facilities/${f.id}`), refresh);
      toast.success(`${f.name} was deleted.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PageHeader
        title="Airports, ports & hospitals"
        description="The gateways and services travel times and accessibility grades are measured against. Changing an active airport, port, terminal or hospital updates every destination's grade."
        actions={
          <>
            <LinkButton to="/admin/import" icon={<DatabaseZap />}>
              Import data
            </LinkButton>
            <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>
              Add facility
            </Button>
          </>
        }
      />
      <Tabs<KindFilter>
        label="Kind of facility"
        value={kind}
        onChange={setKind}
        className="mb-4"
        tabs={[{ value: 'all', label: 'All', count: total }, ...FACILITY_KINDS.map((k) => ({ value: k, label: FACILITY_KIND_LABELS[k], count: counts[k] ?? 0 }))]}
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={q} onChange={setQ} placeholder="Search by name, code or town" label="Search facilities" className="lg:w-80" />
        <ProvinceSelect value={province} onChange={setProvince} label="Province" emptyLabel="Every province" className="lg:w-64" />
        <Checkbox label="Show inactive facilities" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="lg:ml-auto" />
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={8} />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {shown.length === 0 ? (
            <EmptyState icon={<Building2 />} title="No facilities match" description="Try another kind or search." />
          ) : (
            <div className={isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
            <Card padded={false}>
              <DataTable
                caption="Facilities"
                rows={shown}
                rowKey={(f) => f.id}
                exiting={(f) => removal.isExiting(f.id)}
                columns={[
                  {
                    key: 'name',
                    header: 'Facility',
                    cell: (f) => {
                      const Icon = FACILITY_ICONS[f.kind];
                      return (
                        <button type="button" onClick={() => setSelected(f.id)} className="group flex w-full min-w-0 items-center gap-2.5 text-left">
                          <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-ink group-hover:text-accent-ink">
                              {f.name}
                              {f.code && <span className="ml-1.5 font-mono text-[12px] text-ink-3">{f.code}</span>}
                            </span>
                            <span className="block truncate text-[12.5px] text-ink-3">{[f.municipality, f.province].filter(Boolean).join(', ') || 'No town on record'}</span>
                          </span>
                        </button>
                      );
                    },
                  },
                  { key: 'kind', header: 'Kind', mobile: false, cell: (f) => <span className="whitespace-nowrap text-ink-2">{FACILITY_KIND_LABELS[f.kind]}</span> },
                  {
                    key: 'status',
                    header: 'Status',
                    cell: (f) => (f.isActive ? <Badge tone="success">In use</Badge> : <Badge icon={<CircleOff />}>Inactive</Badge>),
                  },
                ]}
                actions={(f) => (
                  <>
                    <Button size="sm" icon={<Pencil />} onClick={() => setEditing(f)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={f.isActive ? <CircleOff /> : <RotateCcw />}
                      disabled={setActive.isPending}
                      onClick={() => setActive.mutate(f)}
                    >
                      {f.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                    {can('content.delete') && (
                      <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Delete ${f.name}`} onClick={() => void remove(f)}>
                        <span className="sr-only">Delete</span>
                      </Button>
                    )}
                  </>
                )}
              />
            </Card>
            {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={(p) => setPaging({ key: filterKey, page: p })} />}
            </div>
          )}
          <div className="xl:sticky xl:top-4">
            <FacilitiesMap items={shown} selected={selected} onSelect={(id) => setEditing(shown.find((f) => f.id === id) ?? null)} />
            <p className="mt-2 text-[12.5px] text-ink-3">The facilities on this page. Click a name to find it on the map; click a symbol to edit it. Faded symbols are inactive.</p>
          </div>
        </div>
      )}

      <FacilityModal facility={editing} onClose={() => setEditing(null)} onSaved={refresh} />
    </Page>
  );
}

/** The facility as the form/API input, with optional changes. */
function toInput(f: FacilityDTO, patch: Partial<FacilityInput> = {}): FacilityInput {
  return {
    name: f.name,
    kind: f.kind,
    code: f.code,
    latitude: f.latitude,
    longitude: f.longitude,
    province: f.province,
    municipality: f.municipality,
    notes: f.notes,
    isActive: f.isActive,
    ...patch,
  };
}

function FacilitiesMap({ items, selected, onSelect }: { items: FacilityDTO[]; selected: number | null; onSelect: (id: number) => void }) {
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
    for (const f of items) {
      // Names are typed by staff: shown as text, never as HTML.
      const label = document.createElement('span');
      label.textContent = f.code ? `${f.name} (${f.code})` : f.name;
      const marker = L.marker([f.latitude, f.longitude], { icon: facilityIcon(f.kind), opacity: f.isActive ? 1 : 0.45, alt: f.name })
        .bindTooltip(label, { direction: 'top', offset: [0, -10] })
        .on('click', () => onSelectRef.current(f.id))
        .addTo(group);
      byId.set(f.id, marker);
    }
    if (items.length) map.fitBounds(group.getBounds(), { padding: [28, 28], maxZoom: 11 });
    return () => {
      group.remove();
    };
  }, [map, items]);

  useEffect(() => {
    if (!map || selected == null) return;
    const marker = markers.current.get(selected);
    if (!marker) return;
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 11), { animate: true });
    marker.openTooltip();
  }, [map, selected]);

  return <div ref={ref} className="z-0 h-[26rem] w-full overflow-hidden rounded-xl border border-line shadow-xs xl:h-[calc(100dvh-14rem)] xl:min-h-[26rem]" role="region" aria-label="Map of the facilities" />;
}

function FacilityModal({ facility, onClose, onSaved }: { facility: FacilityDTO | 'new' | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const editing = facility && facility !== 'new' ? facility : null;
  return (
    <Modal
      open={facility != null}
      onClose={onClose}
      size="lg"
      title={editing ? `Edit ${editing.name}` : 'Add a facility'}
      description="Pin it exactly: travel times to every destination are measured from this point."
    >
      {/* Mounted only while open, so each opening starts from the saved values. */}
      {facility != null && <FacilityFields key={editing?.id ?? 'new'} facility={editing} onDone={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function FacilityFields({ facility, onDone, onSaved }: { facility: FacilityDTO | null; onDone: () => void; onSaved: () => Promise<unknown> }) {
  const toast = useToast();
  const [values, setValues] = useState<FacilityInput>(() =>
    facility ? toInput(facility) : { name: '', kind: 'airport', code: null, latitude: Number.NaN, longitude: Number.NaN, province: null, municipality: null, notes: null, isActive: true },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<FacilityInput>) => setValues((v) => ({ ...v, ...patch }));
  const location: PickedLocation | null = Number.isFinite(values.latitude) && Number.isFinite(values.longitude) ? { lat: values.latitude, lng: values.longitude, source: 'map' } : null;
  const network = NETWORK_KINDS.includes(values.kind) || (facility != null && NETWORK_KINDS.includes(facility.kind));

  const save = useMutation({
    mutationFn: (input: FacilityInput) =>
      facility ? api.put<{ facility: FacilityDTO }>(`/api/facilities/${facility.id}`, input) : api.post<{ facility: FacilityDTO }>('/api/facilities', input),
    onSuccess: async ({ facility: saved }) => {
      await onSaved();
      toast.success(facility ? `${saved.name} was saved.` : `${saved.name} was added.`);
      onDone();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const parsed = facilityInputSchema.safeParse(values);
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
        <Field label="Name" htmlFor="fa-name" required error={errors.name} className="sm:col-span-2">
          <Input id="fa-name" maxLength={160} invalid={!!errors.name} value={values.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Kind" htmlFor="fa-kind" required error={errors.kind}>
          <Select id="fa-kind" value={values.kind} onChange={(e) => set({ kind: e.target.value as FacilityKind })}>
            {FACILITY_KINDS.map((k) => (
              <option key={k} value={k}>
                {FACILITY_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Code" htmlFor="fa-code" optional error={errors.code} hint={values.kind === 'airport' ? 'The three-letter IATA code, e.g. MNL.' : undefined}>
          <Input
            id="fa-code"
            maxLength={10}
            className="font-mono uppercase"
            invalid={!!errors.code}
            value={values.code ?? ''}
            onChange={(e) => set({ code: e.target.value.toUpperCase() || null })}
          />
        </Field>
      </div>

      <div role="group" aria-labelledby="fa-location-label" className="flex flex-col gap-1.5">
        <p id="fa-location-label" className="flex items-baseline gap-1 text-[13px] font-medium text-ink">
          Location
          <span className="text-danger-ink" aria-hidden>
            *
          </span>
        </p>
        <LocationPicker value={location} onChange={(v) => set({ latitude: v.lat, longitude: v.lng })} height="h-64" />
        {errors.latitude || errors.longitude ? (
          <p role="alert" className="text-[12.5px] text-danger-ink">
            {errors.latitude ?? errors.longitude}
          </p>
        ) : (
          <p className="text-[12.5px] text-ink-3">Click the map or drag the pin. The satellite view helps to put it on the terminal building.</p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Province" htmlFor="fa-province" optional error={errors.province}>
          <Select id="fa-province" value={values.province ?? ''} onChange={(e) => set({ province: e.target.value || null })}>
            <option value="">Not set</option>
            {REGION_CODES.map((r) => (
              <optgroup key={r} label={regionLabel(r)}>
                {[...REGIONS[r].provinces].sort((a, b) => a.localeCompare(b)).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="City or municipality" htmlFor="fa-town" optional error={errors.municipality}>
          <Input id="fa-town" maxLength={80} value={values.municipality ?? ''} onChange={(e) => set({ municipality: e.target.value || null })} />
        </Field>
        <Field label="Notes" htmlFor="fa-notes" optional error={errors.notes} hint="e.g. seasonal routes, operating hours" className="sm:col-span-2">
          <Textarea id="fa-notes" rows={2} maxLength={500} value={values.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
        </Field>
      </div>

      <Checkbox
        label="In use"
        description="Inactive facilities stay on record but are not used for travel times, grades or the public map."
        checked={values.isActive ?? true}
        onChange={(e) => set({ isActive: e.target.checked })}
      />

      {network && (
        <p className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-[13px] text-warning-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Saving a change to its kind, location or status recomputes the accessibility grade of every destination.
        </p>
      )}

      <div className="sticky bottom-0 -mx-6 -mb-3 flex justify-end gap-2 border-t border-line bg-surface px-6 py-3">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {facility ? 'Save changes' : 'Add facility'}
        </Button>
      </div>
    </form>
  );
}
