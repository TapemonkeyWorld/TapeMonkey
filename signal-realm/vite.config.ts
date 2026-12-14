import { defineConfig, loadEnv } from 'vite'
import { resolve } from 'node:path'
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
  const target = 'http://127.0.0.1:' + (env.PORT || 8787)
  const base = env.VITE_GAME_BASE || '/'
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)) throw Error('VITE_GAME_BASE must be / or a path like /realm/')
  const rewrite = (path: string) => path.slice(base.length - 1)
  return {
    root: 'game-client',
    resolve: { dedupe: ['react', 'react-dom'] },
    optimizeDeps: {
      include: [
        'qrcode',
        'pixi.js',
        'pixi.js/unsafe-eval',
        'three',
        'three/addons/loaders/GLTFLoader.js',
        'three/addons/utils/SkeletonUtils.js',
        'ethers',
        'lucide-react',
        'react',
        'react-dom/client',
        'react/jsx-runtime',
      ],
    },
    envDir: process.cwd(),
    base,
    esbuild: { jsx: 'automatic' },
    server: {
      host: '127.0.0.1',
      port: Number(env.CLIENT_PORT || 5179),
      strictPort: true,
      fs: { allow: [resolve('game-client'), resolve('shared'), resolve('node_modules')] },
      proxy: {
        [base + 'api']: { target, rewrite },
        [base + 'ws']: { target, rewrite, ws: true },
        [base + 'health']: { target, rewrite },
      },
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1400,
      rollupOptions: {
        onwarn(w, warn) {
          if (w.code === 'MODULE_LEVEL_DIRECTIVE' && w.id?.includes('lucide-react')) return
          warn(w)
        },
      },
    },
  }
})
