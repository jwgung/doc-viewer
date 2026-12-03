import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { pdfCmaps } from './scripts/pdf-cmaps.js';
import { collectLicenses, emitLicenses } from './scripts/third-party-licenses.js';

// 앱 assets/viewer/ 아래에 그대로 들어가므로 상대 경로(base: './')로 빌드한다.
export default defineConfig({
  base: './',
  plugins: [pdfCmaps(), emitLicenses()],
  worker: { format: 'es', plugins: () => [collectLicenses()] },
  // 인쇄할 때 처음 불러오는 qpdf(워커)를 개발 서버가 그때 새로 묶느라 화면을 다시 불러오지 않게 미리 묶어 둔다.
  optimizeDeps: { include: ['@neslinesli93/qpdf-wasm'] },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 20000,
    rollupOptions: {
      input: { viewer: resolve(import.meta.dirname, 'viewer.html') },
    },
  },
});
