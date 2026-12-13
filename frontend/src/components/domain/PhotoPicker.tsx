import { useEffect, useId, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { PHOTO_MAX_PER_UPLOAD } from '@shared/constants';
import { preparePhoto } from '@/lib/images';
import { cn } from '@/components/ui/cn';

export interface PickedPhoto {
  id: string;
  blob: Blob;
  name: string;
  preview: string;
}

/** Photo chooser: downscales in the browser (which also drops location metadata) and previews before upload. */
export function PhotoPicker({ photos, onChange, max = PHOTO_MAX_PER_UPLOAD }: { photos: PickedPhoto[]; onChange: (photos: PickedPhoto[]) => void; max?: number }) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);

  // Release preview URLs when the picker unmounts.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const picked = [...files].slice(0, Math.max(0, max - photos.length));
      const prepared = await Promise.all(
        picked.map(async (f) => {
          const blob = await preparePhoto(f);
          return {
            id: crypto.randomUUID(),
            blob,
            name: f.name.replace(/\.[^.]+$/, '') + (blob.type === 'image/jpeg' ? '.jpg' : ''),
            preview: URL.createObjectURL(blob),
          } satisfies PickedPhoto;
        }),
      );
      onChange([...photos, ...prepared]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="relative aspect-[4/3] animate-scale-in overflow-hidden rounded-lg border border-line bg-subtle">
              <img src={p.preview} alt="" className="size-full object-cover" />
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(p.preview);
                  onChange(photos.filter((x) => x.id !== p.id));
                }}
                aria-label="Remove photo"
                className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 pointer-coarse:size-9"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < max && (
        <label
          htmlFor={inputId}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-line px-4 py-6 text-center transition-colors hover:border-accent hover:bg-accent-soft/40',
            busy && 'pointer-events-none opacity-60',
          )}
        >
          <ImagePlus className="size-6 text-accent-ink" aria-hidden />
          <span className="text-[14px] font-medium text-ink">{busy ? 'Preparing photos…' : 'Choose photos'}</span>
          <span className="text-[12.5px] text-ink-3">Up to {max} at a time · JPEG, PNG, WebP or HEIC · location data is removed</span>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      )}
    </div>
  );
}
