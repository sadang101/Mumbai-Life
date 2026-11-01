import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // CLIENT_PORT / SERVER_PORT let a second dev setup run side by side (tools/dev-alt.mjs).
    port: Number(process.env.CLIENT_PORT ?? 5173),
    host: true,
    proxy: {
      '/ws': { target: `ws://localhost:${process.env.SERVER_PORT ?? 2567}`, ws: true },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
  },
  optimizeDeps: {
    exclude: ['@ml/shared'],
  },
});
