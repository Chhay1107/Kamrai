import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { OnboardingGate } from './onboarding/OnboardingGate';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <OnboardingGate>
      <App />
    </OnboardingGate>
  </StrictMode>
);
