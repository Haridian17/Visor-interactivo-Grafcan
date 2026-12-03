import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        visor: resolve(__dirname, 'index.html'),
        ejemplo: resolve(__dirname, 'ejemplo_integracion_formacion.html'),
      },
      output: {
        manualChunks: {
          vendor: ['ol', 'proj4'],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { strict: false },
    proxy: {
      '^/visor-proxy/.*': {
        target: 'https://visor.grafcan.es',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/visor-proxy\//, '/'),
      },
      '^/previsor-proxy/.*': {
        target: 'https://previsor.grafcan.es',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/previsor-proxy\//, '/'),
      },
      '^/pre-visor-proxy/.*': {
        target: 'https://pre-visor.grafcan.es',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/pre-visor-proxy\//, '/'),
      },
    },
  },
});

