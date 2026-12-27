import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative paths: one build works in the native apps, at a domain root and under a sub-path such
  // as GitHub Pages.
  base: './',
  plugins: [
    react(),
    VitePWA({
      // The app asks before it reloads into a new version; see src/services/serviceWorker.ts.
      registerType: 'prompt',
      injectRegister: false,
      // globPatterns already covers public/; listing the icons again would precache them twice.
      includeManifestIcons: false,
      manifest: {
        // Resolved against the origin, not the scope: it must differ from other apps on the host.
        id: 'liftvane',
        name: 'Liftvane',
        short_name: 'Liftvane',
        description: 'Strength training log with programs, progression and an optional AI coach.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f7fb',
        theme_color: '#f6f7fb',
        categories: ['fitness', 'health', 'sports'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,webmanifest}'],
        // The main bundle is close to Workbox's 2 MiB default, above which files are left out.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // iOS 16 is the minimum supported by Ionic 9.
    target: ['es2022', 'safari16'],
    // The bundle ships inside the native app; source maps would only add size there.
    sourcemap: false,
    chunkSizeWarningLimit: 2500,
  },
});
