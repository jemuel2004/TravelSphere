import { useState } from 'react';
import { Accessibility, ArrowRight, ClipboardList, Map as MapIcon, Radar, Timer } from 'lucide-react';
import {
  ACCESS_COMPONENT_INFO,
  ACCESS_COMPONENTS,
  ACCESS_GRADE_MIN,
  DISTANCE_DECAY,
  TRAVEL_SPEEDS,
  accessNotes,
  computeAccess,
  type AccessInputs,
} from '@shared/accessibility';
import {
  ACCESS_GRADE_HINTS,
  ACCESS_GRADE_LABELS,
  ACCESS_GRADES,
  EFFORT_LABELS,
  EFFORT_LEVELS,
  PWD_FEATURE_LABELS,
  PWD_FEATURES,
  ROAD_ACCESS,
  ROAD_ACCESS_LABELS,
  SITE_FACILITIES,
  SITE_FACILITY_LABELS,
  TRAVEL_MODE_LABELS,
  TRAVEL_MODES,
  type EffortLevel,
  type PwdFeature,
  type RoadAccess,
  type SiteFacility,
} from '@shared/constants';
import { formatDistance } from '@shared/geo';
import { AccessBreakdown } from '@/components/domain/AccessBreakdown';
import { GradeBadge } from '@/components/domain/Badges';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox, ChipGroup, Field, Select } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';

const GRADE_RANGE = (g: (typeof ACCESS_GRADES)[number]) => {
  const i = ACCESS_GRADES.indexOf(g);
  const max = i === 0 ? 100 : ACCESS_GRADE_MIN[ACCESS_GRADES[i - 1]!] - 1;
  return `${ACCESS_GRADE_MIN[g]}–${max}`;
};

function Slider({ label, value, onChange, max, id }: { label: string; value: number; onChange: (v: number) => void; max: number; id: string }) {
  return (
    <div>
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular text-ink-2">{formatDistance(value * 1000)}</span>
      </label>
      <input id={id} type="range" min={0} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1.5 w-full accent-[var(--accent)]" />
    </div>
  );
}

/** Try the formula: move the distances and tick what the site offers – the score updates as you go. */
function Calculator() {
  const [airportKm, setAirportKm] = useState(35);
  const [portKm, setPortKm] = useState(8);
  const [hospitalKm, setHospitalKm] = useState(12);
  const [assessed, setAssessed] = useState(true);
  const [roadAccess, setRoadAccess] = useState<RoadAccess>('gravel');
  const [effort, setEffort] = useState<EffortLevel>('moderate');
  const [minutes, setMinutes] = useState(20);
  const [publicTransport, setPublicTransport] = useState(true);
  const [facilities, setFacilities] = useState<SiteFacility[]>(['parking', 'restrooms', 'food', 'mobile_signal']);
  const [pwdFeatures, setPwdFeatures] = useState<PwdFeature[]>(['rest_areas']);

  const input: AccessInputs = {
    airportM: airportKm * 1000,
    portM: portKm * 1000,
    hospitalM: hospitalKm * 1000,
    assessment: assessed ? { roadAccess, effort, lastMileMinutes: minutes, publicTransport, facilities, pwdFeatures } : null,
  };
  const result = computeAccess(input);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-6">
        <section className="space-y-4">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
            <Radar className="size-4 text-ink-3" aria-hidden /> Facility network
          </h3>
          <Slider id="calc-airport" label="Nearest airport" value={airportKm} onChange={setAirportKm} max={250} />
          <Slider id="calc-port" label="Nearest seaport or bus terminal" value={portKm} onChange={setPortKm} max={80} />
          <Slider id="calc-hospital" label="Nearest hospital" value={hospitalKm} onChange={setHospitalKm} max={80} />
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <ClipboardList className="size-4 text-ink-3" aria-hidden /> On-site assessment
            </h3>
            <Checkbox label="An assessor has visited" checked={assessed} onChange={(e) => setAssessed(e.target.checked)} />
          </div>
          <fieldset disabled={!assessed} className="space-y-4 disabled:opacity-50">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Way to the site" htmlFor="calc-road">
                <Select id="calc-road" value={roadAccess} onChange={(e) => setRoadAccess(e.target.value as RoadAccess)}>
                  {ROAD_ACCESS.map((r) => (
                    <option key={r} value={r}>
                      {ROAD_ACCESS_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Physical effort" htmlFor="calc-effort">
                <Select id="calc-effort" value={effort} onChange={(e) => setEffort(e.target.value as EffortLevel)}>
                  {EFFORT_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {EFFORT_LABELS[l]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid items-end gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="calc-minutes" className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-medium text-ink">Transfer from the jump-off point</span>
                  <span className="tabular text-ink-2">{minutes} min</span>
                </label>
                <input
                  id="calc-minutes"
                  type="range"
                  min={0}
                  max={180}
                  step={5}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[var(--accent)]"
                />
              </div>
              <Checkbox label="Public transport reaches it" checked={publicTransport} onChange={(e) => setPublicTransport(e.target.checked)} />
            </div>
            <div>
              <p className="mb-2 text-[13px] font-medium text-ink">Visitor facilities</p>
              <ChipGroup<SiteFacility>
                label="Visitor facilities"
                size="sm"
                value={facilities}
                onChange={setFacilities}
                options={SITE_FACILITIES.map((f) => ({ value: f, label: SITE_FACILITY_LABELS[f] }))}
              />
            </div>
            <div>
              <p className="mb-2 text-[13px] font-medium text-ink">For persons with disability, seniors and families</p>
              <ChipGroup<PwdFeature>
                label="Features for persons with disability, seniors and families"
                size="sm"
                value={pwdFeatures}
                onChange={setPwdFeatures}
                options={PWD_FEATURES.map((f) => ({ value: f, label: PWD_FEATURE_LABELS[f] }))}
              />
            </div>
          </fieldset>
        </section>
      </div>

      <div className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-xl border border-line bg-subtle/60 p-5" aria-live="polite">
          <AccessBreakdown score={result.score} grade={result.grade} provisional={result.provisional} components={result.components} notes={accessNotes(input)} compact />
        </div>
      </div>
    </div>
  );
}

/**
 * Public Portal → Accessibility: how the accessibility index is computed (the same code as the API), with a
 * calculator to try it, the travel-time model behind the map's reach tool, and the limits of the method.
 */
export default function AccessibilityPage() {
  return (
    <Page>
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.06em] text-accent-ink">
            <Accessibility className="size-4" aria-hidden /> Accessibility index
          </span>
        }
        title="How accessibility is rated"
        description="Every destination gets a score from 0 to 100 and a grade from A to E: how easy it is to reach, how much effort it takes on site, and how well it serves visitors with disabilities, seniors and families."
        actions={
          <>
            <LinkButton to="/map?color=grade" icon={<MapIcon />}>
              See the grades on the map
            </LinkButton>
            <LinkButton to="/destinations?sort=access" variant="primary" iconRight={<ArrowRight />}>
              Most accessible places
            </LinkButton>
          </>
        }
      />

      <div className="space-y-6">
        <Card reveal title="The five grades">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {ACCESS_GRADES.map((g, i) => (
              <Reveal as="li" key={g} delay={i * 60} className="rounded-lg border border-line p-3.5">
                <div className="flex items-center gap-2.5">
                  <GradeBadge grade={g} size="lg" />
                  <div>
                    <p className="text-[13.5px] font-semibold text-ink">{ACCESS_GRADE_LABELS[g]}</p>
                    <p className="tabular text-[12px] text-ink-3">Score {GRADE_RANGE(g)}</p>
                  </div>
                </div>
                <p className="mt-2 text-[12.5px] leading-snug text-ink-2">{ACCESS_GRADE_HINTS[g]}</p>
              </Reveal>
            ))}
          </ul>
        </Card>

        <Card reveal title="What goes into the score" description="The weighted mean of six components, each from 0 to 100. Components that are not known yet are left out.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-[12px] uppercase tracking-wide text-ink-3">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Component
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Weight
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Source
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    How it is scored
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ACCESS_COMPONENTS.map((key) => {
                  const info = ACCESS_COMPONENT_INFO[key];
                  return (
                    <tr key={key} className="align-top">
                      <th scope="row" className="py-3 pr-3 font-semibold text-ink">
                        {info.label}
                      </th>
                      <td className="tabular py-3 pr-3 text-ink">{Math.round(info.weight * 100)}%</td>
                      <td className="py-3 pr-3 text-ink-2">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          {info.source === 'network' ? <Radar className="size-3.5" aria-hidden /> : <ClipboardList className="size-3.5" aria-hidden />}
                          {info.source === 'network' ? 'Facility network' : 'On-site assessment'}
                        </span>
                      </td>
                      <td className="py-3 leading-relaxed text-ink-2">{info.description}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-4 rounded-lg bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning-ink">
            <strong>Provisional scores.</strong> Until an assessor visits, only the facility network is known and the grade is marked provisional (a dashed
            outline). Roads, effort and facilities can lift or lower it considerably.
          </p>
        </Card>

        <Card reveal title="Try it" description="Move the distances and change what the site offers – the score is computed with the same code the website uses.">
          <Calculator />
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card reveal title="Travel time estimates" description="Used for “Getting there”, the trip planner and the map's “What can I reach?” tool.">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[12px] uppercase tracking-wide text-ink-3">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Travelling by
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Average speed
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Waiting
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {TRAVEL_MODES.map((m) => (
                  <tr key={m}>
                    <th scope="row" className="py-2 pr-3 font-medium text-ink">
                      {TRAVEL_MODE_LABELS[m]}
                    </th>
                    <td className="tabular py-2 pr-3 text-ink-2">{TRAVEL_SPEEDS[m].kmh} km/h</td>
                    <td className="tabular py-2 text-ink-2">{TRAVEL_SPEEDS[m].overheadMin ? `${TRAVEL_SPEEDS[m].overheadMin} min` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 flex gap-2 text-[12.5px] leading-relaxed text-ink-3">
              <Timer className="mt-px size-3.5 shrink-0" aria-hidden />
              Straight-line distances are stretched by a detour factor ({TRAVEL_SPEEDS.car.detour}× on roads) for winding roads. Estimates leave out traffic,
              ferry schedules and weather – treat them as a first guide.
            </p>
          </Card>

          <Card reveal title="Distances that count">
            <ul className="space-y-3 text-[13.5px] text-ink-2">
              <li>
                <strong className="text-ink">Airport:</strong> full marks within {formatDistance(DISTANCE_DECAY.airport.full)}, none beyond{' '}
                {formatDistance(DISTANCE_DECAY.airport.none)}.
              </li>
              <li>
                <strong className="text-ink">Seaport or bus terminal:</strong> full marks within {formatDistance(DISTANCE_DECAY.port.full)}, none beyond{' '}
                {formatDistance(DISTANCE_DECAY.port.none)}.
              </li>
              <li>
                <strong className="text-ink">Hospital:</strong> full marks within {formatDistance(DISTANCE_DECAY.hospital.full)}, none beyond{' '}
                {formatDistance(DISTANCE_DECAY.hospital.none)}.
              </li>
            </ul>
            <h3 className="mb-1.5 mt-5 text-[13.5px] font-semibold text-ink">Limits of the method</h3>
            <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink-2">
              <li>Distances are measured as the crow flies, not along roads or sea lanes.</li>
              <li>The facility network lists active airports, ports, terminals and hospitals that staff keep up to date.</li>
              <li>Assessments describe the site on the day of the visit; typhoons and repairs change things quickly.</li>
              <li>The grade helps you compare places – it does not replace asking the local tourism office.</li>
            </ul>
          </Card>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-accent-line/60 bg-accent-soft/50 p-5">
          <div className="max-w-xl">
            <h2 className="text-[16px] font-semibold text-ink">Seen something we should know?</h2>
            <p className="mt-1 text-[13.5px] text-ink-2">
              A new ramp, a washed-out road, a closed restroom – tell us and an assessor will check it on the next visit.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton to="/destinations?pwd=true">Places with PWD features</LinkButton>
            <LinkButton to="/suggest?kind=accessibility" variant="primary">
              Share accessibility information
            </LinkButton>
          </div>
        </div>
      </div>
    </Page>
  );
}
