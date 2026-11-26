import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pitchbuzz-icon.svg'],
      manifest: {
        name: 'PitchBuzz Companion',
        short_name: 'PitchBuzz',
        description: 'Create, preview, and transfer songs to PitchBuzz Lite.',
        theme_color: '#08111f',
        background_color: '#08111f',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pitchbuzz-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
    }),
  ],
})
