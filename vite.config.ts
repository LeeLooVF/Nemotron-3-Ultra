import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'www',
    assetsDir: 'assets',
    minify: 'esbuild',
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor': ['zustand', 'immer', 'idb'],
          'renderer': ['src/game/rendering/IsoRenderer.ts'],
          'simulation': ['src/game/simulation/EconomySystem.ts'],
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: (info) => {
          const ext = info.name?.split('.').pop() || '';
          if (['png', 'jpg', 'jpeg', 'webp', 'avif', 'svg'].includes(ext)) {
            return 'assets/images/[name]-[hash].[ext]';
          }
          if (['woff', 'woff2', 'ttf', 'otf'].includes(ext)) {
            return 'assets/fonts/[name]-[hash].[ext]';
          }
          return 'assets/[ext]/[name]-[hash].[ext]';
        }
      }
    },
    reportCompressedSize: true,
    sourcemap: true
  },
  server: {
    port: 8080,
    host: true,
    headers: {
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin'
    }
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'SuperMarket U Tycoon',
        short_name: 'SuperMarket U',
        description: 'Jeu de gestion de supermarché isométrique 3D',
        theme_color: '#0b4ea2',
        background_color: '#0f294a',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          { src: 'assets/icons/icon-72.png', sizes: '72x72', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-96.png', sizes: '96x96', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-128.png', sizes: '128x128', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-144.png', sizes: '144x144', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-152.png', sizes: '152x152', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-384.png', sizes: '384x384', type: 'image/png', purpose: 'any maskable' },
          { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ],
        screenshots: [
          { src: 'assets/screenshots/wide.png', sizes: '1280x720', type: 'image/png', form_factor: 'wide' },
          { src: 'assets/screenshots/narrow.png', sizes: '720x1280', type: 'image/png', form_factor: 'narrow' }
        ],
        shortcuts: [
          { name: 'Ouvrir le magasin', short_name: 'Magasin', url: '/?tab=map', icons: [{ src: 'assets/icons/shortcut-map.png', sizes: '96x96' }] },
          { name: 'Employés', short_name: 'Équipe', url: '/?tab=employees', icons: [{ src: 'assets/icons/shortcut-emp.png', sizes: '96x96' }] }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 50 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/lh3\.googleusercontent\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'drive-images',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 }
            }
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@game': path.resolve(__dirname, 'src/game'),
      '@assets': path.resolve(__dirname, 'public/assets')
    }
  },
  worker: {
    format: 'es',
    plugins: () => []
  }
});
