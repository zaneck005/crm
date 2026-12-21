import { AllAppleDeviceNames, createAppleSplashScreens, defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Иконки и сплэш-экраны рисуются автоматически из public/logo.svg при сборке
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    apple: { sizes: [180], padding: 0 },
    maskable: { sizes: [512], padding: 0 },
    appleSplashScreens: createAppleSplashScreens(
      { padding: 0.35, resizeOptions: { background: '#f7f2ef', fit: 'contain' }, linkMediaOptions: { addMediaScreen: true, basePath: '', log: false, xhtml: false } },
      AllAppleDeviceNames.filter(d => d.startsWith('iPhone')),
    ),
  },
  images: ['public/logo.svg'],
})
