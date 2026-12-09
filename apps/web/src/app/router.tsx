import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { AuthPage } from '../features/auth/AuthPage';
import { HomePage } from '../features/home/HomePage';
import { IntroGate } from '../features/intro/IntroGate';
import { PrivacyPage, TermsPage } from '../features/legal/LegalPage';
import { AppLayout, RequireAuth } from './AppLayout';
import { useI18n } from '../i18n/I18nContext';

// Three.js (~600 KB) chỉ tải khi vào trận.
const PlayPage = lazy(() =>
  import('../features/play/PlayPage').then((m) => ({ default: m.PlayPage })),
);
const PvpPage = lazy(() => import('../features/pvp/PvpPage').then((m) => ({ default: m.PvpPage })));

function PlayFallback() {
  const { t } = useI18n();
  return <p className="screen-msg">{t('play.loadingChunk')}</p>;
}

export const router = createBrowserRouter([
  // Trang pháp lý công khai, mở thẳng không qua intro (link từ màn đăng nhập, email…).
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/terms', element: <TermsPage /> },
  {
    element: <IntroGate />,
    children: [
      { path: '/login', element: <AuthPage /> },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/play',
            element: (
              <Suspense fallback={<PlayFallback />}>
                <PlayPage />
              </Suspense>
            ),
          },
          {
            path: '/pvp',
            element: (
              <Suspense fallback={<PlayFallback />}>
                <PvpPage />
              </Suspense>
            ),
          },
          {
            element: <AppLayout />,
            // Các màn menu tải theo route (lazy của data router): Topbar giữ nguyên, trang mới hiện khi chunk về.
            children: [
              { index: true, element: <HomePage /> },
              {
                path: '/shop',
                lazy: () =>
                  import('../features/shop/ShopPage').then((m) => ({ Component: m.ShopPage })),
              },
              {
                path: '/collection',
                lazy: () =>
                  import('../features/collection/CollectionPage').then((m) => ({
                    Component: m.CollectionPage,
                  })),
              },
              {
                path: '/squad',
                lazy: () =>
                  import('../features/squad/SquadPage').then((m) => ({ Component: m.SquadPage })),
              },
              {
                path: '/history',
                lazy: () =>
                  import('../features/history/HistoryPage').then((m) => ({
                    Component: m.HistoryPage,
                  })),
              },
              {
                path: '/upgrade',
                lazy: () =>
                  import('../features/upgrade/UpgradePage').then((m) => ({
                    Component: m.UpgradePage,
                  })),
              },
              {
                path: '/admin',
                lazy: () =>
                  import('../features/admin/AdminPage').then((m) => ({ Component: m.AdminPage })),
              },
              {
                path: '/account',
                lazy: () =>
                  import('../features/account/AccountPage').then((m) => ({
                    Component: m.AccountPage,
                  })),
              },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
