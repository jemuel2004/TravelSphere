/** SQL fragments for events, reviews and assessments – used by their own routes and inside destination details. */
import { DESTINATION_REF_JSON } from './destinations.js';

/** EventSummary columns; needs `events e LEFT JOIN destinations ed ON ed.id = e.destination_id AND ed.status = 'published'`. */
export const EVENT_SUMMARY_COLUMNS = `
  e.id, e.slug, e.title, e.category, e.summary, e.starts_on AS "startsOn", e.ends_on AS "endsOn",
  e.location_name AS "locationName", e.province, e.region_code AS "regionCode", e.latitude, e.longitude,
  CASE WHEN ed.id IS NULL THEN NULL ELSE ${DESTINATION_REF_JSON('ed')} END AS destination,
  e.status, e.published_at AS "publishedAt"`;
export const EVENT_FROM = `events e LEFT JOIN destinations ed ON ed.id = e.destination_id AND ed.status = 'published'`;

/** AssessmentDTO columns; needs `accessibility_assessments a LEFT JOIN users au ON au.id = a.assessed_by`. */
export const ASSESSMENT_COLUMNS = (showAssessor: boolean) => `
  a.id, a.destination_id AS "destinationId", a.assessed_on AS "assessedOn", a.road_access AS "roadAccess", a.effort,
  a.last_mile_minutes AS "lastMileMinutes", a.public_transport AS "publicTransport", a.facilities,
  a.pwd_features AS "pwdFeatures", a.closed_months AS "closedMonths", a.seasonal_notes AS "seasonalNotes", a.notes,
  ${showAssessor ? `CASE WHEN au.id IS NULL THEN NULL ELSE json_build_object('id', au.id, 'fullName', au.full_name) END` : 'NULL::json'} AS "assessedBy",
  a.created_at AS "createdAt"`;
export const ASSESSMENT_FROM = 'accessibility_assessments a LEFT JOIN users au ON au.id = a.assessed_by';

/** Review rows; needs `reviews r JOIN users ru ON ru.id = r.user_id`. Author names are shortened by shortName(). */
export const REVIEW_COLUMNS = (viewerId: number | null) => `
  r.id, r.destination_id AS "destinationId", ru.id AS "authorId", ru.full_name AS "authorName",
  ru.email LIKE '%@deleted.invalid' AS "authorDeleted", r.rating, r.access_rating AS "accessRating", r.body,
  r.visited_on AS "visitedOn", r.is_hidden AS "isHidden", ${viewerId ? `r.user_id = ${Math.trunc(viewerId)}` : 'false'} AS "isMine",
  r.created_at AS "createdAt", r.updated_at AS "updatedAt"`;
export const REVIEW_FROM = 'reviews r JOIN users ru ON ru.id = r.user_id';

/** "Maria Clara Santos" → "Maria S." – reviews show who wrote them without a full name. */
export function shortName(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  if (words.length < 2) return words[0] ?? 'Traveler';
  return `${words[0]} ${words[words.length - 1]!.charAt(0).toUpperCase()}.`;
}

export interface ReviewRow {
  id: number;
  destinationId: number;
  authorId: number;
  authorName: string;
  authorDeleted: boolean;
  rating: number;
  accessRating: number | null;
  body: string;
  visitedOn: string | null;
  isHidden: boolean;
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
}

/** ReviewDTO from a row: the public see a short name, moderators the full one. */
export function toReview({ authorId, authorName, authorDeleted, ...r }: ReviewRow, fullNames = false) {
  return {
    ...r,
    author: authorDeleted ? null : { id: authorId, fullName: fullNames ? authorName : shortName(authorName) },
  };
}
