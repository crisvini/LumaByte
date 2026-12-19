import { expect, test } from 'vitest';
import { loadServerConfiguration } from '../../src/server/runtime-config.js';

test('separates development and production data under Local AppData', () => {
  const localAppData = 'C:\\Users\\Test\\AppData\\Local';
  const defaultConfiguration = loadServerConfiguration({}, localAppData);
  const development = loadServerConfiguration({ LUMABYTE_MODE: 'development' }, localAppData);
  const production = loadServerConfiguration({ LUMABYTE_MODE: 'production' }, localAppData);

  expect(defaultConfiguration.mode).toBe('production');
  expect(defaultConfiguration.port).toBe(4780);
  expect(defaultConfiguration.peripheralMode).toBe('disabled');
  expect(development).toMatchObject({ host: '127.0.0.1', port: 4781, peripheralMode: 'temporary-rgb', dataDirectory: `${localAppData}\\LumaByte\\development` });
  expect(production).toMatchObject({ host: '127.0.0.1', port: 4780, peripheralMode: 'disabled', dataDirectory: `${localAppData}\\LumaByte\\production` });
  expect(development.dataDirectory).not.toBe(production.dataDirectory);
});

test.each(['disabled', 'read-only', 'temporary-rgb', 'qualified-rgb', 'advanced-lighting'] as const)(
  'accepts the explicit %s peripheral mode',
  peripheralMode => {
    expect(loadServerConfiguration({ LUMABYTE_MODE: 'production', LUMABYTE_PERIPHERAL_MODE: peripheralMode }, 'C:\\Local'))
      .toMatchObject({ peripheralMode });
  },
);

test('rejects unknown peripheral modes rather than enabling writes', () => {
  expect(() => loadServerConfiguration({ LUMABYTE_PERIPHERAL_MODE: 'automatic' }, 'C:\\Local'))
    .toThrow(/LUMABYTE_PERIPHERAL_MODE/);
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
