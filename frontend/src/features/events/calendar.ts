import type { EventDetail } from '@shared/types';
import { todayIso } from '@/lib/format';

/** "2027-01-15" → "20270115" (an all-day date in iCalendar and Google Calendar links). */
const compact = (iso: string) => iso.replaceAll('-', '');

/** The day after an ISO date – calendar end dates of all-day events are exclusive. */
function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Whether an event runs today (dates are whole days in the visitor's timezone). */
export function isHappening(e: { startsOn: string; endsOn: string }): boolean {
  const today = todayIso();
  return e.startsOn <= today && today <= e.endsOn;
}

export const hasEnded = (e: { endsOn: string }): boolean => e.endsOn < todayIso();

const escapeText = (v: string) => v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** iCalendar lines may be at most 75 octets; longer ones continue on the next line after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  for (const ch of line) {
    if (bytes.encode(current + ch).length > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = ch;
    } else current += ch;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** An .ics file with the event as an all-day entry – opens in Apple Calendar, Outlook and most phones. */
export function icsFile(e: EventDetail, url: string): Blob {
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TravelSphere//Festivals and events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:event-${e.id}@travelsphere`,
    `DTSTAMP:${now}`,
    `DTSTART;VALUE=DATE:${compact(e.startsOn)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(e.endsOn))}`,
    `SUMMARY:${escapeText(e.title)}`,
    `LOCATION:${escapeText(`${e.locationName}, ${e.province}`)}`,
    `GEO:${e.latitude};${e.longitude}`,
    `DESCRIPTION:${escapeText(`${e.summary}\n\n${url}`)}`,
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return new Blob([lines.map(fold).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
}

/** A link that opens Google Calendar with the event filled in. */
export function googleCalendarUrl(e: EventDetail, url: string): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${compact(e.startsOn)}/${compact(nextDay(e.endsOn))}`,
    details: `${e.summary}\n\n${url}`,
    location: `${e.locationName}, ${e.province}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Saves a file the browser has made (no server round trip). */
export function downloadBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
