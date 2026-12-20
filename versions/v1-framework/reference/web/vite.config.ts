import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: same-origin /api is proxied to the FastAPI server, so no CORS is involved.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
});
