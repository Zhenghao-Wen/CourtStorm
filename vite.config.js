import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5178,
  },
  preview: {
    host: '127.0.0.1',
    port: 5178,
  },
  build: {
    chunkSizeWarningLimit: 1000,
  },
});
