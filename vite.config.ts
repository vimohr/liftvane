import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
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
