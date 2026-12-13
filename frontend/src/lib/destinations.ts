import {
  Banknote,
  BedDouble,
  Binoculars,
  Building2,
  Bus,
  Church,
  Coffee,
  Cross,
  Droplets,
  Fish,
  Flashlight,
  Hotel,
  House,
  Info,
  Landmark,
  Mountain,
  Palette,
  Plane,
  Shield,
  Ship,
  Sandwich,
  Sprout,
  Tent,
  TreePalm,
  Trees,
  Umbrella,
  Utensils,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import type { AccessComponents } from '@shared/accessibility';
import {
  CATEGORY_THEME,
  MONTHS,
  type AccessGrade,
  type DestinationCategory,
  type DestinationTheme,
  type PlaceGroup,
  type PlaceKind,
  type FacilityKind,
} from '@shared/constants';

/** The symbol of each category – the same one is drawn inside its map marker (components/map/glyphs.ts). */
export const CATEGORY_ICONS: Record<DestinationCategory, LucideIcon> = {
  beach: Umbrella,
  island: TreePalm,
  dive_site: Fish,
  mountain: Mountain,
  waterfall: Droplets,
  lake_river: Waves,
  cave: Flashlight,
  nature_park: Trees,
  viewpoint: Binoculars,
  heritage: Landmark,
  church: Church,
  museum: Palette,
  city_landmark: Building2,
  agri_eco: Sprout,
};

export const FACILITY_ICONS: Record<FacilityKind, LucideIcon> = {
  airport: Plane,
  seaport: Ship,
  terminal: Bus,
  hospital: Cross,
  police: Shield,
  tourist_center: Info,
};

/** Colour of each kind of facility on the map (CSS variables, so they follow light and dark mode). */
export const FACILITY_COLOR: Record<FacilityKind, string> = {
  airport: 'var(--facility-air)',
  seaport: 'var(--facility-sea)',
  terminal: 'var(--facility-land)',
  hospital: 'var(--facility-health)',
  police: 'var(--facility-safety)',
  tourist_center: 'var(--facility-info)',
};

export const PLACE_ICONS: Record<PlaceKind, LucideIcon> = {
  hotel: Hotel,
  resort: TreePalm,
  guest_house: House,
  hostel: BedDouble,
  apartment: Building2,
  camp_site: Tent,
  restaurant: Utensils,
  cafe: Coffee,
  fast_food: Sandwich,
  bank: Landmark,
  atm: Banknote,
};

export const PLACE_GROUP_ICONS: Record<PlaceGroup, LucideIcon> = { stay: BedDouble, food: Utensils, money: Banknote };

/** Colour of each group of places on the map (CSS variables, so they follow light and dark mode). */
export const PLACE_GROUP_COLOR: Record<PlaceGroup, string> = { stay: 'var(--place-stay)', food: 'var(--place-food)', money: 'var(--place-money)' };

/** Colour of each theme (CSS variables, so they follow light and dark mode). */
export const THEME_COLOR: Record<DestinationTheme, string> = {
  coast: 'var(--theme-coast)',
  nature: 'var(--theme-nature)',
  culture: 'var(--theme-culture)',
  city: 'var(--theme-city)',
  farm: 'var(--theme-farm)',
};
export const themeColor = (category: DestinationCategory): string => THEME_COLOR[CATEGORY_THEME[category]];

export const GRADE_COLOR: Record<AccessGrade | 'none', string> = {
  A: 'var(--grade-a)',
  B: 'var(--grade-b)',
  C: 'var(--grade-c)',
  D: 'var(--grade-d)',
  E: 'var(--grade-e)',
  none: 'var(--grade-none)',
};
export const gradeColor = (grade: AccessGrade | null | undefined): string => GRADE_COLOR[grade ?? 'none'];
/** Text drawn on a grade colour (white on the dark steps, near-black on the light ones). */
export const gradeInk = (grade: AccessGrade | null | undefined): string => `var(--grade-${(grade ?? 'none').toLowerCase()}-ink)`;

/** "Free", "₱50", or null when no fee is on record. */
export function feeText(fee: number | null | undefined): string | null {
  if (fee == null) return null;
  return fee === 0 ? 'Free' : `₱${fee.toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
}

/**
 * Months as compact ranges, wrapping over the new year: [12, 1, 2, 3] → "Dec–Mar", [3, 4, 9] → "Mar–Apr, Sep".
 * Every month → "All year"; none → null.
 */
export function monthRanges(months: readonly number[]): string | null {
  const set = new Set(months.filter((m) => m >= 1 && m <= 12));
  if (set.size === 0) return null;
  if (set.size === 12) return 'All year';
  const next = (m: number) => (m % 12) + 1;
  const prev = (m: number) => ((m + 10) % 12) + 1;
  // A range starts at a month whose previous month is not included, so a season across December stays whole.
  const starts = [...set].filter((m) => !set.has(prev(m))).sort((a, b) => a - b);
  return starts
    .map((s) => {
      let e = s;
      while (set.has(next(e))) e = next(e);
      return s === e ? MONTHS[s - 1] : `${MONTHS[s - 1]}–${MONTHS[e - 1]}`;
    })
    .join(', ');
}

/** "4.6" with one decimal, or null. */
export const ratingText = (avg: number | null | undefined): string | null => (avg == null ? null : avg.toFixed(1));

/** The part of an accessibility score measured on the map (gateways and hospitals) – the base an assessment adds to. */
export const networkComponents = (c: AccessComponents): AccessComponents => ({ gateways: c.gateways, health: c.health });
