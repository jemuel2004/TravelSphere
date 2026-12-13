/**
 * Photos chosen by eye, by the name of the destination.
 *
 * The data build otherwise takes the picture Wikidata gives for a place. That is missing for some of the country's
 * best-known places, and for others it is a nautical chart, a satellite image or a picture that does not belong on a
 * travel site. Each entry names a freely licensed file on Wikimedia Commons (without "File:"); `null` means that
 * nothing suitable was found, so the website draws its illustration instead.
 *
 * After a change here: npm run data:build -- destinations
 */
export const PHOTO_CHOICES: Record<string, string | null> = {
  // ── Places Wikidata has no picture of ──────────────────────────────────────
  'Anawangin Cove': 'Boats of Anawangin 2.jpg',
  Anilao: 'Anilao.jpg',
  'Bacuit Bay and the Big Lagoon': 'El Nido Palawan Big Lagoon.jpg',
  'Basco Lighthouse (Naidi Hills)': 'BascoLighthouse2.jpg',
  'Batad Rice Terraces': 'Batad rice terraces in Ifugao.jpg',
  'Biliran (volcano)': 'Biliran Bridge.jpg',
  Binondo: 'Binondo Church, Manila District.jpg',
  'Bohol Bee Farm': 'Store at Bohol bee farm - butikk.jpg',
  'Buscalan Village': 'BUSCALAN RICE TERRACES.jpg',
  'Calle Crisologo, Vigan': 'Calle Crisologo, Vigan City - Vigan2184.jpg',
  'Cambugahay Falls': 'Cambugahay Falls at Siguijor.jpg',
  'Caramoan Islands': 'View of Caramoan Group of Islands, Camarines Sur, Philippines.jpg',
  'Donsol Whale Shark Interaction': 'Donsol - panoramio.jpg',
  'Guisi Lighthouse': 'Guisi Point Lighthouse and ruins (Nueva Valencia, Guimaras; 01-25-2023).jpg',
  'Immaculate Conception Parish Church (Santa Maria)': 'Immaculate Concepcion Parish Church interior - Santa Maria, Bulacan - 1.jpg',
  'La Trinidad Strawberry Farm': 'Strawberry Farm (3), La Trinidad, Benguet, March 2023.jpg',
  'MacArthur Landing Memorial': 'Statues at Leyte Landing site.JPG',
  'Moalboal Sardine Run': 'Sardine run over seafloor in Moalboal 02.jpg',
  'Osmeña Peak': 'Landscape view of Osmeña Peak.jpg',
  'Philippine Eagle Center': 'Philippine Eagle at the Philippine Eagle Center 001.jpg',
  'Philippine Tarsier Sanctuary': 'Philippine tarsier (Carlito syrichta fraterculus) Bohol.jpg',
  'Port Barton': 'Port Barton, Boats, Palawan, Philippines.jpg',
  'Sabang Beach, Baler': 'Sabang Beach, Baler, Aurora, April 2023.jpg',
  'Sagada Hanging Coffins': 'The sagada hangging coffin.jpg',
  'Samal Island': 'Samal beach 1.jpg',
  'San Juan Surf Beach': 'Surfing Capital of the Northern Philippines.jpg',
  'Saud Beach': 'Saud Beach - panoramio.jpg',
  'Sohoton Natural Bridge': 'Sohoton Natural Bridge 2.JPG',
  'Sugba Lagoon': 'SUGBA LAGOON (MAY 2019).jpg',
  'Sumaguing Cave': 'Sumaguing Cave 2018.jpg',
  'Taal Heritage Town': 'Ylagan - De la Rosa Ancestral House.jpg',
  'Tagaytay Ridge': 'Taal Lake, volcano island view Maharlika West (Tagaytay, Cavite; 05-07-2023).jpg',
  'White Beach, Puerto Galera': 'PH - Puerto Galera - White Beach - from sea 2.jpg',

  // ── Places Wikidata shows as a chart or from space, or in a way that does not invite a visit ──
  'Avilon Zoo': 'Wiki avilon.jpg',
  'Babuyan Claro Volcano': 'Smith Volcano 1.jpg',
  'Corregidor Island': 'Mile-Long Barracks, Corregidor.JPG',
  'Cuyo Island': 'Fort Cuyo.jpg',
  'Dumaran Island': "Pantalan 'y ang Dumaran - panoramio.jpg",
  'Lake Lanao': 'Lake Lanao Marawi City.jpg',
  Mactan: 'Mactan-beach.jpg',
  'Mount Makiling': 'Mount Makiling in Los Banos.jpg',
  'Mount Malindang': 'Ozamiz City, Mount Malindang view from Panguil Bay (Misamis Occidental; 01-24-2024).jpg',
  'Pacijan Island': 'Lake Danao in Camotes Island.jpg',
  'Poro Island': 'Sunrise - Tudela, Poro Island, Camotes (4555124280).jpg',
  Sicogon: 'Twilight Sicogon Beach (53221862211).jpg',

  // ── No suitable free photo yet ─────────────────────────────────────────────
  'Alabat Island': null,
  'Bud Dajo': null,
  'Caballo Island': null,
  'Dalupiri Island (Cagayan)': null,
  'Fuga Island': null,
  'Jolo Cathedral': null,
  'Mavulis Island': null,
  'Mount Bintuod': null,
  'Mount Makaturing': null,
  'Mount Ragang': null,
  'Ponson Island': null,
  'Siayan Island': null,
  Tulang: null,
};
