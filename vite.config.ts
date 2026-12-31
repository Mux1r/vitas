import { readFileSync } from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// 每次 build 都不同，讓「開啟即更新」（src/**/appUpdate.ts）能偵測到新部署
const buildId = new Date().toISOString();
const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ buildId }) });
  },
});

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: '/vitas/', // 設定 GitHub Pages 的專案名稱路徑
    plugins: [
      react(),
      tailwindcss(),
      versionFile(),
      VitePWA({
        registerType: 'autoUpdate',
        // manifest 有兩份（標誌／角色），放在 public/ 由 index.html 依圖示風格選用
        manifest: false,
        includeAssets: ['icons/*.png', 'icons/brand-mark-*', 'splash*.webp', 'splash-rig/*.webp'],
        workbox: {
          // PDF 引擎不預先下載；開過一次臨床指引後就留著，離線也能看
          runtimeCaching: [{
            urlPattern: /\/assets\/pdf\.worker.*\.mjs$/,
            handler: 'CacheFirst',
            options: { cacheName: 'pdf-engine', expiration: { maxEntries: 2 } },
          }],
        },
      }),
    ],
    define: {
      __BUILD_ID__: JSON.stringify(buildId),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      // 版本號只在 package.json 維護一份：大改動升 x、功能升 y、修正升 z
      __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')).version),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
