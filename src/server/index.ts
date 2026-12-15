import { buildServer } from './app.js';
import { loadServerConfiguration } from './runtime-config.js';

const configuration = loadServerConfiguration();
const server = buildServer();

try {
  await server.listen({ host: configuration.host, port: configuration.port });
} catch {
  process.stderr.write('LumaByte could not start on the configured loopback port.\n');
  process.exitCode = 1;
}
