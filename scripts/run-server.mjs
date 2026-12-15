const mode = process.argv[2];
if (mode !== 'development' && mode !== 'production') {
  process.stderr.write('Usage: node scripts/run-server.mjs <development|production>\n');
  process.exitCode = 2;
} else {
  process.env.LUMABYTE_MODE = mode;
  await import('../dist/src/server/index.js');
}
