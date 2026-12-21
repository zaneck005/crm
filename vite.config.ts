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
      pwaAssets: { config: true, overrideManifestIcons: true },
      manifest: {
        name: 'Кабинет косметолога',
        short_name: 'Кабинет',
        lang: 'ru',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f7f2ef',
        theme_color: '#f7f2ef',
      },
    }),
  ],
})
