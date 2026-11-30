import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router';
import { LoginPage } from './LoginPage';
import { SetupPage } from './SetupPage';
import { WelcomePage } from './WelcomePage';
import { AdminLayout } from './AdminLayout';
import { TonightPage } from './TonightPage';
import { BeersPage } from './BeersPage';
import { TapsPage } from './TapsPage';
import { SuppliersPage } from './SuppliersPage';
import { KegsPage } from './KegsPage';
import { GamesPage } from './GamesPage';
import { PeoplePage } from './PeoplePage';
import { MonitorsPage } from './MonitorsPage';
import { UsersPage } from './UsersPage';
import { SettingsPage } from './SettingsPage';
import { PoursPage } from './PoursPage';
import { AutomationsPage } from './AutomationsPage';
import { NotificationsPage } from './NotificationsPage';
import { LogsPage } from './LogsPage';
import { PourersPage } from './PourersPage';
import { DisplaysPage } from './DisplaysPage';
import { DoctorPage } from './DoctorPage';
import { HomeAssistantPage } from './HomeAssistantPage';
// Styles only this route tree uses (split out of index.css in Kegwall V2 M1).
import './admin.css';
// Kegwall V2 shell and primitives, after admin.css so the new frame wins over old page rules.
import './shell.css';
// Kegwall V2 page vocabulary (M8), and the bridge that skins older page classes.
import './pages.css';
// Screens and the Wall Editor studio (M9).
import './screens.css';
import { PageTemplate } from './PageTemplate';
import { EmptyState, Skeleton } from './ui';

const WallsPage = lazy(() => import('./WallsPage').then(({ WallsPage }) => ({ default: WallsPage })));
const StatsPage = lazy(() => import('./StatsPage').then(({ StatsPage }) => ({ default: StatsPage })));
const PresencePage = lazy(() => import('./PresencePage').then(({ PresencePage }) => ({ default: PresencePage })));

function PageLoading() {
  return <div className="adm-route-loading" role="status" aria-label="Loading page"><Skeleton height={120} /></div>;
}

function AdminNotFound() {
  return (
    <PageTemplate title="Page not found">
      <EmptyState
        title="This admin page isn’t available."
        action={<Link to="/admin" className="adm-btn adm-btn--secondary">Go to Tonight</Link>}
      />
    </PageTemplate>
  );
}

export default function AdminApp() {
  return (
    <Routes>
      {/* /login and /setup sit OUTSIDE AdminLayout — they're the two pages a visitor with
          no session reaches, so they can't themselves live behind the auth-gated layout.
          See AdminLayout.tsx / adminApi.ts for the guard + redirect story that ties these
          three together. */}
      <Route path="login" element={<LoginPage />} />
      <Route path="setup" element={<SetupPage />} />
      {/* /welcome also sits outside AdminLayout: it's the chrome-free first-run wizard
          SetupPage hands off to. It DOES run authenticated (setup just set the session
          cookie) — adminApi's 401 redirect bounces logged-out visitors to login. */}
      <Route path="welcome" element={<WelcomePage />} />
      <Route element={<AdminLayout />}>
        <Route index element={<TonightPage />} />
        <Route path="beers" element={<BeersPage />} />
        <Route path="taps" element={<TapsPage />} />
        <Route path="kegs" element={<KegsPage />} />
        <Route path="suppliers" element={<SuppliersPage />} />
        <Route path="games" element={<GamesPage />} />
        <Route path="monitors" element={<MonitorsPage />} />
        <Route path="walls" element={<Suspense fallback={<PageLoading />}><WallsPage /></Suspense>} />
        <Route path="users" element={<UsersPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="stats" element={<Suspense fallback={<PageLoading />}><StatsPage /></Suspense>} />
        <Route path="pours" element={<PoursPage />} />
        <Route path="automations" element={<AutomationsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="logs" element={<LogsPage />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="pourers" element={<PourersPage />} />
        <Route path="displays" element={<DisplaysPage />} />
        <Route path="presence" element={<Suspense fallback={<PageLoading />}><PresencePage /></Suspense>} />
        <Route path="home-assistant" element={<HomeAssistantPage />} />
        <Route path="doctor" element={<DoctorPage />} />
        <Route path="*" element={<AdminNotFound />} />
      </Route>
    </Routes>
  );
}
