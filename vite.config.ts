import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The largest file is three.js. It is only loaded for lessons in 3D, and from this computer.
  build: { outDir: 'dist/web', emptyOutDir: true, target: 'es2022', cssTarget: ['chrome123', 'firefox120', 'safari17.5'], assetsInlineLimit: 0, chunkSizeWarningLimit: 800 },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4747', changeOrigin: true } } },
});
