import type { ContentType } from '@shared/constants';
import { Tabs } from '@/components/ui/Layout';
import { useAdminSummary } from '@/services/queries';
import type { StatusFilter } from './usePublish';

/** All · Drafts · Published · Unpublished – with counts from the Admin Dashboard summary. */
export function StatusTabs({
  type,
  value,
  onChange,
  className,
}: {
  type: ContentType;
  value: StatusFilter;
  onChange: (value: StatusFilter) => void;
  className?: string;
}) {
  const summary = useAdminSummary();
  const counts = summary.data?.content.find((c) => c.type === type);
  return (
    <Tabs
      label="Publishing status"
      value={value}
      onChange={onChange}
      className={className}
      tabs={[
        { value: 'all', label: 'All', count: counts ? counts.draft + counts.published + counts.unpublished : undefined },
        { value: 'draft', label: 'Drafts', count: counts?.draft },
        { value: 'published', label: 'Published', count: counts?.published },
        { value: 'unpublished', label: 'Unpublished', count: counts?.unpublished },
      ]}
    />
  );
}
