import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Runefall',
        short_name: 'Runefall',
        description: 'Кістки, руни і двобій на двох: грай на одному екрані, проти бота або через мережу.',
        lang: 'uk',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0d0906',
        background_color: '#0d0906',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // app shell, code, styles, icons and the short sound effects: enough for hotseat and bot games offline
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}', 'audio/sfx/*.mp3'],
        // the MQTT relay is only for online play and is the largest library: fetch it when needed
        globIgnores: ['**/mqtt*.js'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // background music is a few MB: cache each track the first time it plays
            urlPattern: ({ url }) => url.pathname.startsWith('/audio/music/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'rf-music',
              expiration: { maxEntries: 12 },
              cacheableResponse: { statuses: [0, 200] },
              // <audio> asks for byte ranges: fetch the whole file once so it can be cached,
              // later range requests are cut from the cached copy
              rangeRequests: true,
              plugins: [{ requestWillFetch: async ({ request }) => new Request(request.url, { credentials: request.credentials }) }],
            },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'rf-font-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'rf-fonts',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: { port: 5180 },
  // the main chunk is now ~260 kB; only the lazily loaded 3D chunk (three.js + cannon-es,
  // ~175 kB gzip) is over Vite's 500 kB default, and it cannot be split much further
  build: { chunkSizeWarningLimit: 700 },
});
