import { expect, test } from 'vitest';
import { loadServerConfiguration } from '../../src/server/runtime-config.js';

test('separates development and production data under Local AppData', () => {
  const localAppData = 'C:\\Users\\Test\\AppData\\Local';
  const development = loadServerConfiguration({ LUMABYTE_MODE: 'development' }, localAppData);
  const production = loadServerConfiguration({ LUMABYTE_MODE: 'production' }, localAppData);

  expect(development).toMatchObject({ host: '127.0.0.1', port: 4781, dataDirectory: `${localAppData}\\LumaByte\\development` });
  expect(production).toMatchObject({ host: '127.0.0.1', port: 4780, dataDirectory: `${localAppData}\\LumaByte\\production` });
  expect(development.dataDirectory).not.toBe(production.dataDirectory);
});

test('expands Local AppData in local configuration and accepts a valid loopback port', () => {
  const config = loadServerConfiguration({
    LUMABYTE_MODE: 'development',
    LUMABYTE_HOST: '127.0.0.1',
    LUMABYTE_PORT: '5001',
    LUMABYTE_DATA_DIRECTORY: '%LOCALAPPDATA%\\LumaByte\\scratch',
  }, 'C:\\Users\\Test\\AppData\\Local');

  expect(config).toMatchObject({
    host: '127.0.0.1',
    port: 5001,
    dataDirectory: 'C:\\Users\\Test\\AppData\\Local\\LumaByte\\scratch',
  });
});

test('rejects a non-loopback host or invalid port', () => {
  expect(() => loadServerConfiguration({ LUMABYTE_HOST: '0.0.0.0' }, 'C:\\Local')).toThrow(/127\.0\.0\.1/);
  expect(() => loadServerConfiguration({ LUMABYTE_PORT: '70000' }, 'C:\\Local')).toThrow(/PORT/);
});
