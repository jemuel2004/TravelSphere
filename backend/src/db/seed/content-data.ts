/**
 * Starter guides and festivals.
 *
 * Festival dates follow each festival's usual rule (e.g. "third Sunday of January"), so the seed always creates the
 * next occurrence. APPROXIMATE: organisers move dates – officers should confirm them each year in Admin Panel → Events.
 */
import type { ArticleCategory, EventCategory } from '../../../../shared/constants.js';

// ── Date rules ───────────────────────────────────────────────────────────────
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
/** The n-th given weekday (0 = Sunday) of a month; n = -1 for the last one. */
function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  if (n < 0) {
    const last = utc(year, month + 1, 0);
    return addDays(last, -((last.getUTCDay() - weekday + 7) % 7));
  }
  const first = utc(year, month, 1);
  return addDays(first, ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7);
}
/** Easter Sunday (Gregorian calendar, anonymous algorithm). */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month, day);
}

export interface SeedEvent {
  title: string;
  category: EventCategory;
  summary: string;
  description: string;
  locationName: string;
  province: string;
  latitude: number;
  longitude: number;
  /** Name of a starter destination the event is held at, if any. */
  destination?: string;
  /** First and last day in a given year. */
  dates: (year: number) => [Date, Date];
}

export const SEED_EVENTS: SeedEvent[] = [
  {
    title: 'Feast of the Black Nazarene',
    category: 'religious',
    summary: 'Millions of devotees join the Traslacion, the procession of the Black Nazarene through the streets of Quiapo.',
    description:
      'The feast on 9 January is one of the largest religious gatherings in the country. The procession lasts many hours and crowds are dense – roads around Quiapo are closed and public transport is diverted.',
    locationName: 'Quiapo Church, Manila',
    province: 'Metro Manila',
    latitude: 14.5987,
    longitude: 120.9838,
    dates: (y) => [utc(y, 1, 9), utc(y, 1, 9)],
  },
  {
    title: 'Sinulog Festival',
    category: 'festival',
    summary: 'Cebu’s grand festival for the Santo Niño, ending with a street-dance parade on the third Sunday of January.',
    description:
      'Nine days of novena masses, a fluvial procession and the Grand Parade, where contingents dance the Sinulog to drums and gongs. Book accommodation early – Cebu City fills up.',
    locationName: 'Basilica del Santo Niño and downtown Cebu City',
    province: 'Cebu',
    latitude: 10.2945,
    longitude: 123.902,
    destination: 'Basilica del Santo Niño',
    dates: (y) => {
      const parade = nthWeekday(y, 1, 0, 3);
      return [addDays(parade, -9), parade];
    },
  },
  {
    title: 'Ati-Atihan Festival',
    category: 'festival',
    summary: 'Kalibo’s week of street dancing and drumming in honour of the Santo Niño, with face-painted revellers.',
    description:
      'Often called the mother of Philippine festivals, the Ati-Atihan climaxes on the third Sunday of January. Visitors are welcome to join the dancing in the streets.',
    locationName: 'Kalibo town centre',
    province: 'Aklan',
    latitude: 11.707,
    longitude: 122.368,
    dates: (y) => {
      const sunday = nthWeekday(y, 1, 0, 3);
      return [addDays(sunday, -6), sunday];
    },
  },
  {
    title: 'Dinagyang Festival',
    category: 'festival',
    summary: 'Iloilo City’s competition of tribe groups performing elaborate dances on the fourth weekend of January.',
    description: 'The festival honours the Santo Niño with choreographed street performances, food stalls along the city’s streets and nightly events.',
    locationName: 'Iloilo City',
    province: 'Iloilo',
    latitude: 10.6969,
    longitude: 122.5644,
    dates: (y) => {
      const sunday = nthWeekday(y, 1, 0, 4);
      return [addDays(sunday, -2), sunday];
    },
  },
  {
    title: 'Panagbenga Flower Festival',
    category: 'festival',
    summary: 'Baguio’s month-long flower festival, with street dancing and a float parade covered in blooms.',
    description:
      'Panagbenga means “season of blooming”. The highlights are the street-dance and float parades and Session Road in Bloom, when the main road becomes a pedestrian market.',
    locationName: 'Burnham Park and Session Road, Baguio City',
    province: 'Benguet',
    latitude: 16.4123,
    longitude: 120.5937,
    destination: 'Burnham Park',
    dates: (y) => [utc(y, 2, 1), nthWeekday(y, 3, 0, 1)],
  },
  {
    title: 'Moriones Festival',
    category: 'religious',
    summary: 'During Holy Week, townsfolk of Marinduque dress as Roman soldiers in carved masks to retell the story of Longinus.',
    description:
      'The Moriones walk the streets of Boac, Gasan, Mogpog and other towns from Holy Monday to Easter Sunday, ending with the re-enactment of the capture of Longinus.',
    locationName: 'Boac and other towns of Marinduque',
    province: 'Marinduque',
    latitude: 13.447,
    longitude: 121.841,
    dates: (y) => {
      const sunday = easter(y);
      return [addDays(sunday, -6), sunday];
    },
  },
  {
    title: 'Pahiyas Festival',
    category: 'festival',
    summary: 'On 15 May, houses in Lucban are decorated with colourful kiping rice wafers, fruit and vegetables for San Isidro Labrador.',
    description: 'A harvest thanksgiving for the patron saint of farmers. Walk the decorated streets, try pancit habhab and Lucban longganisa, and buy kiping to take home.',
    locationName: 'Lucban, Quezon',
    province: 'Quezon',
    latitude: 14.1131,
    longitude: 121.5564,
    dates: (y) => [utc(y, 5, 15), utc(y, 5, 15)],
  },
  {
    title: 'Pintados-Kasadyaan Festival',
    category: 'cultural',
    summary: 'Tacloban’s festival of dancers painted to recall the tattooed warriors of old Leyte, held at the end of June.',
    description: 'Street dancing and a ritual dance competition celebrate the island’s heritage, followed by the Leyte founding anniversary celebrations.',
    locationName: 'Tacloban City',
    province: 'Leyte',
    latitude: 11.243,
    longitude: 125.004,
    dates: (y) => [utc(y, 6, 29), utc(y, 6, 29)],
  },
  {
    title: 'Kadayawan Festival',
    category: 'festival',
    summary: 'Davao City’s thanksgiving for nature’s bounty, with a floral float parade, street dancing and fruit stalls in August.',
    description: 'Kadayawan celebrates the city’s indigenous cultures and harvest of fruit and flowers. Expect crowds at the parades and heavy traffic in the city centre.',
    locationName: 'Davao City',
    province: 'Davao del Sur',
    latitude: 7.0731,
    longitude: 125.6128,
    dates: (y) => {
      const sunday = nthWeekday(y, 8, 0, 3);
      return [addDays(sunday, -6), sunday];
    },
  },
  {
    title: 'Peñafrancia Festival',
    category: 'religious',
    summary: 'Naga City’s devotion to Our Lady of Peñafrancia, ending with a fluvial procession on the Naga River in September.',
    description:
      'The image is carried from its shrine to the cathedral for nine days of novena, then returned by river on the eve of the feast, the third Sunday of September.',
    locationName: 'Naga City',
    province: 'Camarines Sur',
    latitude: 13.6218,
    longitude: 123.1948,
    dates: (y) => {
      const feast = nthWeekday(y, 9, 0, 3);
      return [addDays(feast, -9), feast];
    },
  },
  {
    title: 'MassKara Festival',
    category: 'festival',
    summary: 'Bacolod’s “city of smiles” festival of smiling masks, street dancing and night parties through October.',
    description: 'Born in the 1980s to lift spirits in hard times, MassKara is now a month of events, culminating in the street-dance competitions on the fourth weekend of October.',
    locationName: 'Bacolod City',
    province: 'Negros Occidental',
    latitude: 10.6765,
    longitude: 122.9509,
    dates: (y) => [utc(y, 10, 1), nthWeekday(y, 10, 0, 4)],
  },
  {
    title: 'Higantes Festival',
    category: 'cultural',
    summary: 'Giant papier-mâché figures parade through Angono, the art capital of the Philippines, for the feast of San Clemente.',
    description: 'The higantes – some several metres tall – are made by local artisans. Expect water to be splashed on the crowds during the fluvial procession.',
    locationName: 'Angono, Rizal',
    province: 'Rizal',
    latitude: 14.5266,
    longitude: 121.1536,
    dates: (y) => [utc(y, 11, 22), utc(y, 11, 23)],
  },
  {
    title: 'Giant Lantern Festival',
    category: 'festival',
    summary: 'Barangays of San Fernando compete with giant parol lanterns of thousands of lights, the Saturday before Christmas Eve.',
    description: 'The Ligligan Parul shows off kaleidoscopic lanterns that flash in rhythm to music. Lanterns stay on display in the city through the holidays.',
    locationName: 'City of San Fernando, Pampanga',
    province: 'Pampanga',
    latitude: 15.0286,
    longitude: 120.6898,
    dates: (y) => {
      const eve = utc(y, 12, 24);
      const saturday = addDays(eve, -(((eve.getUTCDay() - 6 + 7) % 7) || 7));
      return [saturday, saturday];
    },
  },
];

export interface SeedArticle {
  slug: string;
  title: string;
  category: ArticleCategory;
  summary: string;
  /** Name of a starter destination the guide is about, if any. */
  destination?: string;
  /** Name of the destination whose photo is the cover. */
  coverFrom: string;
  body: string;
}

export const SEED_ARTICLES: SeedArticle[] = [
  {
    slug: 'how-travelsphere-grades-accessibility',
    coverFrom: 'Puerto Princesa Underground River',
    title: 'How TravelSphere grades accessibility',
    category: 'guide',
    summary: 'What the A–E grades mean, where the numbers come from, and why some grades are marked provisional.',
    body: `Every destination in TravelSphere has an **accessibility score** from 0 to 100 and a grade from **A** (very accessible) to **E** (remote). The score answers a practical question: *how easy is it to get there, and to enjoy it once you arrive?*

## Six components

| Component | What it measures | Source |
| --- | --- | --- |
| Gateways | Distance to the nearest airport and seaport or bus terminal | Facility network |
| Emergency care | Distance to the nearest hospital | Facility network |
| Last-mile access | Road type, public transport and transfer time | On-site assessment |
| Physical effort | Stairs, slopes and trails on site | On-site assessment |
| Visitor facilities | Parking, restrooms, water, food, signal and more | On-site assessment |
| Universal design | Features for persons with disability, seniors and families | On-site assessment |

## Provisional grades

Until an assessor has visited a place, only the first two components are known. The grade is then marked **provisional**: it tells you how far the place is from gateways and hospitals, but not what the last kilometre looks like.

## Distances are straight lines

Distances are measured in a straight line and travel times are estimates. Mountain roads and boat crossings take longer – always check with local operators.

The full formula is on the [accessibility methodology](/accessibility) page.`,
  },
  {
    slug: 'travelling-with-a-disability-or-with-seniors',
    coverFrom: 'Rizal Park',
    title: 'Travelling with a disability or with seniors: a checklist',
    category: 'guide',
    summary: 'Questions to ask before you book, and how to use TravelSphere filters to find places that suit your group.',
    body: `Many Philippine destinations involve boats, stairs or rough paths, but plenty are comfortable for wheelchair users, seniors and young families. A little planning goes a long way.

## Use the filters

- In **Destinations** or on the **Map**, turn on *Features for persons with disability* to see places where assessors recorded ramps, accessible restrooms, handrails or other features.
- Filter by **grade A or B** for places close to airports and hospitals.
- Open a destination and read the **accessibility breakdown** and the assessor's notes.

## Ask before you book

1. Is there a ramp or lift at the entrance, and are paths paved?
2. Is there an accessible restroom?
3. For boat trips: how do passengers board – from a pier, or by wading?
4. How far is the nearest hospital, and is there a first-aid station on site?

## Know your rights

Under Philippine law, persons with disability and senior citizens are entitled to a **20% discount** and VAT exemption on many goods and services, including admission fees and transport. Bring your PWD or senior citizen ID.

## Help us improve

If you visit a place and find the information out of date, use **Suggest a change** on its page – an assessor will review it.`,
  },
  {
    slug: 'typhoon-season-and-travel-advisories',
    coverFrom: 'Cloud 9',
    title: 'Typhoon season and travel advisories',
    category: 'advisory',
    summary: 'When typhoons are most likely, how to read wind signals, and what to do when trips are cancelled.',
    body: `The Philippines sees around twenty tropical cyclones a year. They can come in any month, but are most frequent from **June to November**.

## Watch the official sources

- **PAGASA** issues tropical cyclone bulletins and **Tropical Cyclone Wind Signals** (TCWS) numbered 1 to 5 – the higher the number, the stronger the expected winds.
- The **Philippine Coast Guard** suspends sea trips when conditions are unsafe. Small boats are usually the first to be stopped.
- Local governments announce class and work suspensions and evacuations.

When a travel advisory is active, TravelSphere shows it as a banner on top of every page.

## Plan for delays

- Leave a spare day before international flights, especially when your trip involves a ferry or a small airport.
- Choose bookings you can change, and keep your phone charged and some cash at hand.
- Island-hopping tours, dives and mountain climbs are often cancelled on short notice – that is for your safety.

## Seasons on the map

Each destination lists its **best months**. Use the month filter on the map to see which places are at their best when you travel.`,
  },
  {
    slug: 'a-first-timers-food-trip-in-binondo',
    coverFrom: 'Binondo',
    title: 'A first-timer’s food trip in Binondo',
    category: 'food',
    summary: 'How to eat your way through Manila’s Chinatown in an afternoon – where to start, what to try and how to get there.',
    destination: 'Binondo',
    body: `Binondo, established in 1594, is often called the oldest Chinatown in the world. Its narrow streets are packed with family-run eateries that have fed Manileños for generations.

## Getting there

Take the LRT-1 to Carriedo or Doroteo Jose station and walk, or ride a jeepney to Plaza Lorenzo Ruiz in front of the Binondo Church.

## What to try

- **Dumplings** – steamed or pan-fried, often with a dipping sauce of soy and vinegar.
- **Hopia** – flaky pastries filled with mung bean or ube paste; buy a box as pasalubong.
- **Siopao and fried siopao** – fluffy buns filled with pork.
- **Lumpia** – fresh spring rolls, a light break between heavier dishes.
- **Fried noodles and congee** at the old-style restaurants on Ongpin Street.

## Tips

- Go on a weekday afternoon; weekends and Chinese New Year are very crowded.
- Share dishes so you can try more places, and bring small bills.
- End with a walk along **Escolta**, Manila's pre-war shopping street, a few minutes away.`,
  },
  {
    slug: 'island-hopping-in-el-nido',
    coverFrom: 'Bacuit Bay and the Big Lagoon',
    title: 'Island-hopping in El Nido: how the tours work',
    category: 'guide',
    summary: 'What to expect from El Nido’s island-hopping tours, the fees to budget for, and how to avoid the crowds.',
    destination: 'Bacuit Bay and the Big Lagoon',
    body: `El Nido's limestone islands are explored on day trips by outrigger boat. The municipality sets fixed routes, usually labelled **Tours A to D**, each visiting a group of lagoons, beaches and snorkelling spots in Bacuit Bay.

## Before you go

- Pay the **eco-tourism development fee** when you arrive; keep the receipt for the whole stay.
- Popular sites such as the **Big Lagoon** and **Small Lagoon** have daily visitor limits and timed slots. Tour operators book these for you – reserve a day ahead in the dry season.
- Bring reef-safe sunscreen, water shoes and a dry bag. Lunch is usually included.

## Getting around the lagoons

Some lagoons can only be entered by kayak or by swimming through a narrow gap in the rock. Life vests are provided, but the tours are not suitable for everyone – check the **accessibility notes** on the destination page.

## Weather

Tours run all year, but are often cancelled when the sea is rough, mostly from July to October. Plan a flexible day or two.

## Respect the bay

Do not stand on coral, feed fish or collect shells. Take all your rubbish back to town.`,
  },
  {
    slug: 'visiting-indigenous-communities-respectfully',
    coverFrom: 'Banaue Rice Terraces Viewpoint',
    title: 'Visiting indigenous communities respectfully',
    category: 'culture',
    summary: 'Simple ways to make your visit to the Cordillera villages, Mangyan settlements or T’boli lake towns welcome and fair.',
    body: `Many of the places in TravelSphere – the rice terraces of the Cordillera, the lakes of the T'boli, the islands of the Tagbanua – are ancestral lands. Visitors are guests.

## Before you arrive

- **Register** at the local tourism office and hire **local guides**. Guide fees support the community and guides know where visitors may and may not go.
- Read the community's visitor rules; some sites close for rituals or harvests.

## During the visit

- **Ask before photographing people**, especially elders and ceremonies.
- Stay on marked paths and terrace walls the guide shows you – terraces are working farms.
- Dress modestly in villages and keep noise down at sacred and burial sites.

## Spend locally

Stay in homestays, eat in local carinderias and buy crafts directly from the people who make them. Avoid giving money or sweets to children; support schools or community projects instead.

## Leave no trace

Carry out your rubbish – remote villages have little waste collection.`,
  },
];
