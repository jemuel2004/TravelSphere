import { lazy, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router';
import type { Permission } from '@shared/permissions';
import { RouteError } from '@/features/misc/RouteError';
import { AdminLayout } from '@/layouts/AdminLayout';
import { AuthLayout } from '@/layouts/AuthLayout';
import { PublicLayout } from '@/layouts/PublicLayout';
import { RequireAuth, RequirePermission, RequireStaff } from '@/layouts/RequireAuth';
import { Root } from './Root';

const page = (loader: () => Promise<{ default: React.ComponentType }>) => lazy(loader);

// ── Public Portal ────────────────────────────────────────────────────────────
const HomePage = page(() => import('@/pages/public/HomePage'));
const AboutPage = page(() => import('@/pages/public/AboutPage'));
const PrivacyPage = page(() => import('@/pages/public/PrivacyPage'));
const StatisticsPage = page(() => import('@/pages/public/StatisticsPage'));
const MapPage = page(() => import('@/features/map/MapPage'));
const DestinationsPage = page(() => import('@/features/destinations/DestinationsPage'));
const DestinationDetailPage = page(() => import('@/features/destinations/DestinationDetailPage'));
const AccessibilityPage = page(() => import('@/features/accessibility/AccessibilityPage'));
const EventsPage = page(() => import('@/features/events/EventsPage'));
const EventDetailPage = page(() => import('@/features/events/EventDetailPage'));
const LearnPage = page(() => import('@/features/learn/LearnPage'));
const ArticlePage = page(() => import('@/features/learn/ArticlePage'));
const SharedTripPage = page(() => import('@/features/trips/SharedTripPage'));
const NotFoundPage = page(() => import('@/features/misc/NotFoundPage'));

// ── Account (signed-in people on the Public Portal) ───────────────────────────
const LoginPage = page(() => import('@/pages/account/LoginPage'));
const RegisterPage = page(() => import('@/pages/account/RegisterPage'));
const AccountSetupPage = page(() => import('@/pages/account/AccountSetupPage'));
const AccountPage = page(() => import('@/pages/account/AccountPage'));
const SavedPage = page(() => import('@/pages/account/SavedPage'));
const MySuggestionsPage = page(() => import('@/pages/account/MySuggestionsPage'));
const TripsPage = page(() => import('@/features/trips/TripsPage'));
const TripPlannerPage = page(() => import('@/features/trips/TripPlannerPage'));
const SuggestPage = page(() => import('@/features/suggestions/SuggestPage'));

// ── Admin Panel ──────────────────────────────────────────────────────────────
const DashboardPage = page(() => import('@/pages/admin/DashboardPage'));
const DestinationsAdminPage = page(() => import('@/pages/admin/DestinationsAdminPage'));
const DestinationFormPage = page(() => import('@/features/destinations/DestinationFormPage'));
const AssessmentsPage = page(() => import('@/pages/admin/AssessmentsPage'));
const FacilitiesPage = page(() => import('@/pages/admin/FacilitiesPage'));
const PlacesAdminPage = page(() => import('@/pages/admin/PlacesAdminPage'));
const ImportPage = page(() => import('@/pages/admin/ImportPage'));
const SuggestionsAdminPage = page(() => import('@/pages/admin/SuggestionsAdminPage'));
const ReviewsAdminPage = page(() => import('@/pages/admin/ReviewsAdminPage'));
const ArticlesAdminPage = page(() => import('@/pages/admin/ArticlesAdminPage'));
const ArticleFormPage = page(() => import('@/features/learn/ArticleFormPage'));
const EventsAdminPage = page(() => import('@/pages/admin/EventsAdminPage'));
const EventFormPage = page(() => import('@/features/events/EventFormPage'));
const LayersPage = page(() => import('@/pages/admin/LayersPage'));
const ReportsPage = page(() => import('@/pages/admin/ReportsPage'));
const UsersPage = page(() => import('@/pages/admin/UsersPage'));
const AuditPage = page(() => import('@/pages/admin/AuditPage'));
const SettingsPage = page(() => import('@/pages/admin/SettingsPage'));

const signedIn = (el: ReactNode) => <RequireAuth>{el}</RequireAuth>;
/** An Admin Panel page that needs a permission (the same one as its menu item; the API enforces it too). */
const only = (permission: Permission, el: ReactNode) => <RequirePermission permission={permission}>{el}</RequirePermission>;

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      // Signing in and creating an account: full-screen pages of the Public Portal.
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          // First sign-in with a temporary password: choose your own (and accept the privacy notice).
          { path: '/account/setup', element: signedIn(<AccountSetupPage />) },
        ],
      },

      // The Admin Panel – staff only, its own layout and navigation.
      {
        path: '/admin',
        element: (
          <RequireStaff>
            <AdminLayout />
          </RequireStaff>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'destinations', element: only('destinations.edit', <DestinationsAdminPage />) },
          { path: 'destinations/new', element: only('destinations.edit', <DestinationFormPage />) },
          // Destination pages are open to all staff (assessors record assessments there); editing needs the permission.
          { path: 'destinations/:ref', element: <DestinationDetailPage /> },
          { path: 'destinations/:id/edit', element: only('destinations.edit', <DestinationFormPage />) },
          { path: 'assessments', element: only('assessments.record', <AssessmentsPage />) },
          { path: 'facilities', element: only('facilities.edit', <FacilitiesPage />) },
          { path: 'places', element: only('places.edit', <PlacesAdminPage />) },
          { path: 'import', element: only('panel.access', <ImportPage />) },
          { path: 'suggestions', element: only('suggestions.review', <SuggestionsAdminPage />) },
          { path: 'reviews', element: only('reviews.moderate', <ReviewsAdminPage />) },
          { path: 'guides', element: only('articles.edit', <ArticlesAdminPage />) },
          { path: 'guides/new', element: only('articles.edit', <ArticleFormPage />) },
          { path: 'guides/:slug/edit', element: only('articles.edit', <ArticleFormPage />) },
          { path: 'events', element: only('events.edit', <EventsAdminPage />) },
          { path: 'events/new', element: only('events.edit', <EventFormPage />) },
          { path: 'events/:ref', element: only('events.edit', <EventDetailPage />) },
          { path: 'events/:id/edit', element: only('events.edit', <EventFormPage />) },
          { path: 'layers', element: only('layers.edit', <LayersPage />) },
          { path: 'map', element: <MapPage /> },
          { path: 'reports', element: only('reports.view', <ReportsPage />) },
          { path: 'users', element: only('users.manage', <UsersPage />) },
          { path: 'audit', element: only('audit.view', <AuditPage />) },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },

      // The Public Portal – published information for everyone.
      {
        path: '/',
        element: <PublicLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'map', element: <MapPage /> },
          { path: 'destinations', element: <DestinationsPage /> },
          { path: 'destinations/:ref', element: <DestinationDetailPage /> },
          { path: 'accessibility', element: <AccessibilityPage /> },
          { path: 'events', element: <EventsPage /> },
          { path: 'events/:ref', element: <EventDetailPage /> },
          { path: 'guides', element: <LearnPage /> },
          { path: 'guides/:slug', element: <ArticlePage /> },
          { path: 'statistics', element: <StatisticsPage /> },
          { path: 't/:shareId', element: <SharedTripPage /> },
          { path: 'about', element: <AboutPage /> },
          { path: 'privacy', element: <PrivacyPage /> },

          // Taking part (signed in): still the public site, never the Admin Panel.
          { path: 'trips', element: signedIn(<TripsPage />) },
          { path: 'trips/:id', element: signedIn(<TripPlannerPage />) },
          { path: 'suggest', element: signedIn(<SuggestPage />) },
          { path: 'account', element: signedIn(<AccountPage />) },
          { path: 'account/saved', element: signedIn(<SavedPage />) },
          { path: 'account/suggestions', element: signedIn(<MySuggestionsPage />) },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
