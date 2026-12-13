import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { TRAVEL_MODE_LABELS, TRAVEL_MODES, type TravelMode } from '@shared/constants';
import { tripInputSchema } from '@shared/schemas';
import type { TripDetail } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';

/** Create a trip, or change the name, start date, way of travelling and notes of one. */
export function TripSettingsModal({ open, onClose, trip }: { open: boolean; onClose: () => void; trip?: TripDetail }) {
  return (
    <Modal open={open} onClose={onClose} title={trip ? 'Trip details' : 'Plan a new trip'} description={trip ? undefined : 'You can add places from the map, destination pages or the planner.'}>
      {open && <SettingsForm trip={trip} onDone={onClose} />}
    </Modal>
  );
}

function SettingsForm({ trip, onDone }: { trip?: TripDetail; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(trip?.name ?? '');
  const [startDate, setStartDate] = useState(trip?.startDate ?? '');
  const [travelMode, setTravelMode] = useState<TravelMode>(trip?.travelMode ?? 'car');
  const [notes, setNotes] = useState(trip?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => (trip ? api.patch<{ trip: TripDetail }>(`/api/trips/${trip.id}`, body) : api.post<{ trip: TripDetail }>('/api/trips', body)),
    onSuccess: async ({ trip: saved }) => {
      qc.setQueryData(['trip', saved.id], saved);
      await qc.invalidateQueries({ predicate: (q) => ['trips', 'my-summary'].includes(String(q.queryKey[0])) });
      onDone();
      if (!trip) void navigate(`/trips/${saved.id}`);
      else toast.success('Trip details saved.');
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const body = { name, startDate: startDate || null, travelMode, notes };
    const parsed = tripInputSchema.safeParse(body);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    setErrors({});
    save.mutate(body);
  };
  return (
    <form
      noValidate
      className="space-y-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label="Name" htmlFor="trip-name" required error={errors.name}>
        <Input id="trip-name" maxLength={120} value={name} invalid={!!errors.name} placeholder="e.g. Bohol long weekend" onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First day" htmlFor="trip-start" optional error={errors.startDate} hint="Shows dates and seasonal warnings.">
          <Input id="trip-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Getting around by" htmlFor="trip-mode" hint="Used for travel time estimates.">
          <Select id="trip-mode" value={travelMode} onChange={(e) => setTravelMode(e.target.value as TravelMode)}>
            {TRAVEL_MODES.map((m) => (
              <option key={m} value={m}>
                {TRAVEL_MODE_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {trip && (
        <Field label="Notes" htmlFor="trip-notes" optional error={errors.notes} hint="Bookings, packing list, who is coming…">
          <Textarea id="trip-notes" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {trip ? 'Save' : 'Create trip'}
        </Button>
      </div>
    </form>
  );
}
