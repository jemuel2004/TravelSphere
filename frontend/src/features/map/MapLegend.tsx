import {
  ACCESS_GRADE_LABELS,
  ACCESS_GRADES,
  DESTINATION_THEME_LABELS,
  DESTINATION_THEMES,
  FACILITY_KIND_LABELS,
  FACILITY_KINDS,
  type DestinationCategory,
  type DestinationTheme,
} from '@shared/constants';
import { GLYPHS } from '@/components/map/glyphs';
import type { MarkerColoring } from '@/components/map/markers';
import { THEME_COLOR, gradeColor, gradeInk } from '@/lib/destinations';
import { useTheme } from '@/lib/theme';
import { breakLabels, rampIndex, sequentialRamp } from './overlays';

/** A category that stands for each theme in the legend. */
const THEME_SAMPLE: Record<DestinationTheme, DestinationCategory> = {
  coast: 'beach',
  nature: 'waterfall',
  culture: 'heritage',
  city: 'city_landmark',
  farm: 'agri_eco',
};

/** The same marker as on the map (components/map/markers.ts): a category symbol, or a grade letter. The glyphs are static SVG from glyphs.ts. */
function Marker({
  color,
  category = 'viewpoint',
  letter,
  ink,
  state,
  flag,
}: {
  color: string;
  category?: DestinationCategory;
  letter?: string;
  ink?: string;
  state?: string;
  flag?: 'favorite' | 'pwd';
}) {
  const flagHtml = flag ? `<span class="dest-flag is-${flag}">${flag === 'favorite' ? GLYPHS.heart : GLYPHS.accessibility}</span>` : '';
  const inner = letter ? `<span class="dest-grade">${letter}</span>` : GLYPHS[category];
  return (
    <span className="grid w-[34px] shrink-0 place-items-center" aria-hidden>
      <span className={`dest-marker ${state ?? ''}`} style={{ '--pin': color, '--pin-ink': ink ?? '#fff' } as React.CSSProperties} dangerouslySetInnerHTML={{ __html: inner + flagHtml }} />
    </span>
  );
}

function Row({ symbol, label, hint }: { symbol: React.ReactNode; label: React.ReactNode; hint?: string }) {
  return (
    <li className="flex items-center gap-3 text-ink-2">
      {symbol}
      <span>
        {label}
        {hint && <span className="block text-[12px] text-ink-3">{hint}</span>}
      </span>
    </li>
  );
}

export function MapLegend({
  coloring,
  thematic,
  showUnpublished,
}: {
  coloring: MarkerColoring;
  thematic?: { title: string; breaks: number[]; digits: number } | null;
  /** Staff who manage destinations see unpublished ones on the Admin Panel map. */
  showUnpublished?: boolean;
}) {
  useTheme(); // re-render the ramp when the theme changes
  const ramp = sequentialRamp();
  return (
    <div className="space-y-5 text-[13px]">
      <section>
        <h3 className="mb-2 font-semibold text-ink">{coloring === 'theme' ? 'Kind of place' : 'Accessibility grade'}</h3>
        <ul className="space-y-2">
          {coloring === 'theme'
            ? DESTINATION_THEMES.map((t) => <Row key={t} symbol={<Marker color={THEME_COLOR[t]} category={THEME_SAMPLE[t]} />} label={DESTINATION_THEME_LABELS[t]} />)
            : [
                ...ACCESS_GRADES.map((g) => <Row key={g} symbol={<Marker color={gradeColor(g)} letter={g} ink={gradeInk(g)} />} label={`${g} – ${ACCESS_GRADE_LABELS[g]}`} />),
                <Row key="none" symbol={<Marker color={gradeColor(null)} letter="?" ink={gradeInk(null)} />} label="Not graded yet" />,
                <Row
                  key="provisional"
                  symbol={<Marker color={gradeColor('B')} letter="B" ink={gradeInk('B')} state="is-provisional" />}
                  label="Provisional grade"
                  hint="Estimated from the transport network; not yet checked on site."
                />,
              ]}
        </ul>
        <p className="mt-2 text-[12px] text-ink-3">
          {coloring === 'theme'
            ? 'The symbol inside a marker shows the type of place – a beach umbrella, a waterfall, a church …'
            : 'One green, from vivid (A – easiest to reach and to enjoy) to faint (E – remote); every marker shows its letter.'}
        </p>
      </section>

      <section>
        <h3 className="mb-2 font-semibold text-ink">Markers</h3>
        <ul className="space-y-2">
          <Row symbol={<Marker color={THEME_COLOR.coast} category="beach" flag="pwd" />} label="Features for persons with disability" />
          <Row symbol={<Marker color={THEME_COLOR.coast} category="beach" flag="favorite" />} label="One of your saved places" />
          {showUnpublished && (
            <Row symbol={<Marker color={THEME_COLOR.coast} category="beach" state="is-unpublished" />} label="Not published" hint="Only staff see it. Faded, dotted ring." />
          )}
          <Row
            symbol={
              <span className="grid w-[34px] shrink-0 place-items-center" aria-hidden>
                <span className="dest-cluster" style={{ width: 28, height: 28, fontSize: 12 }}>
                  8
                </span>
              </span>
            }
            label="A group of destinations"
            hint="Tap it to zoom in and list them."
          />
        </ul>
      </section>

      <section>
        <h3 className="mb-2 font-semibold text-ink">Facilities</h3>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {FACILITY_KINDS.map((k) => (
            <Row
              key={k}
              symbol={
                <span className="grid w-[34px] shrink-0 place-items-center" aria-hidden>
                  <span className="facility-pin" data-kind={k} dangerouslySetInnerHTML={{ __html: GLYPHS[k] }} />
                </span>
              }
              label={FACILITY_KIND_LABELS[k]}
            />
          ))}
        </ul>
      </section>

      {thematic && thematic.breaks.length > 0 && (
        <section>
          <h3 className="mb-1.5 font-semibold text-ink">{thematic.title}</h3>
          <ul className="space-y-1">
            {breakLabels(thematic.breaks, thematic.digits).map((label, i) => (
              <li key={label} className="flex items-center gap-2 text-ink-2">
                <span aria-hidden className="h-3 w-5 rounded-[3px]" style={{ background: ramp[rampIndex(i, thematic.breaks.length)] }} />
                <span className="tabular">{label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
