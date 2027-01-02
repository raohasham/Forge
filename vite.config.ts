import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      manifest: false,
      injectRegister: 'script',
      workbox: {
        cleanupOutdatedCaches: true,
        // Serve lazy bundles to the first open tab once precaching finishes.
        clientsClaim: true,
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        globPatterns: ['**/*.{html,css,js,mjs,wasm,zip,json,svg,woff2,ttf}'],
        navigateFallbackDenylist: [/^\/runtime\//],
      },
    }),
  ],
  optimizeDeps: { include: ['sql.js'] },
  server: { headers },
  preview: { headers },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
})
