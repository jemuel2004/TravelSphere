import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { Copy, Download } from 'lucide-react';
import type { TripDetail } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, Input } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { api, errorMessage } from '@/services/api';

/** A QR code as an SVG path (one square per dark module). */
function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#141413"/></svg>`;
}

/**
 * Share a trip: switch on the read-only link, copy it, or show the QR code to a travel companion. Switching it off
 * makes the link stop working.
 */
export function ShareTripModal({ trip, open, onClose }: { trip: TripDetail; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const share = useQuery({
    queryKey: ['trip-share', trip.id, trip.isPublic],
    queryFn: () => api.get<{ shareId: string | null }>(`/api/trips/${trip.id}/share`),
    enabled: open && trip.isPublic,
  });
  const toggle = useMutation({
    mutationFn: (isPublic: boolean) => api.patch<{ trip: TripDetail }>(`/api/trips/${trip.id}`, { isPublic }),
    onSuccess: ({ trip: updated }) => {
      qc.setQueryData(['trip', trip.id], updated);
      void qc.invalidateQueries({ queryKey: ['trips'] });
      toast.success(updated.isPublic ? 'Anyone with the link can now view this trip.' : 'The link no longer works – the trip is private.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const url = share.data?.shareId ? `${window.location.origin}/t/${share.data.shareId}` : null;
  const svg = useMemo(() => (url ? qrSvg(url) : null), [url]);

  const copy = () => {
    if (!url) return;
    navigator.clipboard.writeText(url).then(
      () => toast.success('Link copied.'),
      () => toast.error('Could not copy – select the link and copy it.'),
    );
  };
  const downloadQr = () => {
    if (!svg) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    a.download = `${trip.name.replace(/[^\w-]+/g, '-').toLowerCase()}-qr.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <Modal open={open} onClose={onClose} title="Share this trip" description="A read-only link: people can see the plan and copy it, but not change it.">
      <div className="space-y-4">
        <Checkbox
          label="Anyone with the link can view"
          description="The link shows the stops and their notes, and your first name. Your trip notes and account details stay private."
          checked={trip.isPublic}
          disabled={toggle.isPending}
          onChange={(e) => toggle.mutate(e.target.checked)}
        />
        {trip.isPublic && (
          <div className="animate-enter space-y-4">
            <div className="flex gap-2">
              <Input aria-label="Share link" readOnly value={url ?? 'Loading…'} onFocus={(e) => e.target.select()} className="font-mono text-[12.5px]" />
              <Button icon={<Copy />} onClick={copy} disabled={!url}>
                Copy
              </Button>
            </div>
            {svg && (
              <div className="flex flex-col items-center gap-2 rounded-lg bg-subtle p-4">
                <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="QR code of the share link" className="size-44 rounded-md" />
                <Button size="sm" variant="ghost" icon={<Download />} onClick={downloadQr}>
                  Download QR code
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
