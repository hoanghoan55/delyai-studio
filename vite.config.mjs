import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'web',
  base: '/app/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        app: 'app.html',
      },
    },
  },
  server: { proxy: { '/api': { target: process.env.BACKEND || 'http://localhost:3210', changeOrigin: true }, '/projects': process.env.BACKEND || 'http://localhost:3210', '/assets': process.env.BACKEND || 'http://localhost:3210', '/web': process.env.BACKEND || 'http://localhost:3210' } },
});
