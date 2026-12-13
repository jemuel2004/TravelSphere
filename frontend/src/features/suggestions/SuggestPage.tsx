import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, MapPin, Send } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { SUGGESTION_KIND_HINTS, SUGGESTION_KIND_LABELS, SUGGESTION_KINDS, type SuggestionKind } from '@shared/constants';
import { isInPhilippines } from '@shared/geo';
import { suggestionInputSchema, type SuggestionInput } from '@shared/schemas';
import { DestinationCombobox } from '@/components/domain/DestinationCombobox';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

const TITLE_HINTS: Record<SuggestionKind, string> = {
  new_place: 'e.g. Hidden falls near Barangay Malinao',
  update: 'e.g. The entrance fee is now ₱150',
  closure: 'e.g. Closed for repairs until March',
  hazard: 'e.g. Landslide on the road to the jump-off',
  accessibility: 'e.g. New ramp at the main entrance',
};

const isKind = (v: string | null): v is SuggestionKind => SUGGESTION_KINDS.some((k) => k === v);

/**
 * Public Portal → Suggest: travellers report a missing place, a correction, a closure, a hazard or accessibility
 * information. Tourism officers (or assessors, for accessibility) review it in the Admin Panel.
 */
export default function SuggestPage() {
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const fromMap = params.has('lat') && params.has('lng') && isInPhilippines(lat, lng);
  const initialDestination = Number(params.get('destinationId'));
  const [kind, setKind] = useState<SuggestionKind>(isKind(params.get('kind')) ? (params.get('kind') as SuggestionKind) : fromMap ? 'new_place' : 'update');
  const [destinationId, setDestinationId] = useState<number | null>(Number.isInteger(initialDestination) && initialDestination > 0 ? initialDestination : null);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [location, setLocation] = useState<PickedLocation | null>(fromMap ? { lat, lng, source: 'map' } : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);

  const needsDestination = kind !== 'new_place' && kind !== 'hazard';
  const send = useMutation({
    mutationFn: (input: SuggestionInput) => api.post('/api/suggestions', input),
    onSuccess: async () => {
      await qc.invalidateQueries({ predicate: (q) => ['my-suggestions', 'my-summary'].includes(String(q.queryKey[0])) });
      setSent(true);
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const input: SuggestionInput = {
      kind,
      destinationId: kind === 'new_place' ? null : destinationId,
      title,
      details,
      latitude: location?.lat ?? null,
      longitude: location?.lng ?? null,
    };
    const parsed = suggestionInputSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    setErrors({});
    send.mutate(input);
  };
  const reset = () => {
    setSent(false);
    setTitle('');
    setDetails('');
    setLocation(null);
    setErrors({});
  };

  if (sent) {
    return (
      <Page>
        <div className="animate-enter mx-auto max-w-2xl rounded-2xl border border-line bg-surface p-8 text-center shadow-xs">
          <CircleCheck className="mx-auto size-12 text-success-ink" strokeWidth={1.6} aria-hidden />
          <h1 className="mt-3 text-[1.4rem] font-semibold text-ink">Thank you – your suggestion was sent</h1>
          <p className="mx-auto mt-2 max-w-md text-[14px] text-ink-2">
            {kind === 'accessibility' ? 'An accessibility assessor' : 'A tourism officer'} will look at it. You get a notification when it has been reviewed.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <LinkButton to="/account/suggestions">My suggestions</LinkButton>
            <Button variant="primary" onClick={reset}>
              Suggest something else
            </Button>
          </div>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <div className="mx-auto max-w-3xl">
        <PageHeader
          title="Suggest a place or a correction"
          description="Help other travellers: tell us about a place we are missing, information that changed, or something to watch out for."
        />
        <form
          noValidate
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Card title="What is it about?">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Kind of suggestion">
              {SUGGESTION_KINDS.map((k) => (
                <label
                  key={k}
                  className="flex cursor-pointer gap-2.5 rounded-lg border border-line p-3 transition-colors hover:border-line-strong has-[:checked]:border-accent has-[:checked]:bg-accent-soft/50"
                >
                  <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="mt-0.5 accent-[var(--accent)]" />
                  <span className="text-[13px]">
                    <span className="font-medium text-ink">{SUGGESTION_KIND_LABELS[k]}</span>
                    <span className="mt-0.5 block text-ink-3">{SUGGESTION_KIND_HINTS[k]}</span>
                  </span>
                </label>
              ))}
            </div>
          </Card>

          <Card title="Details">
            <div className="space-y-4">
              {kind !== 'new_place' && (
                <Field
                  label="Destination"
                  htmlFor="sg-destination"
                  required={needsDestination}
                  optional={!needsDestination}
                  error={errors.destinationId}
                  hint={needsDestination ? undefined : 'If the hazard is at or on the way to a destination.'}
                >
                  <DestinationCombobox id="sg-destination" value={destinationId} invalid={!!errors.destinationId} onChange={(id) => setDestinationId(id)} />
                </Field>
              )}
              <Field label="Title" htmlFor="sg-title" required error={errors.title}>
                <Input id="sg-title" maxLength={140} value={title} invalid={!!errors.title} placeholder={TITLE_HINTS[kind]} onChange={(e) => setTitle(e.target.value)} />
              </Field>
              <Field
                label="What should we know?"
                htmlFor="sg-details"
                required
                error={errors.details}
                hint="Be specific: what you saw, when, and where you heard it. Do not include anyone's personal details."
              >
                <Textarea id="sg-details" rows={6} maxLength={4000} value={details} invalid={!!errors.details} onChange={(e) => setDetails(e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card
            title={
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 text-ink-3" aria-hidden /> Where exactly?
              </span>
            }
            description={kind === 'new_place' ? 'Required: click the map or drag the pin to the place.' : 'Optional: pin the spot, e.g. where the road is blocked.'}
          >
            <LocationPicker value={location} onChange={setLocation} height="h-72" />
            {errors.latitude && (
              <p role="alert" className="mt-2 text-[12.5px] text-danger-ink">
                {errors.latitude}
              </p>
            )}
            {location && kind !== 'new_place' && (
              <button type="button" onClick={() => setLocation(null)} className="mt-2 text-[12.5px] font-medium text-accent-ink hover:underline">
                Remove the pin
              </button>
            )}
          </Card>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" icon={<Send />} loading={send.isPending}>
              Send suggestion
            </Button>
          </div>
        </form>
      </div>
    </Page>
  );
}
