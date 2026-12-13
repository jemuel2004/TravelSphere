/**
 * Role-based access control – the single source of truth for who may do what in TravelSphere.
 *
 * Every capability is a named permission, and every role has a fixed set of them (ROLE_PERMISSIONS):
 *  - the API enforces them (requirePermission / can) – hiding a button is never the only protection;
 *  - the Admin Panel shows only the modules and actions a role may use;
 *  - Admin Panel → Users → Roles & permissions displays this very table, so what people read is what is enforced.
 */
import { ROLES, type ContentType, type Role } from './constants.js';

export const PERMISSION_GROUPS = {
  participation: 'Taking part',
  workspace: 'Admin Panel',
  content: 'Destinations and content',
  assessment: 'Accessibility assessment',
  community: 'Community',
  administration: 'Administration',
} as const;
export type PermissionGroup = keyof typeof PERMISSION_GROUPS;

export const PERMISSIONS = {
  // Taking part – every account
  'trips.plan': { group: 'participation', label: 'Save favourite places and plan trips' },
  'reviews.write': { group: 'participation', label: 'Rate and review destinations, including how accessible they are' },
  'suggestions.submit': { group: 'participation', label: 'Suggest new places, corrections, closures and hazards' },
  // Admin Panel – staff
  'panel.access': { group: 'workspace', label: 'Open the Admin Panel and its map' },
  'reports.view': { group: 'workspace', label: 'Staff dashboard, statistics and printable reports' },
  // Destinations and content – staff prepare drafts; an administrator decides what becomes public
  'destinations.edit': { group: 'content', label: 'Prepare destination profiles and their photos' },
  'articles.edit': { group: 'content', label: 'Prepare travel guides and advisories' },
  'events.edit': { group: 'content', label: 'Prepare festivals and events' },
  'layers.edit': { group: 'content', label: 'Import and edit map layers' },
  'content.publish': { group: 'content', label: 'Publish and unpublish content, and change published content' },
  'content.delete': { group: 'content', label: 'Delete destinations, guides, events and map layers' },
  // Accessibility assessment
  'assessments.record': { group: 'assessment', label: 'Record on-site accessibility assessments' },
  'facilities.edit': { group: 'assessment', label: 'Maintain airports, ports, terminals, hospitals and other facilities' },
  'places.edit': { group: 'content', label: 'Maintain places to stay, eat and get cash near destinations' },
  // Community
  'suggestions.review': { group: 'community', label: 'Review suggestions from the community and answer them' },
  'reviews.moderate': { group: 'community', label: 'Hide or restore visitor reviews' },
  // Administration
  'users.manage': { group: 'administration', label: 'Add staff, change roles, deactivate accounts and reset passwords' },
  'audit.view': { group: 'administration', label: 'Read the audit log of every change' },
  'settings.manage': { group: 'administration', label: 'System status and settings' },
} as const satisfies Record<string, { group: PermissionGroup; label: string }>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const TAKING_PART: readonly Permission[] = ['trips.plan', 'reviews.write', 'suggestions.submit'];
/** What every staff role shares: the Admin Panel and its reports. */
const STAFF: readonly Permission[] = [...TAKING_PART, 'panel.access', 'reports.view'];

/** The permissions of each role. Administrators have all of them. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  traveler: TAKING_PART,
  assessor: [...STAFF, 'assessments.record', 'facilities.edit', 'suggestions.review'],
  officer: [...STAFF, 'destinations.edit', 'articles.edit', 'events.edit', 'places.edit', 'suggestions.review', 'reviews.moderate'],
  admin: ALL_PERMISSIONS,
};

const GRANTED = new Map(ROLES.map((role) => [role, new Set<Permission>(ROLE_PERMISSIONS[role])]));

/** Whether a role has a permission. Visitors (no role) have none. */
export function can(role: Role | null | undefined, permission: Permission): boolean {
  return !!role && (GRANTED.get(role)?.has(permission) ?? false);
}

/** Staff open the Admin Panel; travelers stay on the public site. */
export const isStaff = (role: Role | null | undefined): boolean => can(role, 'panel.access');
export const STAFF_ROLES: readonly Role[] = ROLES.filter(isStaff);

/** The permission that lets a role prepare (create and edit drafts of) each content type. */
export const CONTENT_EDIT_PERMISSION: Record<ContentType, Permission> = {
  destinations: 'destinations.edit',
  articles: 'articles.edit',
  events: 'events.edit',
  layers: 'layers.edit',
};
export const canEditContent = (role: Role | null | undefined, type: ContentType): boolean => can(role, CONTENT_EDIT_PERMISSION[type]);
/** Only administrators decide what becomes public (publish / unpublish, and changes to published content). */
export const canPublish = (role: Role | null | undefined): boolean => can(role, 'content.publish');

/** What a person gains and loses when their role changes – shown before an administrator confirms. */
export function roleChange(from: Role, to: Role): { gains: Permission[]; loses: Permission[] } {
  return {
    gains: ALL_PERMISSIONS.filter((p) => can(to, p) && !can(from, p)),
    loses: ALL_PERMISSIONS.filter((p) => can(from, p) && !can(to, p)),
  };
}
