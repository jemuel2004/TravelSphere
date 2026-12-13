import {
  BedDouble,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  DatabaseZap,
  FileChartColumn,
  History,
  Layers,
  LayoutDashboard,
  Map,
  MapPinned,
  MessageSquarePlus,
  Plane,
  Settings,
  Star,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@shared/constants';
import { can, type Permission } from '@shared/permissions';

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** The permission that opens the module (shared/permissions.ts). The API enforces the same permissions. */
  permission: Permission;
  /** A count of waiting work shown beside the module. */
  badge?: 'suggestions' | 'assessments';
}

/**
 * Admin Panel modules, each opened by one permission – the menu, the route guards (app/router.tsx) and the API all
 * follow the same table, which Users → Roles & permissions shows to administrators.
 */
export const ADMIN_NAV: { section: string; items: AdminNavItem[] }[] = [
  { section: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true, permission: 'panel.access' }] },
  {
    section: 'Destinations',
    items: [
      { to: '/admin/destinations', label: 'Destinations', icon: MapPinned, permission: 'destinations.edit' },
      { to: '/admin/assessments', label: 'Assessments', icon: ClipboardCheck, permission: 'assessments.record', badge: 'assessments' },
      { to: '/admin/facilities', label: 'Facilities', icon: Plane, permission: 'facilities.edit' },
      { to: '/admin/places', label: 'Places to stay & eat', icon: BedDouble, permission: 'places.edit' },
    ],
  },
  {
    section: 'Community',
    items: [
      { to: '/admin/suggestions', label: 'Suggestions', icon: MessageSquarePlus, permission: 'suggestions.review', badge: 'suggestions' },
      { to: '/admin/reviews', label: 'Visitor reviews', icon: Star, permission: 'reviews.moderate' },
    ],
  },
  {
    section: 'Content',
    items: [
      { to: '/admin/guides', label: 'Guides & advisories', icon: BookOpen, permission: 'articles.edit' },
      { to: '/admin/events', label: 'Festivals & events', icon: CalendarDays, permission: 'events.edit' },
    ],
  },
  {
    section: 'Data',
    items: [
      { to: '/admin/import', label: 'Import data', icon: DatabaseZap, permission: 'panel.access' },
      { to: '/admin/layers', label: 'Map layers', icon: Layers, permission: 'layers.edit' },
    ],
  },
  {
    section: 'Insights',
    items: [
      { to: '/admin/map', label: 'Map & analysis', icon: Map, permission: 'panel.access' },
      { to: '/admin/reports', label: 'Statistics & reports', icon: FileChartColumn, permission: 'reports.view' },
    ],
  },
  {
    section: 'System',
    items: [
      { to: '/admin/users', label: 'Users & roles', icon: Users, permission: 'users.manage' },
      { to: '/admin/audit', label: 'Audit log', icon: History, permission: 'audit.view' },
      { to: '/admin/settings', label: 'Settings', icon: Settings, permission: 'panel.access' },
    ],
  },
];

export const canOpen = (role: Role | null | undefined, item: Pick<AdminNavItem, 'permission'>): boolean => can(role, item.permission);
