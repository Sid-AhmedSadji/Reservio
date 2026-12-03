import { defineConfig, loadEnv } from 'vite';
export default defineConfig(({ mode }) => { const env = loadEnv(mode, process.cwd(), ''); return { server: { proxy: { '/API': { target: env.API_TARGET || 'http://127.0.0.1:3000', changeOrigin: true } } } }; });
