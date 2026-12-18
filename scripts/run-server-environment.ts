import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type RunServerMode = 'development' | 'production';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function loadRunServerEnvironment(mode: RunServerMode, environmentFilePath = resolve(projectRoot, `.env.${mode}`)): void {
  if (existsSync(environmentFilePath)) process.loadEnvFile(environmentFilePath);
  process.env.LUMABYTE_MODE = mode;
}
