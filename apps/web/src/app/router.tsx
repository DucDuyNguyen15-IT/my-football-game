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
const PvpPage = lazy(() =>
  import('../features/pvp/PvpPage').then((m) => ({ default: m.PvpPage })),
);

// Các màn menu tải theo route (lazy của data router): Topbar giữ nguyên, trang mới hiện khi chunk về.
const lazyPage = (load: () => Promise<{ [k: string]: unknown }>, name: string) => async () => ({
  Component: (await load())[name] as React.ComponentType,
});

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
            children: [
              { index: true, element: <HomePage /> },
              { path: '/shop', lazy: lazyPage(() => import('../features/shop/ShopPage'), 'ShopPage') },
              { path: '/collection', lazy: lazyPage(() => import('../features/collection/CollectionPage'), 'CollectionPage') },
              { path: '/squad', lazy: lazyPage(() => import('../features/squad/SquadPage'), 'SquadPage') },
              { path: '/upgrade', lazy: lazyPage(() => import('../features/upgrade/UpgradePage'), 'UpgradePage') },
              { path: '/admin', lazy: lazyPage(() => import('../features/admin/AdminPage'), 'AdminPage') },
              { path: '/account', lazy: lazyPage(() => import('../features/account/AccountPage'), 'AccountPage') },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
