import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Separate build from the Mini App: `npm run admin:dev` / `npm run admin:build` (output: admin/dist).
// Reads VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from the repo's .env. Never put the service key here.
export default defineConfig({
  root: 'admin',
  envDir: '..',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
