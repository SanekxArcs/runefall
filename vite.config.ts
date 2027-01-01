import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { devAccounts } from './server/dev';

// Libraries that only online play needs (peer-to-peer link, MQTT relay, QR code for the room,
// QR scanner). They get stable chunk names so the service worker can leave them out of the
// offline precache: offline only hotseat and bot games work, and those never load them.
const ONLINE_ONLY: Record<string, string[]> = {
  'net-peer': ['peerjs', 'peerjs-js-binarypack', 'webrtc-adapter', 'sdp'],
  'net-mqtt': ['mqtt'],
  'qr-code': ['qrcode'],
  'qr-scan': ['jsqr'],
};
// module ids use forward slashes on every OS
const onlineChunk = (id: string) => {
  const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1];
  return pkg ? Object.keys(ONLINE_ONLY).find((name) => ONLINE_ONLY[name].includes(pkg)) : undefined;
};

// shown in the "About" window, so it is clear which build a phone runs
const commit = () => {
  try {
    return (process.env.VERCEL_GIT_COMMIT_SHA ?? execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()).slice(0, 7);
  } catch {
    return 'local';
  }
};
const build = {
  version: JSON.parse(readFileSync('package.json', 'utf8')).version as string,
  commit: commit(),
  date: new Date().toISOString().slice(0, 10),
};

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [
    react(),
    process.env.VITE_ACCOUNTS === '1' && devAccounts(),
    VitePWA({
      registerType: 'autoUpdate',
      // registered by src/update.ts, which also restarts the app on a new build
      injectRegister: null,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Runefall',
        short_name: 'Runefall',
        description: 'Dice, runes and a duel for two: play on one screen, against the computer or online.',
        lang: 'en',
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
        // online-only libraries (see ONLINE_ONLY) are fetched from the network when needed:
        // online play needs the network anyway, so precaching them only slows the first install
        globIgnores: ['**/assets/net-*.js', '**/assets/qr-*.js'],
        navigateFallback: 'index.html',
        // a missing code chunk must fail as a 404 (and trigger the reload in reload.ts), never get index.html
        navigateFallbackDenylist: [/^\/assets\//, /^\/api\//, /^\/privacy\.html/],
        // a new deploy takes over at once: no tab keeps running against an old precache
        skipWaiting: true,
        clientsClaim: true,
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
  // only the lazily loaded 3D chunk (three.js + cannon-es) is over Vite's 500 kB default,
  // and it cannot be split much further
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // the small CommonJS helper shared by peerjs and jsQR gets its own chunk, so the QR
        // scanner does not pull in the peer-to-peer library just for it
        manualChunks: (id) => (id.includes('commonjsHelpers') ? 'cjs-helpers' : onlineChunk(id)),
      },
    },
  },
});
