import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { OnboardingGate } from './onboarding/OnboardingGate';
import { initTheme } from './theme';

initTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OnboardingGate>
      <App />
    </OnboardingGate>
  </StrictMode>
);
