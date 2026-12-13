import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe, ImageUp, Star, Trash2 } from 'lucide-react';
import { Controller, useForm, useWatch, type DefaultValues } from 'react-hook-form';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ACTIVITIES,
  ACTIVITY_LABELS,
  DESTINATION_CATEGORY_LABELS,
  DESTINATION_THEME_LABELS,
  DESTINATION_THEMES,
  MONTHS,
  REGION_CODES,
  REGIONS,
  regionLabel,
  themeCategories,
  type Activity,
} from '@shared/constants';
import { isInPhilippines } from '@shared/geo';
import { destinationInputSchema, type DestinationData, type DestinationInput } from '@shared/schemas';
import type { DestinationDetail, PhotoDTO } from '@shared/types';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { LocationPicker } from '@/components/map/LocationPicker';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { ChipGroup, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { useDestination } from './queries';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { asNumber } from '@/lib/forms';
import { photoFormData } from '@/lib/images';
import { api, applyFieldErrors, assetUrl, errorMessage } from '@/services/api';

/** Form values: a new destination starts without a location or a category. */
type FormValues = DefaultValues<DestinationInput>;

function toInput(d: DestinationDetail): FormValues {
  return {
    name: d.name,
    category: d.category,
    summary: d.summary,
    description: d.description ?? '',
    province: d.province,
    municipality: d.municipality,
    address: d.address ?? '',
    latitude: d.latitude,
    longitude: d.longitude,
    bestMonths: d.bestMonths,
    activities: d.activities,
    entranceFee: d.entranceFee,
    feeNotes: d.feeNotes ?? '',
    openingHours: d.openingHours ?? '',
    contactPhone: d.contactPhone ?? '',
    website: d.website ?? '',
    travelTips: d.travelTips ?? '',
  };
}

const EMPTY: FormValues = {
  name: '',
  summary: '',
  description: '',
  municipality: '',
  address: '',
  bestMonths: [],
  activities: [],
  entranceFee: null,
  feeNotes: '',
  openingHours: '',
  contactPhone: '',
  website: '',
  travelTips: '',
};

/** Query keys that show destinations – refreshed after saving so both interfaces update. */
const DESTINATION_KEYS = ['destination', 'destinations', 'destination-options', 'map-points', 'admin-summary', 'favorites', 'cluster-destinations'];

/**
 * Admin Panel: add or edit a destination profile. A pin from the map (`?lat=…&lng=…`) or a visitor's suggestion
 * (`?name=…`) can start a new one. New destinations are drafts; administrators can publish while saving.
 */
export default function DestinationFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const editing = !!id;
  const { data, isLoading, error, refetch } = useDestination(editing ? id : undefined);
  if (editing && isLoading) return <LoadingPage />;
  if (editing && (error || !data)) {
    return (
      <Page>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Page>
    );
  }
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const fromMap = params.has('lat') && params.has('lng') && isInPhilippines(lat, lng) ? { latitude: lat, longitude: lng } : {};
  const initial = data ? toInput(data) : { ...EMPTY, ...fromMap, name: params.get('name')?.slice(0, 140) ?? '' };
  return <DestinationForm key={data?.id ?? 'new'} initial={initial} destination={data ?? null} />;
}

function DestinationForm({ initial, destination }: { initial: FormValues; destination: DestinationDetail | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { canPublish } = useManage();
  const published = destination?.status === 'published';
  const locked = published && !canPublish;
  const [formError, setFormError] = useState<string | null>(null);
  const [newPhotos, setNewPhotos] = useState<PickedPhoto[]>([]);
  const [credit, setCredit] = useState('');
  const [pinProvince, setPinProvince] = useState<string | null>(null);
  const lookup = useRef(0);
  const form = useForm<DestinationInput, unknown, DestinationData>({ resolver: zodResolver(destinationInputSchema), defaultValues: initial });
  const { register, control, handleSubmit, setError, setValue, formState } = form;
  const [latitude, longitude, province, summary] = useWatch({ control, name: ['latitude', 'longitude', 'province', 'summary'] });
  const e = formState.errors;
  const location = latitude != null && longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude) ? { lat: latitude, lng: longitude, source: 'map' as const } : null;

  /** After the pin moves: which province is it in? Filled in when empty, offered when it differs. */
  const placePin = (lat: number, lng: number) => {
    setValue('latitude', lat, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    setValue('longitude', lng, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    const ticket = ++lookup.current;
    api
      .get<{ province: string | null }>('/api/analysis/where', { lat, lng })
      .then(({ province: found }) => {
        if (ticket !== lookup.current) return;
        setPinProvince(found);
        if (found && !form.getValues('province')) setValue('province', found, { shouldDirty: true, shouldValidate: formState.isSubmitted });
      })
      .catch(() => setPinProvince(null));
  };

  const save = useMutation({
    mutationFn: async ({ values, publish }: { values: unknown; publish: boolean }) => {
      const res = destination
        ? await api.put<{ destination: DestinationDetail }>(`/api/destinations/${destination.id}`, values)
        : await api.post<{ destination: DestinationDetail }>('/api/destinations', values);
      const saved = res.destination;
      let photoError: string | null = null;
      if (newPhotos.length) {
        try {
          await api.upload(
            `/api/destinations/${saved.id}/photos`,
            photoFormData({ credit: credit.trim() || null }, newPhotos.map((p) => ({ blob: p.blob, name: p.name }))),
          );
        } catch (err) {
          photoError = errorMessage(err);
        }
      }
      if (publish) await api.patch(`/api/destinations/${saved.id}/status`, { status: 'published' });
      return { saved, publish, photoError };
    },
    onSuccess: async ({ saved, publish, photoError }) => {
      await qc.invalidateQueries({ predicate: (q) => DESTINATION_KEYS.includes(String(q.queryKey[0])) });
      if (photoError) toast.error(`Saved, but the photos were not uploaded: ${photoError}`);
      toast.success(
        publish
          ? `${saved.name} is published – it is now on the public site.`
          : published
            ? 'Changes saved and live on the public site.'
            : canPublish
              ? 'Draft saved.'
              : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate(`/admin/destinations/${saved.id}`);
    },
    onError: (err) => {
      if (!applyFieldErrors(err, setError, Object.keys(destinationInputSchema.shape))) setFormError(errorMessage(err));
    },
  });

  const submitWith = (publish: boolean) =>
    handleSubmit((values) => {
      setFormError(null);
      save.mutate({ values, publish });
    });

  const regionOfProvince = province ? REGION_CODES.find((r) => (REGIONS[r].provinces as readonly string[]).includes(province)) : undefined;

  return (
    <Page>
      <PageHeader
        back={destination ? { to: `/admin/destinations/${destination.id}`, label: destination.name } : { to: '/admin/destinations', label: 'Destinations' }}
        title={destination ? `Edit ${destination.name}` : 'Add a destination'}
        description={destination ? undefined : 'Saved as a draft. It reaches the public site once an administrator publishes it.'}
      />
      {destination && <PublishNotice type="destinations" id={destination.id} title={destination.name} status={destination.status} />}
      {locked ? (
        <div role="alert" className="rounded-lg border border-warning-ink/25 bg-warning-soft px-4 py-3 text-[14px] text-warning-ink">
          This destination is published. Only an administrator can change published content – ask one to unpublish it or to make the change.
        </div>
      ) : (
        <form onSubmit={(ev) => void submitWith(false)(ev)} noValidate className="space-y-6">
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-[14px] text-danger-ink">
              {formError}
            </div>
          )}

          <Card title="The place">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="name" required error={e.name?.message}>
                <Input id="name" invalid={!!e.name} maxLength={140} {...register('name')} />
              </Field>
              <Field label="Kind of place" htmlFor="category" required error={e.category?.message}>
                <Select id="category" invalid={!!e.category} {...register('category', { setValueAs: (v: string) => v || undefined })}>
                  <option value="">Choose…</option>
                  {DESTINATION_THEMES.map((t) => (
                    <optgroup key={t} label={DESTINATION_THEME_LABELS[t]}>
                      {themeCategories(t).map((c) => (
                        <option key={c} value={c}>
                          {DESTINATION_CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </Field>
              <Field
                label="Summary"
                htmlFor="summary"
                required
                error={e.summary?.message}
                hint={`One or two sentences for cards and search results (${(summary ?? '').trim().length}/300).`}
                className="sm:col-span-2"
              >
                <Textarea id="summary" rows={2} maxLength={300} invalid={!!e.summary} {...register('summary')} />
              </Field>
              <Field
                label="Description"
                htmlFor="description"
                optional
                error={e.description?.message}
                hint="What makes it special, what to expect. Markdown works: **bold**, lists, [links](https://…)."
                className="sm:col-span-2"
              >
                <Textarea id="description" rows={8} {...register('description')} />
              </Field>
            </div>
          </Card>

          <Card title="Location" description="Click the map or drag the pin to the entrance or the main viewpoint. Distances and the accessibility score are measured from it.">
            <LocationPicker value={location} onChange={(v) => placePin(v.lat, v.lng)} height="h-72" />
            {(e.latitude || e.longitude) && (
              <p role="alert" className="mt-2 text-[12.5px] text-danger-ink">
                {e.latitude?.message ?? e.longitude?.message}
              </p>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Latitude" htmlFor="latitude" required>
                <Input id="latitude" type="number" step="0.000001" inputMode="decimal" invalid={!!e.latitude} {...register('latitude', { setValueAs: asNumber })} />
              </Field>
              <Field label="Longitude" htmlFor="longitude" required>
                <Input id="longitude" type="number" step="0.000001" inputMode="decimal" invalid={!!e.longitude} {...register('longitude', { setValueAs: asNumber })} />
              </Field>
              <Field
                label="Province"
                htmlFor="province"
                required
                error={e.province?.message}
                hint={regionOfProvince ? regionLabel(regionOfProvince) : 'The region follows from the province.'}
              >
                <Select id="province" invalid={!!e.province} {...register('province', { setValueAs: (v: string) => v || undefined })}>
                  <option value="">Choose…</option>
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
                {pinProvince && province && pinProvince !== province && (
                  <button
                    type="button"
                    onClick={() => setValue('province', pinProvince, { shouldDirty: true, shouldValidate: true })}
                    className="self-start text-[12.5px] font-medium text-accent-ink hover:underline"
                  >
                    The pin is in {pinProvince} – use it
                  </button>
                )}
              </Field>
              <Field label="City or municipality" htmlFor="municipality" required error={e.municipality?.message}>
                <Input id="municipality" invalid={!!e.municipality} maxLength={80} {...register('municipality')} />
              </Field>
              <Field label="Address or directions" htmlFor="address" optional error={e.address?.message} className="sm:col-span-2">
                <Input id="address" maxLength={200} placeholder="e.g. Barangay Poblacion, along the national highway" {...register('address')} />
              </Field>
            </div>
          </Card>

          <Card title="Visiting">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Entrance fee" htmlFor="entranceFee" optional error={e.entranceFee?.message} hint="For an adult; 0 when it is free. Leave empty when unknown.">
                <Input id="entranceFee" type="number" min={0} step="1" inputMode="numeric" suffix="₱" {...register('entranceFee', { setValueAs: asNumber })} />
              </Field>
              <Field label="Fee notes" htmlFor="feeNotes" optional error={e.feeNotes?.message} hint="Environmental fee, boat rental, guide fee, discounts…">
                <Input id="feeNotes" maxLength={300} {...register('feeNotes')} />
              </Field>
              <Field label="Opening hours" htmlFor="openingHours" optional error={e.openingHours?.message}>
                <Input id="openingHours" maxLength={200} placeholder="e.g. Daily, 6:00 AM – 5:00 PM" {...register('openingHours')} />
              </Field>
              <Field label="Phone" htmlFor="contactPhone" optional error={e.contactPhone?.message} hint="Tourism office or site management.">
                <Input id="contactPhone" type="tel" maxLength={60} {...register('contactPhone')} />
              </Field>
              <Field label="Website" htmlFor="website" optional error={e.website?.message} className="sm:col-span-2">
                <Input id="website" type="url" inputMode="url" placeholder="https://" {...register('website')} />
              </Field>
            </div>
            <div className="mt-5 space-y-5">
              <div>
                <h3 className="mb-2 text-[13px] font-medium text-ink">Best months to visit</h3>
                <Controller
                  control={control}
                  name="bestMonths"
                  render={({ field }) => (
                    <ChipGroup
                      size="sm"
                      label="Best months to visit"
                      options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
                      value={(field.value ?? []).map(String)}
                      onChange={(v) => field.onChange(v.map(Number).sort((a, b) => a - b))}
                    />
                  )}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[13px] font-medium text-ink">Things to do</h3>
                <Controller
                  control={control}
                  name="activities"
                  render={({ field }) => (
                    <ChipGroup<Activity>
                      size="sm"
                      label="Things to do"
                      options={ACTIVITIES.map((a) => ({ value: a, label: ACTIVITY_LABELS[a] }))}
                      value={field.value ?? []}
                      onChange={field.onChange}
                    />
                  )}
                />
              </div>
              <Field
                label="Travel tips"
                htmlFor="travelTips"
                optional
                error={e.travelTips?.message}
                hint="How to get there by public transport, what to bring, local rules. Markdown works."
              >
                <Textarea id="travelTips" rows={4} {...register('travelTips')} />
              </Field>
            </div>
          </Card>

          <Card
            title="Photos"
            description={
              destination
                ? 'The first photo is the cover. New photos are uploaded when you save.'
                : 'Photos are uploaded when you save. The first one becomes the cover.'
            }
          >
            {destination && destination.photos.length > 0 && <SavedPhotos destination={destination} />}
            <PhotoPicker photos={newPhotos} onChange={setNewPhotos} />
            {newPhotos.length > 0 && (
              <Field label="Photo credit" htmlFor="credit" optional hint="Name of the photographer or source, shown with the photos." className="mt-4 sm:max-w-md">
                <Input id="credit" value={credit} maxLength={160} onChange={(ev) => setCredit(ev.target.value)} />
              </Field>
            )}
            <p className="mt-3 text-[12.5px] text-ink-3">Only upload photos you took or have permission to use. Location data is removed from them.</p>
          </Card>

          <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <Button type="button" variant="ghost" onClick={() => void navigate(-1)}>
              Cancel
            </Button>
            <Button type="submit" variant={canPublish && !published ? 'secondary' : 'primary'} loading={save.isPending && !save.variables?.publish}>
              {published ? 'Save changes' : 'Save draft'}
            </Button>
            {canPublish && !published && (
              <Button type="button" variant="primary" icon={<Globe />} loading={save.isPending && save.variables?.publish} onClick={() => void submitWith(true)()}>
                Save and publish
              </Button>
            )}
          </div>
        </form>
      )}
    </Page>
  );
}

/** The photos already on the profile: caption and credit, make one the cover, or remove it. */
function SavedPhotos({ destination }: { destination: DestinationDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const refresh = () => qc.invalidateQueries({ predicate: (q) => DESTINATION_KEYS.includes(String(q.queryKey[0])) });
  const update = useMutation({
    mutationFn: ({ photo, patch }: { photo: PhotoDTO; patch: { caption?: string | null; credit?: string | null; makeCover?: boolean } }) =>
      api.patch(`/api/photos/${photo.id}`, patch),
    onSuccess: async (_r, { patch }) => {
      await refresh();
      toast.success(patch.makeCover ? 'Cover photo changed.' : 'Photo details saved.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: (photo: PhotoDTO) => api.del(`/api/photos/${photo.id}`),
    onSuccess: async () => {
      await refresh();
      toast.success('Photo removed.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <ul className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {destination.photos.map((p, i) => (
        <li key={p.id} className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="relative aspect-[4/3] bg-subtle">
            <img src={assetUrl(p.thumbUrl)} alt={p.caption ?? `Photo ${i + 1} of ${destination.name}`} loading="lazy" className="size-full object-cover" />
            {i === 0 && <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11.5px] font-medium text-white">Cover</span>}
          </div>
          <div className="space-y-2 p-2.5">
            <Input
              aria-label="Caption"
              placeholder="Caption"
              defaultValue={p.caption ?? ''}
              maxLength={200}
              onBlur={(ev) => {
                const v = ev.target.value.trim() || null;
                if (v !== p.caption) update.mutate({ photo: p, patch: { caption: v } });
              }}
            />
            <Input
              aria-label="Credit"
              placeholder="Credit"
              defaultValue={p.credit ?? ''}
              maxLength={160}
              onBlur={(ev) => {
                const v = ev.target.value.trim() || null;
                if (v !== p.credit) update.mutate({ photo: p, patch: { credit: v } });
              }}
            />
            <div className="flex items-center justify-between gap-2">
              {i > 0 ? (
                <Button size="sm" variant="ghost" icon={<Star />} disabled={update.isPending} onClick={() => update.mutate({ photo: p, patch: { makeCover: true } })}>
                  Make cover
                </Button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
                  <ImageUp className="size-3.5" aria-hidden /> Shown first
                </span>
              )}
              <IconButton
                size="sm"
                label="Remove photo"
                icon={<Trash2 />}
                disabled={remove.isPending}
                onClick={() =>
                  void confirm({ title: 'Remove this photo?', message: 'It is deleted from the destination profile.', confirmLabel: 'Remove', tone: 'danger' }).then(
                    (ok) => ok && remove.mutate(p),
                  )
                }
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
