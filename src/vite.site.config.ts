import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** 웹사이트 버전 개발 서버(5174). 앱 버전(5173)과 주소가 달라 저장한 내 정보도 따로다. */
export default defineConfig({
  root: 'site',
  publicDir: '../public',
  plugins: [react()],
  server: { port: 5174, strictPort: true, proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 8787}` } },
  build: { outDir: '../dist-site', emptyOutDir: true },
});
