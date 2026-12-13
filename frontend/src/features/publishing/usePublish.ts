import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { CONTENT_TYPE_LABELS, PUBLISH_STATUS_LABELS, type ContentType, type PublishStatus } from '@shared/constants';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { api, errorMessage } from '@/services/api';

export type StatusFilter = 'all' | PublishStatus;

const isStatusFilter = (v: string | null): v is StatusFilter => v === 'all' || v === 'draft' || v === 'published' || v === 'unpublished';

/** The status tab of an admin list, kept in the URL (?status=draft) so links from the dashboard open it directly. */
export function useStatusParam(): [StatusFilter, (value: StatusFilter) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const value: StatusFilter = isStatusFilter(raw) ? raw : 'all';
  const set = (next: StatusFilter) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (next === 'all') n.delete('status');
        else n.set('status', next);
        n.delete('page');
        return n;
      },
      { replace: true },
    );
  return [value, set];
}

/** API resource behind each content type. */
export const CONTENT_RESOURCE: Record<ContentType, string> = {
  destinations: 'destinations',
  articles: 'articles',
  events: 'events',
  layers: 'layers',
};

/** Query keys that show a content type – refreshed after a status change so both interfaces update at once. */
const AFFECTED_KEYS: Record<ContentType, string[]> = {
  destinations: ['destinations', 'destination', 'destination-options', 'map-points', 'cluster-destinations', 'admin-destinations', 'favorites', 'stats'],
  articles: ['articles', 'article', 'admin-articles', 'destination-guides'],
  events: ['events', 'event', 'admin-events', 'destination'],
  layers: ['layers', 'layer-features', 'admin-layers'],
};

const CONFIRM: Record<PublishStatus, (noun: string, title: string) => { title: string; message: string; confirmLabel: string }> = {
  published: (noun, title) => ({
    title: `Publish this ${noun}?`,
    message: `“${title}” will be visible to everyone on the public site.`,
    confirmLabel: 'Publish',
  }),
  unpublished: (noun, title) => ({
    title: `Unpublish this ${noun}?`,
    message: `“${title}” will be removed from the public site. You can publish it again later.`,
    confirmLabel: 'Unpublish',
  }),
  draft: (noun, title) => ({
    title: `Move this ${noun} back to draft?`,
    message: `“${title}” will be hidden from the public site until it is published again.`,
    confirmLabel: 'Move to draft',
  }),
};

const NOUNS: Record<ContentType, string> = { destinations: 'destination', articles: 'guide', events: 'event', layers: 'map layer' };

/** Publish / unpublish an item (administrators only – the API rejects everyone else). */
export function usePublish(type: ContentType) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const mutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: PublishStatus; title: string }) =>
      api.patch<{ id: number; status: PublishStatus }>(`/api/${CONTENT_RESOURCE[type]}/${id}/status`, { status }),
    onSuccess: async (_data, { status, title }) => {
      toast.success(`${title}: ${PUBLISH_STATUS_LABELS[status].toLowerCase()}.`);
      await qc.invalidateQueries({ predicate: (q) => AFFECTED_KEYS[type].includes(String(q.queryKey[0])) || q.queryKey[0] === 'admin-summary' });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const setStatus = async (id: number, status: PublishStatus, title: string) => {
    if (!(await confirm({ ...CONFIRM[status](NOUNS[type], title), tone: status === 'published' ? 'primary' : 'danger' }))) return;
    mutation.mutate({ id, status, title });
  };
  return { setStatus, pending: mutation.isPending, label: CONTENT_TYPE_LABELS[type] };
}
