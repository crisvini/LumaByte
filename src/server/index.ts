import { buildServer } from './app.js';
import { loadServerConfiguration } from './runtime-config.js';

const configuration = loadServerConfiguration();

try {
  const server = buildServer({ mode: configuration.mode, port: configuration.port });
  await server.listen({ host: configuration.host, port: configuration.port });
  const shutdown = (): void => {
    void server.close().catch(() => {
      process.stderr.write('LumaByte could not close all local resources cleanly.\n');
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const message = code === 'EADDRINUSE'
    ? `Port ${configuration.port} is already in use.`
    : error instanceof Error && error.message === 'Production web build is missing; run npm run build:web'
      ? error.message
      : 'LumaByte could not start on the configured loopback address.';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
