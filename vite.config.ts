import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const API_TARGET = 'https://toxiq.xyz/app/holhi-roalhi/api';

export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      // The camera wall is its own page at live/, so it works as a plain link on GitHub Pages
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        live: fileURLToPath(new URL('./live/index.html', import.meta.url)),
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // New versions activate and reload the page on their own, with no prompt
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: './',
        name: 'MV Kaani — Cyclone Status',
        short_name: 'MV Kaani',
        description:
          'Live Cyclone Kaani track, Maldives weather alerts, official NDMA/Met updates, news and emergency hotlines.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0d0f12',
        theme_color: '#0d0f12',
        lang: 'en',
        categories: ['weather', 'news'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell, lazy MapLibre chunk and its worker are all precached for offline use
        globPatterns: ['**/*.{js,mjs,css,html,woff2,png,svg,ico}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // API (direct upstream in prod, /api proxy on localhost): fresh when online, cached offline
            urlPattern: ({ url }) =>
              (url.origin === 'https://toxiq.xyz' || url.pathname.startsWith('/api/')) &&
              /\/(v1\/|health$)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'kaani-api',
              networkTimeoutSeconds: 8,
              expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Hourly wind frames written at build time (scripts/fetch-wind.mjs); last copy offline
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/wind\/[^/]+\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'kaani-wind',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 60, maxAgeSeconds: 2 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Hand-curated situation rooms served from public/; last copy offline
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.endsWith('/situationrooms.json'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'kaani-situationrooms',
              networkTimeoutSeconds: 6,
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Esri satellite + label tiles rarely change
            urlPattern: ({ url }) => url.origin === 'https://server.arcgisonline.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'kaani-map-tiles',
              expiration: { maxEntries: 800, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'kaani-font-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'kaani-font-files',
              expiration: { maxEntries: 30, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Live camera snapshots are cache-busted every refresh; caching them would only fill quota
            urlPattern: ({ url }) =>
              url.origin === 'https://kaani.io' ||
              (url.origin === 'https://i.ytimg.com' && url.pathname.endsWith('_live.jpg')) ||
              (url.origin === 'https://static-cdn.jtvnw.net' && url.pathname.startsWith('/previews-ttv/')),
            handler: 'NetworkOnly',
          },
          {
            // News thumbnails and tweet media from third-party hosts
            urlPattern: ({ request, sameOrigin }) =>
              !sameOrigin && request.destination === 'image',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'kaani-images',
              expiration: {
                maxEntries: 150,
                maxAgeSeconds: 7 * 24 * 60 * 60,
                // Opaque responses are padded heavily in quota accounting
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
    {
      // The PWA plugin writes the same "./manifest.webmanifest" link into every page; from
      // live/ that has to reach one level up
      name: 'live-page-manifest',
      enforce: 'post',
      transformIndexHtml: {
        order: 'post',
        handler: (html, ctx) =>
          ctx.path.startsWith('/live/')
            ? html.replace('href="./manifest.webmanifest"', 'href="../manifest.webmanifest"')
            : html,
      },
    },
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
