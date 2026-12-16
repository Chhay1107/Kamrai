export interface TelegramWebApp {
  initData: string;
  initDataUnsafe: { user?: { id?: number; allows_write_to_pm?: boolean; language_code?: string }; start_param?: string };
  themeParams?: Record<string, string>;
  colorScheme?: 'light' | 'dark';
  close?(): void;
  onEvent?(event: string, cb: () => void): void;
  offEvent?(event: string, cb: () => void): void;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
  MainButton?: {
    setText(text: string): void; show(): void; hide(): void; enable(): void; disable(): void;
    showProgress(leaveActive?: boolean): void; hideProgress(): void;
    setParams?(params: { color?: string; text_color?: string }): void;
    onClick(cb: () => void): void; offClick(cb: () => void): void;
  };
  version: string;
  ready(): void;
  expand(): void;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  isVersionAtLeast(version: string): boolean;
  openTelegramLink(url: string): void;
  openLink(url: string): void;
  requestWriteAccess?(callback: (allowed: boolean) => void): void;
  downloadFile?(params: { url: string; file_name: string }, callback?: (accepted: boolean) => void): void;
  BackButton: { show(): void; hide(): void; onClick(callback: () => void): void; offClick(callback: () => void): void };
}

declare global { interface Window { Telegram?: { WebApp: TelegramWebApp } } }
