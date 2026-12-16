/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Send cookies with the manifest request so it passes Cloudflare Access.
      useCredentials: true,
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Pinyin Ear & Voice',
        short_name: 'Pinyin',
        description: 'Learn to hear, say and type Mandarin — for talking with family.',
        theme_color: '#c2410c',
        background_color: '#fbfaf7',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // App shell is precached; audio and ASR model files are cached at runtime (and pre-fetched on demand).
        globPatterns: ['**/*.{js,css,html,svg,png,json}'],
        globIgnores: ['audio/**', 'asr/**'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/audio/'),
            handler: 'CacheFirst',
            options: { cacheName: 'audio', expiration: { maxEntries: 10000 } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
