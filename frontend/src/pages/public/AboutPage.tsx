import { ClipboardCheck, Landmark, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from '@shared/constants';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Page, PageHeader } from '@/components/ui/Layout';
import { useAuth } from '@/hooks/auth';

/** Who keeps TravelSphere running – the four kinds of accounts. */
const ROLE_ICONS: Record<Role, LucideIcon> = {
  traveler: UserRound,
  assessor: ClipboardCheck,
  officer: Landmark,
  admin: ShieldCheck,
};
const ROLE_ORDER: Role[] = ['traveler', 'officer', 'assessor', 'admin'];

/** Open data in TravelSphere and the credit each source asks for. */
const SOURCES: { what: string; source: string }[] = [
  {
    what: 'Destinations',
    source:
      'Places and positions from Wikidata (CC0); descriptions adapted from Wikipedia (CC BY-SA 4.0), credited on each page; 84 profiles written for TravelSphere. Kept up to date by the tourism officers, who confirm fees and seasons.',
  },
  { what: 'Photos', source: 'Wikimedia Commons, under free licences. Each photo is shown with its author, its licence and a link to the original.' },
  { what: 'Airports', source: 'OurAirports (public domain): airports with scheduled passenger flights.' },
  {
    what: 'Ports, terminals, hospitals, police stations, places to stay, eat and get cash',
    source: 'OpenStreetMap, through the Humanitarian OpenStreetMap Team’s exports (© OpenStreetMap contributors, ODbL).',
  },
  { what: 'Guides and festivals', source: 'Written for TravelSphere. Festival dates follow each festival’s usual rule; organisers sometimes move them.' },
  { what: 'Accessibility grades', source: 'Computed by TravelSphere from the distance to airports, seaports and hospitals and from on-site assessments.' },
  { what: 'Province, city and municipal boundaries', source: 'geoBoundaries gbOpen – NAMRIA / PSA via OCHA Philippines (CC BY 3.0 IGO).' },
  { what: 'Place search', source: 'OpenStreetMap Nominatim (© OpenStreetMap contributors, ODbL).' },
  { what: 'Weather forecasts', source: 'Open-Meteo.com (CC BY 4.0).' },
  { what: 'Base maps', source: '© OpenStreetMap contributors, Esri and OpenTopoMap.' },
];

export default function AboutPage() {
  const { user } = useAuth();
  return (
    <Page>
      <PageHeader
        title="About TravelSphere"
        description="A geographic information system for discovering Philippine tourism destinations, analysing them on the map and assessing how accessible they are."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card reveal title="Why TravelSphere?">
            <div className="space-y-3 text-[14.5px] leading-relaxed text-ink-2">
              <p>
                The Philippines has more than 7,600 islands, and many of its most beautiful places are far from an airport or a
                port. Travellers often only find out on the way how long the last stretch takes, whether there is a road, or
                whether a place can be visited with a wheelchair or with small children.
              </p>
              <p>
                TravelSphere brings that knowledge together on one map: destination profiles with the best months to visit,
                festivals and events, the airports, seaports, terminals and hospitals around them, places to stay and eat nearby, and
                an accessibility grade for every place. Tourism offices use the same map to see where visitors go, which places are hard to reach and where
                an assessment is due.
              </p>
            </div>
          </Card>

          <Card reveal title="How accessibility is graded">
            <p className="text-[14.5px] leading-relaxed text-ink-2">
              Each destination gets a score from 0 to 100 and a grade from A (easy to reach and to enjoy) to E (remote). The
              score combines the travel time to the nearest airport, seaport and hospital with what an assessor found on site:
              the road, the effort to reach the place, its facilities and its features for persons with disability. Until an
              assessor has visited, the grade is provisional and is shown with a dashed outline.
            </p>
            <div className="mt-4">
              <LinkButton to="/accessibility">The method in detail</LinkButton>
            </div>
          </Card>

          <Card reveal title="Who does what">
            <ul className="grid gap-4 sm:grid-cols-2">
              {ROLE_ORDER.map((role) => {
                const Icon = ROLE_ICONS[role];
                return (
                  <li key={role} className="flex gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                      <Icon className="size-[18px]" aria-hidden />
                    </span>
                    <span>
                      <span className="block text-[15px] font-semibold text-ink">{role === 'traveler' ? 'Travellers' : `${ROLE_LABELS[role]}s`}</span>
                      <span className="mt-0.5 block text-[13.5px] leading-relaxed text-ink-2">{ROLE_DESCRIPTIONS[role]}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-[13.5px] text-ink-3">Staff prepare drafts; only an administrator publishes what the public sees.</p>
          </Card>
        </div>

        <div className="space-y-6">
          <Card reveal title="Take part">
            <p className="text-[14px] text-ink-2">
              Anyone can browse this site. With a free account you can save places, plan and share trips, write reviews and tell
              us about a place we are missing or information that has changed.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {user ? (
                <LinkButton to="/suggest" variant="primary">
                  Suggest a place
                </LinkButton>
              ) : (
                <LinkButton to="/register" variant="primary">
                  Create a free account
                </LinkButton>
              )}
              <LinkButton to="/trips">Plan a trip</LinkButton>
            </div>
          </Card>
          <Card reveal title="Where the data comes from">
            <dl className="space-y-3 text-[13.5px]">
              {SOURCES.map((s) => (
                <div key={s.what}>
                  <dt className="font-medium text-ink">{s.what}</dt>
                  <dd className="text-ink-2">{s.source}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[12.5px] text-ink-3">
              Fees, opening hours and seasons change. Check with the site or the local tourism office before you travel.
            </p>
          </Card>
          <Card reveal title="Data & privacy">
            <p className="text-[14px] text-ink-2">
              TravelSphere follows the Data Privacy Act of 2012 (RA 10173). Read how we handle personal information, and how to
              correct or delete your account.
            </p>
            <div className="mt-4">
              <LinkButton to="/privacy">Privacy notice</LinkButton>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
