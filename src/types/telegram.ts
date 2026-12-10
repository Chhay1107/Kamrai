export interface TelegramWebApp {
  initData: string;
  initDataUnsafe: { user?: { allows_write_to_pm?: boolean } };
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
