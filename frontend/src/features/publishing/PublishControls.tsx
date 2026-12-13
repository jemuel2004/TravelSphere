import { EyeOff, Globe, Info } from 'lucide-react';
import { PUBLISH_STATUS_HINTS, type ContentType, type PublishStatus } from '@shared/constants';
import { canPublish as roleCanPublish } from '@shared/permissions';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { Button, LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useManage } from '@/hooks/auth';
import { usePublish } from './usePublish';

/** Publish / Unpublish buttons – rendered only for administrators inside the Admin Panel. */
export function PublishButtons({
  type,
  id,
  title,
  status,
  size = 'sm',
}: {
  type: ContentType;
  id: number;
  title: string;
  status: PublishStatus;
  size?: 'sm' | 'md';
}) {
  const { canPublish } = useManage();
  const { setStatus, pending } = usePublish(type);
  if (!canPublish) return null;
  return status === 'published' ? (
    <Button size={size} icon={<EyeOff />} disabled={pending} onClick={() => void setStatus(id, 'unpublished', title)}>
      Unpublish
    </Button>
  ) : (
    <Button size={size} variant="primary" icon={<Globe />} disabled={pending} onClick={() => void setStatus(id, 'published', title)}>
      Publish
    </Button>
  );
}

/**
 * Status banner for content that is not public (staff previewing a draft), and in the Admin Panel for published
 * content too – so it is always clear whether visitors can see what is on screen.
 */
export function PublishNotice({
  type,
  id,
  title,
  status,
  adminHref,
  className,
}: {
  type: ContentType;
  id: number;
  title: string;
  status: PublishStatus;
  /** Where to manage the item, offered when previewing on the public site. */
  adminHref?: string;
  className?: string;
}) {
  const { user, inAdmin } = useManage();
  if (status === 'published' && !inAdmin) return null;
  return (
    <div
      role="status"
      className={cn(
        'mb-5 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-[13.5px]',
        status === 'published' ? 'border-success-ink/20 bg-success-soft text-success-ink' : 'border-warning-ink/25 bg-warning-soft text-warning-ink',
        className,
      )}
    >
      <Info className="size-4 shrink-0" aria-hidden />
      <PublishStatusBadge status={status} />
      <span className="min-w-0 flex-1">
        {PUBLISH_STATUS_HINTS[status]}
        {status !== 'published' && !roleCanPublish(user?.role) && ' Only an administrator can publish it.'}
      </span>
      {inAdmin ? (
        <PublishButtons type={type} id={id} title={title} status={status} />
      ) : (
        adminHref && (
          <LinkButton to={adminHref} size="sm">
            Open in Admin Panel
          </LinkButton>
        )
      )}
    </div>
  );
}
