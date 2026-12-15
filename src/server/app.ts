import Fastify from 'fastify';

export function buildServer() {
  const server = Fastify({ logger: false });

  server.get('/api/v1/health', async () => ({ service: 'LumaByte', status: 'ok' as const }));

  return server;
}
