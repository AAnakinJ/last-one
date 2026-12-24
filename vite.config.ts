import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import pkg from './package.json' with { type: 'json' }

export default defineConfig(({ mode }) => ({
  // Chemins relatifs : l'appli se dépose telle quelle à la racine ou dans un sous-dossier.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    // L'APK embarque déjà ses fichiers : un service worker y servirait une ancienne version après mise à jour.
    mode !== 'android' && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Sans ça, le service worker répondrait l'appli à la place du fichier.
        navigateFallbackDenylist: [/\.apk$/],
        globIgnores: ['**/rubik-{arabic,cyrillic,cyrillic-ext,hebrew}-*'],
      },
      manifest: {
        id: './',
        name: 'Last One, scores de dés',
        short_name: 'Last One',
        description: 'Compter les points du Yams, du Yams 6 colonnes et du 421, même hors ligne.',
        lang: 'fr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0c4a37',
        theme_color: '#0c4a37',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
}))
