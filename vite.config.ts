import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { loadEnv } from 'vite'
import { defineConfig, type Plugin } from 'vitest/config'

/**
 * Serves /api/leaderboard during `pnpm dev`, the way Vercel serves the api/ folder
 * in production. Upstash credentials come from .env.local (vercel env pull).
 */
function devApi(): Plugin {
  return {
    name: 'dev-api',
    configResolved(config) {
      // The API reads its Upstash keys from process.env, as it does on Vercel.
      const env = loadEnv(config.mode, process.cwd(), '')
      for (const name of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) {
        if (env[name] && !process.env[name]) process.env[name] = env[name]
      }
    },
    configureServer(server) {
      server.middlewares.use('/api/leaderboard', (req, res) => {
        const chunks: Buffer[] = []
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
        req.on('end', async () => {
          const { default: handler } = await server.ssrLoadModule('/api/leaderboard.ts')
          const url = new URL(req.url ?? '/', 'http://localhost')
          const query = Object.fromEntries(url.searchParams)
          const raw = Buffer.concat(chunks).toString()
          const shim = {
            status(code: number) {
              res.statusCode = code
              return shim
            },
            json(body: unknown) {
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify(body))
            },
            setHeader(name: string, value: string) {
              res.setHeader(name, value)
            },
          }
          await handler({ method: req.method, query, body: raw || undefined }, shim)
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [
    devApi(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'inline',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Minesweeper Zen',
        short_name: 'Minesweeper',
        description: 'Minesweeper you can always solve by logic. No guessing, from the first click.',
        theme_color: '#8e8e8e',
        background_color: '#8e8e8e',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
