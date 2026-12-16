import React, { lazy, Suspense } from 'react';
import { getMiniApp } from './services/miniapp';
import { useConnected } from './context/ConnectedContext';
const ConnectedApp = lazy(() => import('./components/ConnectedApp'));
const ConnectedScreens = lazy(() => import('./screens/ConnectedScreens'));
const CaptureReviewScreen = lazy(() => import('./screens/CaptureScreens').then(m => ({ default: m.CaptureReviewScreen })));
import { experience } from './i18n/profitExperience';
import { BottomNav } from './components/BottomNav';
import { Button } from './components/ui';
import { AppProvider, useApp } from './context/AppContext';
import { ToastHost } from './components/ui';
import {
  ChooseStartScreen,
  CreateShopScreen,
  SetupCompleteScreen,
  WelcomeScreen,
} from './screens/OnboardingScreens';
import { HomeScreen } from './screens/HomeScreen';
import {
  PaymentMethodScreen,
  PosScreen,
  ReviewSaleScreen,
  SaleSuccessScreen,
  SalesHistoryScreen,
  TransactionDetailScreen,
} from './screens/SalesScreens';
import {
  AddProductScreen,
  ProductDetailScreen,
  ProductsScreen,
} from './screens/ProductScreens';
import { AddExpenseScreen, ExpenseHistoryScreen } from './screens/ExpenseScreens';
import {
  ProfitByProductScreen,
  ProfitCalcScreen,
  ReportsScreen,
} from './screens/ReportScreens';
import { TelegramPreviewScreen, TelegramScreen } from './screens/TelegramScreens';
import { SettingsScreen } from './screens/SettingsScreens';
import { InvoiceTemplateScreen } from './screens/InvoiceTemplateScreen';
import { MiniAppGate } from './components/MiniAppGate';
import { MiniAppSyncBar } from './components/MiniAppSyncBar';
import { useMiniAppChrome } from './hooks/useMiniAppChrome';
import { useVoicePrefill } from './hooks/useVoicePrefill';

export const ScreenRouter: React.FC = () => {
  const { screen, toasts, goBack, cart, cloudSync, repositoryMode, repositoryStatus, shop, navigate } = useApp();
  const connected = useConnected();
  const isMiniApp = Boolean(cloudSync) || repositoryMode;
  useVoicePrefill();
  useMiniAppChrome(screen, goBack, cart.length > 0 || (repositoryMode && repositoryStatus !== 'saved') || Boolean(cloudSync && cloudSync.status !== 'saved'));

  const renderScreen = () => {
    // Cloud shop: the old 4-tab screens, fed by server figures. Guardian review and the receipt
    // template keep their server-backed screens.
    // Capture to Entries review (opened from the bot's "Review entries" button). Cloud shops only.
    if (repositoryMode && connected && screen === 'capture-review') return <Suspense fallback={<p role="status" className="p-4">{experience(shop.language).loading}</p>}><CaptureReviewScreen /></Suspense>;
    if (repositoryMode && connected && ['actions', 'daily-review', 'invoice-template'].includes(screen)) return <Suspense fallback={<p role="status" className="p-4">{experience(shop.language).loading}</p>}><ConnectedScreens /></Suspense>;
    // Isolated repository fixtures have no owner-session read context. Keep those
    // fixtures from falling through to legacy financial calculations.
    if (repositoryMode && !connected && !['pos', 'review-sale', 'payment-method', 'sale-success', 'add-expense', 'expense-history'].includes(screen)) {
      const copy = experience(shop.language);
      return <><main className="flex-1 overflow-auto p-5 space-y-4">
        <h1 className="text-xl font-bold">{copy.unavailable}</h1><p>{copy.unavailableBody}</p>
        <Button onClick={() => navigate('pos')}>{copy.sell}</Button>
        <Button variant="secondary" onClick={() => navigate('add-expense')}>{copy.expenses}</Button>
      </main><BottomNav /></>;
    }
    switch (screen) {
      case 'invoice-template':
        return <InvoiceTemplateScreen />;
      case 'welcome':
        return <WelcomeScreen />;
      case 'create-shop':
        return <CreateShopScreen />;
      case 'choose-start':
        return <ChooseStartScreen />;
      case 'setup-complete':
        return <SetupCompleteScreen />;
      case 'home':
        return <HomeScreen />;
      case 'pos':
        return <PosScreen />;
      case 'review-sale':
        return <ReviewSaleScreen />;
      case 'payment-method':
        return <PaymentMethodScreen />;
      case 'sale-success':
        return <SaleSuccessScreen />;
      case 'sales-history':
        return <SalesHistoryScreen />;
      case 'transaction-detail':
        return <TransactionDetailScreen />;
      case 'products':
        return <ProductsScreen />;
      case 'add-product':
        return <AddProductScreen />;
      case 'product-detail':
        return <ProductDetailScreen />;
      case 'add-expense':
        return <AddExpenseScreen />;
      case 'expense-history':
        return <ExpenseHistoryScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'profit-by-product':
        return <ProfitByProductScreen />;
      case 'profit-calc':
        return <ProfitCalcScreen />;
      case 'telegram':
        return <TelegramScreen />;
      case 'telegram-preview':
        return <TelegramPreviewScreen />;
      case 'settings':
        return <SettingsScreen />;
      default:
        return <HomeScreen />;
    }
  };

  return (
    <div className={isMiniApp ? 'miniapp-root w-full bg-[#F7F8FA] flex flex-col' : 'min-h-dvh w-full bg-[#E6EAEF] flex items-center justify-center sm:p-4'}>
      <div
        className={isMiniApp ? 'relative w-full flex-1 min-h-0 bg-[#F7F8FA] flex flex-col overflow-hidden' : 'relative w-full h-dvh sm:w-[390px] sm:h-[844px] sm:max-h-[94dvh] min-w-[320px] bg-[#F7F8FA] sm:rounded-[32px] sm:border sm:border-[#CBD5E1] sm:shadow-[0_20px_50px_rgba(23,33,27,0.12)] flex flex-col overflow-hidden'}
      >
        <ToastHost toasts={toasts} />
        <MiniAppSyncBar />
        {cloudSync?.status === 'conflict' || cloudSync?.status === 'expired' ? null : renderScreen()}
      </div>
    </div>
  );
};

export function App() {
  if (import.meta.env.VITE_ONBOARDING === 'on' && getMiniApp()) return <Suspense fallback={null}><ConnectedApp /></Suspense>;
  return (
    <MiniAppGate>{account => <AppProvider key={account?.owner.id || 'local'} account={account}>
      <ScreenRouter />
    </AppProvider>}</MiniAppGate>
  );
}

export default App;
