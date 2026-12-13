import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import type { ArticleCover } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { preparePhoto } from '@/lib/images';
import { assetUrl } from '@/services/api';

/** A picture chosen in the form and not uploaded yet (downscaled in the browser first). */
export interface PickedCover {
  blob: Blob;
  name: string;
  preview: string;
  width: number;
  height: number;
}

/** The cover in the article form: the saved one, a newly chosen one, or none. */
export type CoverChoice = { kind: 'saved'; cover: ArticleCover } | { kind: 'new'; picked: PickedCover } | { kind: 'none' };

export interface CoverDetails {
  coverAlt: string;
  coverCredit: string;
  coverSourceUrl: string;
}

/** Below this width a cover looks soft on a wide screen. */
const SHARP_WIDTH = 1000;

async function pick(file: File): Promise<PickedCover> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a picture (JPEG, PNG or WebP).');
  const blob = await preparePhoto(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('This picture cannot be read. Try a JPEG, PNG or WebP file.');
  }
  const { width, height } = bitmap;
  bitmap.close();
  const name = file.name.replace(/\.[^.]+$/, '') + (blob.type === 'image/jpeg' ? '.jpg' : '');
  return { blob, name: name || 'cover.jpg', preview: URL.createObjectURL(blob), width, height };
}

/**
 * Cover picture of a guide or advisory: choose (or drop) a picture, see it as it will appear, replace or
 * remove it, and describe it – what it shows, and who made it under which licence.
 */
export function CoverPicker({
  value,
  onChange,
  details,
  onDetails,
  errors,
}: {
  value: CoverChoice;
  onChange: (next: CoverChoice) => void;
  details: CoverDetails;
  onDetails: (next: CoverDetails) => void;
  errors: Record<string, string | undefined>;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Release the preview of a picture that is no longer shown.
  const preview = value.kind === 'new' ? value.picked.preview : null;
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const choose = async (files: FileList | null | undefined) => {
    const file = files?.[0];
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      onChange({ kind: 'new', picked: await pick(file) });
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = ''; // choosing the same file again still counts
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void choose(e.dataTransfer.files);
  };
  const dragProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop,
  };

  const shown = value.kind === 'saved' ? { src: assetUrl(value.cover.url), width: value.cover.width } : value.kind === 'new' ? { src: value.picked.preview, width: value.picked.width } : null;
  const set = (key: keyof CoverDetails) => (e: { target: { value: string } }) => onDetails({ ...details, [key]: e.target.value });

  return (
    <div className="grid gap-4">
      <input
        ref={input}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => void choose(e.target.files)}
      />
      <div className={cn('grid gap-5', shown && 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start')}>
        {shown ? (
          <div className="grid gap-3">
            <div className={cn('relative overflow-hidden rounded-xl border border-line bg-subtle', dragging && 'ring-2 ring-accent')} {...dragProps}>
              <img src={shown.src} alt="Cover preview" className="aspect-[16/9] w-full object-cover" />
              {value.kind === 'new' && (
                <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium text-white">New – saved with the article</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" icon={<RefreshCw />} loading={busy} onClick={() => input.current?.click()}>
                Replace picture
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 />}
                onClick={() => {
                  onChange({ kind: 'none' });
                  onDetails({ coverAlt: '', coverCredit: '', coverSourceUrl: '' });
                }}
              >
                Remove
              </Button>
              {shown.width < SHARP_WIDTH && (
                <p className="text-[12.5px] text-warning-ink">This picture is only {shown.width} px wide and may look blurry on large screens.</p>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className={cn(
              'flex aspect-[16/9] max-h-60 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-subtle px-4 text-center text-ink-2 transition-colors hover:border-accent-line hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              dragging && 'border-accent bg-accent-soft text-accent-ink',
            )}
            {...dragProps}
          >
            <ImagePlus className="size-8 opacity-70" aria-hidden />
            <span className="text-[14px] font-medium">{busy ? 'Preparing the picture…' : 'Choose a cover picture, or drop one here'}</span>
            <span className="text-[12.5px] text-ink-3">JPEG, PNG or WebP · a landscape picture at least 1200 px wide looks best</span>
          </button>
        )}
        {shown && (
          <div className="grid gap-4">
            <Field
              label="What the picture shows"
              htmlFor="cover-alt"
              error={errors.coverAlt}
              hint="Read aloud to people who cannot see it, e.g. “Visitors on a bamboo raft below a waterfall”."
            >
              <Textarea id="cover-alt" rows={2} value={details.coverAlt} maxLength={250} invalid={!!errors.coverAlt} onChange={set('coverAlt')} />
            </Field>
            <Field label="Photo credit" htmlFor="cover-credit" optional error={errors.coverCredit} hint="Who took it and the licence, e.g. “Photo: Juan dela Cruz, CC BY-SA 4.0”.">
              <Input id="cover-credit" value={details.coverCredit} maxLength={250} invalid={!!errors.coverCredit} onChange={set('coverCredit')} />
            </Field>
            <Field label="Source page" htmlFor="cover-source" optional error={errors.coverSourceUrl} hint="Where the picture came from, e.g. its Wikimedia Commons page.">
              <Input
                id="cover-source"
                type="url"
                inputMode="url"
                placeholder="https://"
                value={details.coverSourceUrl}
                maxLength={500}
                invalid={!!errors.coverSourceUrl}
                onChange={set('coverSourceUrl')}
              />
            </Field>
          </div>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-[12.5px] text-danger-ink">
          {problem}
        </p>
      )}
    </div>
  );
}
