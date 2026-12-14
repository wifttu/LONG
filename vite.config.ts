/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { mapVersion } from './tools/mapver';

export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  // the map code's version, to tell whether a baked map file still matches
  define: { __MAP_VER__: JSON.stringify(mapVersion()), __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: 'index.html', play3p: 'play3p.html' } },
  },
  // tests that make whole worlds run side by side on a few cores: give them time
  test: { testTimeout: 30000 },
});
