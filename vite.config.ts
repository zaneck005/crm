import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // GitHub Actions подставляет сюда имя репозитория (/имя/)
  base: process.env.BASE ?? '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      // картинки-рекомендации и шрифт — тоже в телефоне, чтобы работали без интернета
      workbox: { globPatterns: ['**/*.{js,css,html,jpg,woff2}'] },
      pwaAssets: { config: true, overrideManifestIcons: true },
      manifest: {
        name: 'TE LOVE TI — cosmetology',
        short_name: 'TE LOVE TI',
        lang: 'ru',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#e2d0b8',
        theme_color: '#f6f0e8',
      },
    }),
  ],
})
