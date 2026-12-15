import { expect, test } from 'vitest';
import { loadServerConfiguration } from '../../src/server/runtime-config.js';

test('separates development and production data under Local AppData', () => {
  const localAppData = 'C:\\Users\\Test\\AppData\\Local';
  const defaultConfiguration = loadServerConfiguration({}, localAppData);
  const development = loadServerConfiguration({ LUMABYTE_MODE: 'development' }, localAppData);
  const production = loadServerConfiguration({ LUMABYTE_MODE: 'production' }, localAppData);

  expect(defaultConfiguration.mode).toBe('production');
  expect(defaultConfiguration.port).toBe(4780);
  expect(development).toMatchObject({ host: '127.0.0.1', port: 4781, dataDirectory: `${localAppData}\\LumaByte\\development` });
  expect(production).toMatchObject({ host: '127.0.0.1', port: 4780, dataDirectory: `${localAppData}\\LumaByte\\production` });
  expect(development.dataDirectory).not.toBe(production.dataDirectory);
});

test('accepts a valid loopback port while keeping the mode-specific data directory fixed', () => {
  const config = loadServerConfiguration({
    LUMABYTE_MODE: 'development',
    LUMABYTE_HOST: '127.0.0.1',
    LUMABYTE_PORT: '5001',
  }, 'C:\\Users\\Test\\AppData\\Local');

  expect(config).toMatchObject({
    host: '127.0.0.1',
    port: 5001,
    dataDirectory: 'C:\\Users\\Test\\AppData\\Local\\LumaByte\\development',
  });
});

test.each([
  '.\\data',
  '%LOCALAPPDATA%\\LumaByte\\development',
  'C:\\Users\\Test\\AppData\\Local\\LumaByte\\production\\..\\shared',
])('rejects data directory override %s', (directory) => {
  expect(() => loadServerConfiguration({ LUMABYTE_DATA_DIRECTORY: directory }, 'C:\\Users\\Test\\AppData\\Local'))
    .toThrow(/LUMABYTE_DATA_DIRECTORY/);
});

test('rejects a non-loopback host or invalid port', () => {
  expect(() => loadServerConfiguration({ LUMABYTE_HOST: '0.0.0.0' }, 'C:\\Local')).toThrow(/127\.0\.0\.1/);
  expect(() => loadServerConfiguration({ LUMABYTE_PORT: '70000' }, 'C:\\Local')).toThrow(/PORT/);
});
