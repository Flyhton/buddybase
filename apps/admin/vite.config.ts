import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5176,
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 5176,
    allowedHosts: ['buddy-base.de', 'www.buddy-base.de'],
  },
});
