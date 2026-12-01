import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5175 },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: 'index.html',
        impressum: 'impressum.html',
        kids: 'kids.html',
        eltern: 'eltern.html',
        download: 'download.html',
        anleitung: 'anleitung.html',
      },
    },
  },
});
