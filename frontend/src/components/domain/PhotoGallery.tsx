import { useState, type CSSProperties } from 'react';
import { Camera, ChevronLeft, ChevronRight, Images } from 'lucide-react';
import type { DestinationCategory } from '@shared/constants';
import type { PhotoDTO } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { Modal } from '@/components/ui/Modal';
import { licenseUrl } from '@/lib/credits';
import { assetUrl } from '@/services/api';
import { DestinationIllustration } from './DestinationCover';

/**
 * The pictures at the top of a destination page: one large photo and up to four smaller ones beside it, each opening
 * an accessible lightbox (arrow keys, captions, credits). Without photos, the category's illustration on a postcard.
 */
export function PhotoMosaic({ photos, alt, category }: { photos: PhotoDTO[]; alt: string; category: DestinationCategory }) {
  const [index, setIndex] = useState<number | null>(null);
  if (photos.length === 0) {
    return (
      <div className="paper flex flex-col items-center justify-center gap-x-14 gap-y-6 overflow-hidden rounded-2xl border border-line px-6 py-9 sm:flex-row">
        <div className="postcard-photo w-full max-w-[25rem] shrink-0 sm:w-[55%]" style={{ '--tilt': '-2.5deg' } as CSSProperties} aria-hidden>
          <div className="aspect-[16/9] overflow-hidden rounded-[3px]">
            <DestinationIllustration category={category} />
          </div>
          <span className="absolute inset-x-3 bottom-1 truncate font-display text-[14px] italic text-[#10263b]">{alt}</span>
        </div>
        <div className="max-w-xs text-center sm:text-left">
          <p className="font-display text-[1.35rem] font-semibold leading-tight text-ink">Still waiting for a postcard</p>
          <p className="mt-1.5 text-[14px] text-ink-2">This place has no photo yet, so here is a drawing. The map further down shows where it is.</p>
        </div>
      </div>
    );
  }
  const [first, ...rest] = photos;
  const side = rest.slice(0, 4);
  return (
    <>
      <div className={cn('grid gap-2 overflow-hidden rounded-2xl', side.length ? 'md:grid-cols-[2fr_1fr] lg:grid-cols-[2fr_1fr_1fr]' : '')}>
        <Tile photo={first!} alt={alt} className="aspect-[16/10] md:aspect-auto md:h-[22rem]" onOpen={() => setIndex(0)} eager label={`Open photo 1 of ${photos.length}`} />
        {side.length > 0 && (
          <div className="hidden grid-cols-2 gap-2 md:col-span-1 md:grid lg:col-span-2">
            {side.map((p, i) => (
              <Tile key={p.id} photo={p} alt={alt} className="h-[10.75rem]" onOpen={() => setIndex(i + 1)} label={`Open photo ${i + 2} of ${photos.length}`}>
                {i === side.length - 1 && photos.length > 5 && (
                  <span className="absolute inset-0 grid place-items-center bg-black/45 text-[15px] font-semibold text-white">+{photos.length - 5} more</span>
                )}
              </Tile>
            ))}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-1">
        {photos.length > 1 && (
          <button type="button" onClick={() => setIndex(0)} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline md:hidden">
            <Images className="size-4" aria-hidden /> All {photos.length} photos
          </button>
        )}
        {/* Open licences ask for the author, the licence and the source next to the picture. */}
        <PhotoCredit photo={first!} className="ms-auto text-right" />
      </div>
      <Lightbox photos={photos} alt={alt} index={index} onIndex={setIndex} />
    </>
  );
}

function Tile({
  photo,
  alt,
  className,
  onOpen,
  eager,
  label,
  children,
}: {
  photo: PhotoDTO;
  alt: string;
  className?: string;
  onOpen: () => void;
  eager?: boolean;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onOpen} aria-label={label} className={cn('group relative block w-full overflow-hidden bg-subtle', className)}>
      <img
        src={assetUrl(eager ? photo.url : photo.thumbUrl)}
        alt={photo.caption ? `${alt} – ${photo.caption}` : alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
      />
      {children}
    </button>
  );
}

/** Full-size photos with previous / next (buttons and arrow keys). */
export function Lightbox({ photos, alt, index, onIndex }: { photos: PhotoDTO[]; alt: string; index: number | null; onIndex: (i: number | null) => void }) {
  const current = index !== null ? photos[index] : undefined;
  const step = (d: number) => onIndex(index === null ? null : (index + d + photos.length) % photos.length);
  return (
    <Modal open={!!current} onClose={() => onIndex(null)} title={current?.caption ?? alt} size="xl">
      {current && (
        <div
          className="space-y-3"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') step(1);
            if (e.key === 'ArrowLeft') step(-1);
          }}
        >
          <div className="relative grid place-items-center overflow-hidden rounded-lg bg-black">
            <img key={current.id} src={assetUrl(current.url)} alt={current.caption ? `${alt} – ${current.caption}` : alt} className="max-h-[65dvh] w-auto animate-fade-in object-contain" />
            {photos.length > 1 && (
              <>
                <button type="button" onClick={() => step(-1)} aria-label="Previous photo" className="absolute left-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70">
                  <ChevronLeft className="size-5" />
                </button>
                <button type="button" onClick={() => step(1)} aria-label="Next photo" className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70">
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-[13px] text-ink-2">
              {current.caption ?? alt}
              <span className="text-ink-3">
                {' '}
                · {index! + 1} / {photos.length}
              </span>
            </p>
            <PhotoCredit photo={current} />
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Who took a photo, under which licence (linked) and where the original is. Nothing for photos without a credit. */
export function PhotoCredit({ photo, className }: { photo: Pick<PhotoDTO, 'credit' | 'license' | 'sourceUrl'>; className?: string }) {
  if (!photo.credit && !photo.license) return null;
  const deed = photo.license ? licenseUrl(photo.license) : null;
  return (
    <p className={cn('text-[12px] leading-snug text-ink-3', className)}>
      <Camera className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
      {photo.credit ? `Photo: ${photo.credit}` : 'Photo'}
      {photo.license && (
        <>
          {' · '}
          {deed ? (
            <a href={deed} target="_blank" rel="noopener noreferrer license" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
              {photo.license}
            </a>
          ) : (
            photo.license
          )}
        </>
      )}
      {photo.sourceUrl && (
        <>
          {' · '}
          <a href={photo.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
            original
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </>
      )}
    </p>
  );
}
