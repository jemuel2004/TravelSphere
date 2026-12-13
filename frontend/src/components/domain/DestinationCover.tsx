import type { ReactNode } from 'react';
import { CATEGORY_THEME, PHOTO_THUMB_PX, type DestinationCategory, type DestinationTheme } from '@shared/constants';
import type { PhotoDTO } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { CATEGORY_ICONS, THEME_COLOR } from '@/lib/destinations';
import { assetUrl } from '@/services/api';

type Mix = (percent: number) => string;

/** A small landscape per theme, drawn in the theme's colour, for places without a photo yet. */
const SCENES: Record<DestinationTheme, (mix: Mix) => ReactNode> = {
  coast: (mix) => (
    <>
      <circle cx="306" cy="66" r="28" style={{ fill: 'var(--sun)', opacity: 0.85 }} />
      <path d="M0 152 Q100 138 200 152 T400 152 V225 H0Z" style={{ fill: mix(42) }} />
      <ellipse cx="112" cy="153" rx="74" ry="13" style={{ fill: 'color-mix(in srgb, #e3cf9a 72%, var(--surface))' }} />
      <path d="M112 151 C114 132 118 114 128 98" style={{ fill: 'none', stroke: 'color-mix(in srgb, #8a6a48 80%, var(--surface))', strokeWidth: 5, strokeLinecap: 'round' }} />
      <path d="M128 98 C116 90 102 92 94 100 M128 98 C138 86 154 86 162 94 M128 98 C126 84 132 74 142 70 M128 98 C118 102 110 112 108 122 M128 98 C142 100 150 110 152 120" style={{ fill: 'none', stroke: mix(85), strokeWidth: 6, strokeLinecap: 'round' }} />
      <path d="M0 176 Q100 164 200 176 T400 176 V225 H0Z" style={{ fill: mix(68) }} />
      <path d="M0 200 Q100 190 200 200 T400 200 V225 H0Z" style={{ fill: mix(85) }} />
    </>
  ),
  nature: (mix) => (
    <>
      <circle cx="96" cy="64" r="24" style={{ fill: 'var(--sun)', opacity: 0.8 }} />
      <path d="M0 225 V150 L84 82 L150 136 L232 54 L318 130 L400 92 V225Z" style={{ fill: mix(38) }} />
      <path d="M232 54 L254 76 L240 72 L230 82 L218 68Z" style={{ fill: 'var(--surface)', opacity: 0.75 }} />
      <path d="M0 225 V176 L92 124 L172 170 L262 118 L400 172 V225Z" style={{ fill: mix(64) }} />
      <path d="M0 225 V204 Q120 184 220 200 T400 196 V225Z" style={{ fill: mix(86) }} />
    </>
  ),
  culture: (mix) => (
    <>
      <circle cx="318" cy="60" r="22" style={{ fill: 'var(--sun)', opacity: 0.75 }} />
      <path d="M0 190 Q200 152 400 190 V225 H0Z" style={{ fill: mix(48) }} />
      <g style={{ fill: mix(80) }}>
        <rect x="160" y="112" width="80" height="74" rx="2" />
        <path d="M152 116 L200 84 L248 116Z" />
        <rect x="186" y="62" width="28" height="40" />
        <path d="M182 64 L200 46 L218 64Z" />
        <rect x="197" y="30" width="6" height="18" />
        <rect x="191" y="35" width="18" height="5" />
      </g>
      <path d="M188 186 V158 a12 12 0 0 1 24 0 V186Z" style={{ fill: 'var(--surface)', opacity: 0.7 }} />
      <circle cx="200" cy="78" r="6" style={{ fill: 'var(--surface)', opacity: 0.7 }} />
      <path d="M0 210 Q200 192 400 210 V225 H0Z" style={{ fill: mix(90) }} />
    </>
  ),
  city: (mix) => (
    <>
      <circle cx="80" cy="58" r="22" style={{ fill: 'var(--sun)', opacity: 0.75 }} />
      <g style={{ fill: mix(40) }}>
        <rect x="20" y="110" width="44" height="115" />
        <rect x="70" y="80" width="36" height="145" />
        <rect x="236" y="96" width="40" height="129" />
        <rect x="330" y="70" width="44" height="155" />
      </g>
      <g style={{ fill: mix(72) }}>
        <rect x="112" y="122" width="52" height="103" />
        <rect x="170" y="56" width="40" height="169" />
        <path d="M190 30 L196 56 H184Z" />
        <rect x="282" y="132" width="46" height="93" />
      </g>
      <path d="M0 212 H400 V225 H0Z" style={{ fill: mix(90) }} />
    </>
  ),
  farm: (mix) => (
    <>
      <circle cx="300" cy="62" r="26" style={{ fill: 'var(--sun)', opacity: 0.85 }} />
      <path d="M0 120 Q120 92 220 110 T400 100 V225 H0Z" style={{ fill: mix(30) }} />
      <path d="M0 146 Q120 118 220 136 T400 126 V225 H0Z" style={{ fill: mix(46) }} />
      <path d="M0 172 Q120 144 220 162 T400 152 V225 H0Z" style={{ fill: mix(62) }} />
      <path d="M0 198 Q120 172 220 188 T400 178 V225 H0Z" style={{ fill: mix(78) }} />
      <path d="M0 225 V214 Q200 198 400 206 V225Z" style={{ fill: mix(92) }} />
    </>
  ),
};

/** A theme's landscape, filling its box (decoration). */
export function ThemeLandscape({ theme, className, children }: { theme: DestinationTheme; className?: string; children?: ReactNode }) {
  const mix: Mix = (p) => `color-mix(in srgb, ${THEME_COLOR[theme]} ${p}%, var(--surface))`;
  return (
    <div className={cn('relative size-full overflow-hidden', className)} style={{ background: `linear-gradient(180deg, ${mix(14)} 0%, ${mix(5)} 100%)` }} aria-hidden>
      <svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full">
        {SCENES[theme](mix)}
      </svg>
      {children}
    </div>
  );
}

/** The large illustration of a destination without photos: a theme landscape and the category's symbol. */
export function DestinationIllustration({ category, className }: { category: DestinationCategory; className?: string }) {
  const theme = CATEGORY_THEME[category];
  const Icon = CATEGORY_ICONS[category];
  return (
    <ThemeLandscape theme={theme} className={className}>
      <span
        className="absolute left-3 top-3 grid size-9 place-items-center rounded-full text-white shadow-md ring-2 ring-white/70"
        style={{ background: THEME_COLOR[theme] }}
      >
        <Icon className="size-[18px]" />
      </span>
    </ThemeLandscape>
  );
}

/** Width of the small copy the server keeps of a picture. */
const thumbWidth = (p: { width: number; height: number }) => Math.round(p.width * Math.min(1, PHOTO_THUMB_PX / Math.max(p.width, p.height)));

/**
 * A destination's picture: its cover photo (small copy, or the large one on wide or sharp screens) or its theme's
 * landscape. Where it is used the category is named beside it or on it, so the landscape carries no symbol of its own.
 */
export function DestinationImage({
  cover,
  category,
  alt,
  sizes = '(min-width: 1280px) 360px, (min-width: 640px) 50vw, 100vw',
  className,
  eager,
}: {
  cover: Pick<PhotoDTO, 'url' | 'thumbUrl' | 'width' | 'height'> | null;
  category: DestinationCategory;
  alt: string;
  sizes?: string;
  className?: string;
  eager?: boolean;
}) {
  if (!cover) return <ThemeLandscape theme={CATEGORY_THEME[category]} className={className} />;
  return (
    <img
      src={assetUrl(cover.thumbUrl)}
      srcSet={`${assetUrl(cover.thumbUrl)} ${thumbWidth(cover)}w, ${assetUrl(cover.url)} ${cover.width}w`}
      sizes={sizes}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={cn('size-full bg-subtle object-cover', className)}
    />
  );
}
