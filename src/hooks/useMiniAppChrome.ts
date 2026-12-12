import { useEffect } from 'react';
import { getMiniApp } from '../services/miniapp';
import type { ScreenId } from '../types/kamrai';

export function useMiniAppChrome(screen: ScreenId, goBack: () => void, unsaved: boolean) {
  useEffect(() => {
    const app = getMiniApp(); if (!app) return;
    const tabs: ScreenId[] = ['welcome','home','pos','products','reports','settings'];
    if (tabs.includes(screen)) app.BackButton.hide(); else app.BackButton.show();
    app.BackButton.onClick(goBack);
    return () => app.BackButton.offClick(goBack);
  }, [screen, goBack]);
  useEffect(() => {
    const app = getMiniApp(); if (!app) return;
    if (unsaved) app.enableClosingConfirmation(); else app.disableClosingConfirmation();
  }, [unsaved]);
}
