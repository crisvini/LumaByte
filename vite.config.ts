import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  const backendPort = Number(environment.LUMABYTE_PORT ?? (mode === 'production' ? '4780' : '4781'));

  return {
    plugins: [react()],
    build: { outDir: 'dist/web' },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${backendPort}`,
          changeOrigin: true,
          configure: proxy => proxy.on('proxyReq', (request, incoming) => {
            const origin = incoming.headers.origin;
            if (origin === 'http://127.0.0.1:5173' || origin === 'http://localhost:5173') {
              request.setHeader('origin', `http://127.0.0.1:${backendPort}`);
            }
          }),
        },
      },
    },
  };
});
