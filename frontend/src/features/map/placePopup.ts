import { PLACE_KIND_LABELS } from '@shared/constants';
import type { PlaceDTO } from '@shared/types';
import L from '@/components/map/leaflet';
import { api, errorMessage } from '@/services/api';

/** Builds an element with text content (names, addresses and links come from open data: never parsed as HTML). */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function content(place: PlaceDTO): HTMLElement {
  const root = el('div', 'place-popup');
  root.append(el('p', 'place-popup-kind', PLACE_KIND_LABELS[place.kind]), el('p', 'place-popup-name', place.name));
  const where = [place.address, [place.municipality, place.province].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  if (where) root.append(el('p', 'place-popup-line', where));
  const size = [place.rooms ? `${place.rooms} rooms` : '', place.beds ? `${place.beds} beds` : ''].filter(Boolean).join(' · ');
  if (size) root.append(el('p', 'place-popup-line', size));
  if (place.openingHours) root.append(el('p', 'place-popup-line', `Hours: ${place.openingHours}`));
  if (place.phone || place.website) {
    const contact = el('p', 'place-popup-line');
    if (place.phone) {
      const tel = el('a', '', place.phone);
      tel.href = `tel:${place.phone.replace(/[^\d+]/g, '')}`;
      contact.append(tel);
    }
    if (place.website && /^https?:\/\//i.test(place.website)) {
      if (place.phone) contact.append(' · ');
      const web = el('a', '', 'Website');
      web.href = place.website;
      web.target = '_blank';
      web.rel = 'noopener noreferrer nofollow';
      contact.append(web);
    }
    root.append(contact);
  }
  if (place.source === 'osm') root.append(el('p', 'place-popup-source', 'Data © OpenStreetMap contributors (ODbL)'));
  return root;
}

/** Shows a place's details in a popup on the map (loaded when tapped). */
export async function openPlacePopup(map: L.Map, id: number, at: [number, number]): Promise<void> {
  const popup = L.popup({ maxWidth: 280, className: 'place-popup-wrap', autoPanPadding: [40, 80] })
    .setLatLng(at)
    .setContent(el('p', 'place-popup-line', 'Loading…'))
    .openOn(map);
  try {
    const { place } = await api.get<{ place: PlaceDTO }>(`/api/places/${id}`);
    popup.setContent(content(place));
  } catch (err) {
    popup.setContent(el('p', 'place-popup-line', errorMessage(err)));
  }
}
