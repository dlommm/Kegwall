import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { DisplayPage } from './routes/DisplayPage';
import { DisplayPairingGate } from './components/DisplayPairingGate';

// Guest and display clients only load their own routes. The admin downloads its shell
// separately, with the heavier admin pages split further inside AdminApp.
const AdminApp = lazy(() => import('./routes/admin/AdminApp'));

// Kegwall V2 (M1): every public surface is its own chunk too, so a TV downloads only the
// wall's code and CSS, and a phone only the menu's. `/display` (the pairing screen) stays
// in the entry chunk: it is tiny and is the first thing an unpaired screen shows.
const WallPage = lazy(() => import('./routes/WallPage').then((m) => ({ default: m.WallPage })));
const MenuPage = lazy(() => import('./routes/MenuPage').then((m) => ({ default: m.MenuPage })));
const FaceRegistrationPage = lazy(() => import('./routes/FaceRegistrationPage'));
const AllInOnePage = lazy(() => import('./routes/AllInOnePage'));
const TabletPage = lazy(() => import('./routes/TabletPage').then((m) => ({ default: m.TabletPage })));
const BoardPage = lazy(() => import('./routes/BoardPage').then((m) => ({ default: m.BoardPage })));

function AdminFallback() {
  return (
    <main className="grid min-h-svh place-items-center bg-stone-100 text-stone-800 dark:bg-stone-950 dark:text-stone-200"
      data-testid="admin-app-loading">
      <p role="status">Loading admin…</p>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      {/* Public chunks are small and usually cached, so their fallback is an empty frame
          rather than a "Loading…" flash on a TV. */}
      <Route path="/wall/:slug" element={<DisplayPairingGate><Suspense fallback={null}><WallPage /></Suspense></DisplayPairingGate>} />
      <Route path="/menu" element={<DisplayPairingGate><Suspense fallback={null}><MenuPage /></Suspense></DisplayPairingGate>} />
      <Route path="/enroll" element={<Suspense fallback={null}><FaceRegistrationPage /></Suspense>} />
      <Route path="/kiosk/:slug" element={<DisplayPairingGate allInOne><Suspense fallback={null}><AllInOnePage /></Suspense></DisplayPairingGate>} />
      <Route path="/tablet/:slug" element={<DisplayPairingGate><Suspense fallback={null}><TabletPage /></Suspense></DisplayPairingGate>} />
      <Route path="/board" element={<DisplayPairingGate><Suspense fallback={null}><BoardPage /></Suspense></DisplayPairingGate>} />
      {/* /display is the pairing entry itself — never gated. */}
      <Route path="/display" element={<DisplayPage />} />

      <Route
        path="/admin/*"
        element={(
          <Suspense fallback={<AdminFallback />}>
            <AdminApp />
          </Suspense>
        )}
      />

      <Route path="*" element={<Navigate to="/menu" replace />} />
    </Routes>
  );
}
