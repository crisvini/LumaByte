import { loadRunServerEnvironment } from './run-server-environment.ts';

const mode = process.argv[2];

if (mode !== 'development' && mode !== 'production') {
  process.stderr.write('Usage: node scripts/run-server.ts <development|production>\n');
  process.exitCode = 2;
} else {
  loadRunServerEnvironment(mode);
  const serverEntry = new URL('../dist/src/server/index.js', import.meta.url);
  await import(serverEntry.href);
}
