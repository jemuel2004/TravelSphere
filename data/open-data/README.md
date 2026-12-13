# Open data used by TravelSphere

Every file here comes from a published open-data source. `npm run db:seed` loads the files into a new database with
the same importer that Admin Panel → **Import data** uses, so you can reload or update one at any time (see
[Loading the files](#loading-the-files)). `npm run data:build` rebuilds them from their sources
(`scripts/data/build-open-data.mts`).

| File | Rows | Contents | Loaded as |
| --- | ---: | --- | --- |
| `ph-destinations.csv` | 403 | Tourist destinations: 84 chosen for TravelSphere and 319 notable places from Wikidata, with descriptions and photos | Destinations (published) |
| `ph-airports.csv` | 46 | Airports with scheduled passenger flights, with IATA codes | Facilities |
| `ph-facilities-osm.csv.gz` | 6,644 | Passenger seaports and ferry terminals (813), bus and jeepney terminals (1,487), hospitals (2,006), police stations (2,152), tourist offices (186) | Facilities |
| `ph-places.csv.gz` | 61,989 | Places to stay (hotels, resorts, inns, hostels, apartments, camp sites), to eat (restaurants, cafés, fast food) and to get cash (banks, ATMs) | Places |
| `ph-provinces.geojson` | 87 | Province boundaries (2020), Metro Manila as its four districts | Map layer *Provinces of the Philippines* |
| `ph-municipalities.geojson` | 1,647 | City and municipality boundaries, each with its province | Map layer *Cities and municipalities of the Philippines* |

Each row keeps its source's identifier (`sourceRef`, such as an OpenStreetMap `node/123` or a Wikidata `Q977422`),
so importing a newer file updates the same records instead of adding duplicates.

## Sources and licences

### OpenStreetMap: facilities and places

- **Files:** `ph-facilities-osm.csv.gz`, `ph-places.csv.gz`.
- **Source:** the Humanitarian OpenStreetMap Team's exports for the Philippines (points of interest, health facilities,
  sea ports) on the [Humanitarian Data Exchange](https://data.humdata.org/organization/hot).
- **Licence:** © OpenStreetMap contributors, [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
  These files are a derived database under the ODbL: if you publish a changed version of them, publish it under the
  ODbL too. The website shows "© OpenStreetMap contributors" wherever it shows these places.
- **Changes made:** only named features; areas reduced to a point inside them; facility kinds from the OSM tags
  (`amenity=police`, `amenity=bus_station`, `amenity=ferry_terminal`, passenger harbours, `amenity=hospital`, and
  `tourism=information` points named as tourist offices); province and city or municipality added from the boundaries
  below.

### OurAirports: airports

- **File:** `ph-airports.csv`.
- **Source:** [OurAirports](https://ourairports.com/data/): the airports in the Philippines with scheduled passenger
  service (the importer's *OurAirports* preset keeps only those).
- **Licence:** public domain.

### geoBoundaries: provinces, cities and municipalities

- **Files:** `ph-provinces.geojson` (gbOpen PHL ADM2), `ph-municipalities.geojson` (gbOpen PHL ADM3), simplified
  geometry.
- **Origin:** 2020 boundaries from NAMRIA and the Philippine Statistics Authority, distributed by OCHA Philippines.
- **Licence:** [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). Credit: "NAMRIA / PSA via OCHA
  Philippines and geoBoundaries". Each layer's **Source** field carries this credit, and the map shows it.
- **Changes made:** coordinates rounded to 5 decimal places (about 1 m). Each municipality's province is the one most
  of its area lies in; towns of the former Maguindanao are assigned to Maguindanao del Norte or del Sur (RA 11550), and
  Manila's districts are joined as *Manila*.
- **Reference:** Runfola, D. et al. (2020). geoBoundaries: A global database of political administrative boundaries.
  *PLoS ONE* 15(4): e0231866.

### Destinations: TravelSphere, Wikidata, Wikipedia and Wikimedia Commons

- **File:** `ph-destinations.csv`.
- **The 84 chosen destinations** (`scripts/data/curated-destinations.ts`) were written for TravelSphere: summary,
  description, category, activities, best months, typical fees. Their position, Wikidata item and photo come from
  Wikidata when Wikipedia has an article about the place. Fees and seasons are typical values and they change:
  tourism officers should confirm them in Admin Panel → Destinations.
- **The other 319** are places in Wikidata of a tourism kind (beaches, waterfalls, caves, lakes, mountains, parks,
  islands, churches, museums, landmarks, heritage sites) that have an English Wikipedia article, appear in at least
  three Wikimedia projects (five for islands), and have a freely licensed photo.
  - Positions and kinds: [Wikidata](https://www.wikidata.org), [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
  - Summaries and descriptions: the opening of the place's English Wikipedia article,
    [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each row's `attribution` names the article and
    `sourceUrl` links to it; the destination page shows both. Changes made: pronunciation guides and other asides in
    brackets removed, shortened to whole sentences.
- **Photos:** [Wikimedia Commons](https://commons.wikimedia.org), only files under CC0, public domain, CC BY or
  CC BY-SA. Each row carries the author (`photoCredit`), the licence (`photoLicense`) and the file's page
  (`photoSourceUrl`), and the website shows them with the photo. `npm run db:seed` stores a copy of each photo
  (set `SEED_PHOTOS=false` to keep only the links).
  - Most are the picture Wikidata gives for the place. Where it has none, or one that does not suit a travel site (a
    nautical chart, a satellite image), the photo was chosen by hand: `scripts/data/photo-choices.ts`. A few places
    have no suitable free photo and show an illustration instead.

## Loading the files

- **New database:** `npm run db:setup` (or `npm run db:seed`) loads every file. A file that was loaded before is
  skipped, so the command is safe to run again.
- **From the website:** Admin Panel → **Import data**, choose the dataset and drop the file (`.csv`, `.csv.gz`,
  `.geojson`, `.zip` or `.xlsx`). The column names here match TravelSphere's fields, so the importer maps them by
  itself. Review the check, then import; an import can be undone from the import history.
- **From the command line:** `npm run db:import -- places data/open-data/ph-places.csv.gz` (run
  `npm run db:import` for every option).

## Rebuilding the files

```bash
npm run data:build                 # every file
npm run data:build -- places       # one step: boundaries | facilities | places | destinations
```

The script downloads the sources into `data/.cache/` (not committed; about 70 MB) and keeps the answers of the
Wikidata, Wikipedia and Commons APIs there, so a second run is fast. Delete a file in `data/.cache/` to fetch it again.
Requests carry a generic User-Agent and are spaced out to respect each service's limits.

## Services used while the system runs

These are not files in this folder:

- **Base maps:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL); satellite imagery
  © Esri and its partners; terrain © [OpenTopoMap](https://opentopomap.org) (CC BY-SA). The map shows each credit.
- **Place search:** [Nominatim](https://nominatim.org) on OpenStreetMap data (ODbL). The API sends the requests,
  identified by `GEOCODER_USER_AGENT`, and keeps to Nominatim's limit of one request per second.
- **Weather forecasts:** [Open-Meteo](https://open-meteo.com) (CC BY 4.0), requested by the API for a destination's
  position.
