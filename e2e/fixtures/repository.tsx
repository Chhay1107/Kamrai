// Test-only entry point. Never included in the production build or linked from the app.
import { createRoot } from 'react-dom/client';
import { AppProvider } from '../../src/context/AppContext';
import { ScreenRouter } from '../../src/App';
import { connectRepository } from '../../src/data/connectRepository';
import '../../src/index.css';

const query = new URLSearchParams(location.search);
const language = query.get('lang') === 'km' ? 'km' : 'en';
const currency = query.get('currency') === 'USD' ? 'USD' : 'KHR';
const result = await connectRepository({
  shop: { id: 'test-shop', name: 'Integration test shop', currency, language, type: 'general', report_hour: 20, role: 'owner', completed: true, trial_ends_at: null },
  exchangeRate: 4000, ownerId: 'test-owner', accessToken: async () => 'mock-token',
});
createRoot(document.getElementById('root')!).render(<AppProvider repository={result.repository} initialState={result.state}><ScreenRouter /></AppProvider>);
