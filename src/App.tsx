import React from 'react';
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

const ScreenRouter: React.FC = () => {
  const { screen, toasts, goBack, cart, cloudSync } = useApp();
  const isMiniApp = Boolean(cloudSync);
  useVoicePrefill();
  useMiniAppChrome(screen, goBack, cart.length > 0 || Boolean(cloudSync && cloudSync.status !== 'saved'));

  const renderScreen = () => {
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
  return (
    <MiniAppGate>{account => <AppProvider key={account?.owner.id || 'local'} account={account}>
      <ScreenRouter />
    </AppProvider>}</MiniAppGate>
  );
}

export default App;
