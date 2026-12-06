import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5180 },
  // three.js makes one ~260 kB (gzip) bundle; fine for a game
  build: { chunkSizeWarningLimit: 1200 },
});
