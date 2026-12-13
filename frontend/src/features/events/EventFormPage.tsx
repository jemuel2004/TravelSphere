import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe } from 'lucide-react';
import { Controller, useForm, useWatch, type DefaultValues } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { EVENT_CATEGORIES, EVENT_CATEGORY_LABELS, REGION_CODES, REGIONS, regionLabel } from '@shared/constants';
import { eventInputSchema, type EventInput } from '@shared/schemas';
import type { EventDetail } from '@shared/types';
import { DestinationCombobox } from '@/components/domain/DestinationCombobox';
import { LocationPicker } from '@/components/map/LocationPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { api, applyFieldErrors, errorMessage } from '@/services/api';

type FormValues = DefaultValues<EventInput>;
type EventData = ReturnType<typeof eventInputSchema.parse>;

const EVENT_KEYS = ['events', 'event', 'admin-events', 'admin-summary', 'destination'];

function toInput(e: EventDetail): FormValues {
  return {
    title: e.title,
    category: e.category,
    summary: e.summary,
    description: e.description ?? '',
    startsOn: e.startsOn,
    endsOn: e.endsOn,
    locationName: e.locationName,
    province: e.province,
    latitude: e.latitude,
    longitude: e.longitude,
    destinationId: e.destination?.id ?? null,
    website: e.website ?? '',
  };
}

const EMPTY: FormValues = { title: '', summary: '', description: '', startsOn: '', endsOn: '', locationName: '', destinationId: null, website: '' };

/** Admin Panel: add or edit a festival or event. New events are drafts until an administrator publishes them. */
export default function EventFormPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['event', String(id)],
    queryFn: async () => (await api.get<{ event: EventDetail }>(`/api/events/${id}`)).event,
    enabled: !!id,
  });
  if (id && isLoading) return <LoadingPage />;
  if (id && (error || !data)) {
    return (
      <Page>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Page>
    );
  }
  return <EventForm key={data?.id ?? 'new'} event={data ?? null} />;
}

function EventForm({ event }: { event: EventDetail | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { canPublish } = useManage();
  const published = event?.status === 'published';
  const locked = published && !canPublish;
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<EventInput, unknown, EventData>({ resolver: zodResolver(eventInputSchema), defaultValues: event ? toInput(event) : EMPTY });
  const { register, control, handleSubmit, setError, setValue, getValues, formState } = form;
  const e = formState.errors;
  const [latitude, longitude, startsOn] = useWatch({ control, name: ['latitude', 'longitude', 'startsOn'] });
  const location = latitude != null && longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude) ? { lat: latitude, lng: longitude, source: 'map' as const } : null;
  const validate = formState.isSubmitted;

  const save = useMutation({
    mutationFn: async ({ values, publish }: { values: unknown; publish: boolean }) => {
      const res = event ? await api.put<{ event: EventDetail }>(`/api/events/${event.id}`, values) : await api.post<{ event: EventDetail }>('/api/events', values);
      if (publish) await api.patch(`/api/events/${res.event.id}/status`, { status: 'published' });
      return { saved: res.event, publish };
    },
    onSuccess: async ({ saved, publish }) => {
      await qc.invalidateQueries({ predicate: (q) => EVENT_KEYS.includes(String(q.queryKey[0])) });
      toast.success(
        publish
          ? `${saved.title} is published – it is now in the public calendar.`
          : published
            ? 'Changes saved and live on the public site.'
            : canPublish
              ? 'Draft saved.'
              : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate(`/admin/events/${saved.id}`);
    },
    onError: (err) => {
      if (!applyFieldErrors(err, setError, Object.keys(EMPTY).concat(['category', 'province', 'latitude', 'longitude']))) setFormError(errorMessage(err));
    },
  });
  const submitWith = (publish: boolean) =>
    handleSubmit((values) => {
      setFormError(null);
      save.mutate({ values, publish });
    });

  return (
    <Page>
      <PageHeader
        back={event ? { to: `/admin/events/${event.id}`, label: event.title } : { to: '/admin/events', label: 'Events' }}
        title={event ? `Edit ${event.title}` : 'Add an event'}
        description={event ? undefined : 'Saved as a draft. It appears in the public calendar once an administrator publishes it.'}
      />
      {event && <PublishNotice type="events" id={event.id} title={event.title} status={event.status} />}
      {locked ? (
        <div role="alert" className="rounded-lg border border-warning-ink/25 bg-warning-soft px-4 py-3 text-[14px] text-warning-ink">
          This event is published. Only an administrator can change published content.
        </div>
      ) : (
        <form onSubmit={(ev) => void submitWith(false)(ev)} noValidate className="space-y-6">
          {formError && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-[14px] text-danger-ink">
              {formError}
            </div>
          )}
          <Card title="The event">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title" htmlFor="title" required error={e.title?.message} className="sm:col-span-2">
                <Input id="title" maxLength={140} invalid={!!e.title} placeholder="e.g. Sinulog Festival 2027" {...register('title')} />
              </Field>
              <Field label="Kind of event" htmlFor="category" required error={e.category?.message}>
                <Select id="category" invalid={!!e.category} {...register('category', { setValueAs: (v: string) => v || undefined })}>
                  <option value="">Choose…</option>
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {EVENT_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Website" htmlFor="website" optional error={e.website?.message}>
                <Input id="website" type="url" inputMode="url" placeholder="https://" {...register('website')} />
              </Field>
              <Field label="First day" htmlFor="startsOn" required error={e.startsOn?.message}>
                <Input id="startsOn" type="date" invalid={!!e.startsOn} {...register('startsOn')} />
              </Field>
              <Field label="Last day" htmlFor="endsOn" required error={e.endsOn?.message} hint="The same day for a one-day event.">
                <Input id="endsOn" type="date" min={startsOn || undefined} invalid={!!e.endsOn} {...register('endsOn')} />
              </Field>
              <Field label="Summary" htmlFor="summary" required error={e.summary?.message} hint="One or two sentences for the calendar." className="sm:col-span-2">
                <Textarea id="summary" rows={2} maxLength={300} invalid={!!e.summary} {...register('summary')} />
              </Field>
              <Field
                label="Description"
                htmlFor="description"
                optional
                error={e.description?.message}
                hint="Program highlights, what to wear, where to watch. Markdown works."
                className="sm:col-span-2"
              >
                <Textarea id="description" rows={7} {...register('description')} />
              </Field>
            </div>
          </Card>

          <Card title="Where">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="At a destination"
                htmlFor="destinationId"
                optional
                error={e.destinationId?.message}
                hint="Links the event and the destination. An empty location is filled in from it."
                className="sm:col-span-2"
              >
                <Controller
                  control={control}
                  name="destinationId"
                  render={({ field }) => (
                    <DestinationCombobox
                      id="destinationId"
                      value={field.value}
                      invalid={!!e.destinationId}
                      onChange={(id, option) => {
                        field.onChange(id);
                        if (!option) return;
                        const v = getValues();
                        if (v.latitude == null || v.longitude == null) {
                          setValue('latitude', option.latitude, { shouldDirty: true, shouldValidate: validate });
                          setValue('longitude', option.longitude, { shouldDirty: true, shouldValidate: validate });
                        }
                        if (!v.province) setValue('province', option.province, { shouldDirty: true, shouldValidate: validate });
                        if (!v.locationName) setValue('locationName', `${option.name}, ${option.municipality}`, { shouldDirty: true, shouldValidate: validate });
                      }}
                    />
                  )}
                />
              </Field>
              <Field label="Venue or town" htmlFor="locationName" required error={e.locationName?.message}>
                <Input id="locationName" maxLength={200} invalid={!!e.locationName} placeholder="e.g. Cebu City streets and Fuente Osmeña" {...register('locationName')} />
              </Field>
              <Field label="Province" htmlFor="province" required error={e.province?.message}>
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
              </Field>
            </div>
            <div className="mt-4">
              <p className="mb-2 text-[13px] font-medium text-ink">
                On the map <span className="text-danger-ink" aria-hidden>*</span>
              </p>
              <LocationPicker
                value={location}
                height="h-64"
                onChange={(v) => {
                  setValue('latitude', v.lat, { shouldDirty: true, shouldValidate: validate });
                  setValue('longitude', v.lng, { shouldDirty: true, shouldValidate: validate });
                }}
              />
              {(e.latitude || e.longitude) && (
                <p role="alert" className="mt-2 text-[12.5px] text-danger-ink">
                  {e.latitude?.message ?? e.longitude?.message}
                </p>
              )}
            </div>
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
