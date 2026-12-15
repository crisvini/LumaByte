import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifiedLampCapabilities } from '../shared/capabilities.js';
import { ApiError } from './api-errors.js';
import { registerApi, type ApiServices } from './api.js';
import { createHealthReport } from './health.js';
import type { RuntimeMode } from './runtime-config.js';

export { ApiError } from './api-errors.js';

export interface BuildServerOptions {
  readonly mode?: RuntimeMode;
  readonly port?: number;
  readonly webRoot?: string;
  readonly onClose?: () => Promise<void>;
  readonly apiServices?: ApiServices;
}

interface SafeErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

function errorBody(code: string, message: string): SafeErrorBody {
  return { error: { code, message } };
}

function localOrigin(port: number, host: 'localhost' | '127.0.0.1'): string {
  return `http://${host}:${port}`;
}

function rejectRequest(reply: FastifyReply, statusCode: number, code: string, message: string): FastifyReply {
  return reply.code(statusCode).send(errorBody(code, message));
}

function requestGuard(port: number, request: FastifyRequest, reply: FastifyReply): FastifyReply | void {
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  const host = request.headers.host?.toLowerCase();
  if (!host || !allowedHosts.has(host)) {
    return rejectRequest(reply, 403, 'local_only', 'Request must use the local LumaByte address');
  }

  const origin = request.headers.origin;
  const allowedOrigins = new Set([localOrigin(port, 'localhost'), localOrigin(port, '127.0.0.1')]);
  if (origin && !allowedOrigins.has(origin)) {
    return rejectRequest(reply, 403, 'local_only', 'Request origin is not local');
  }
  if (request.headers['sec-fetch-site']?.toLowerCase() === 'cross-site') {
    return rejectRequest(reply, 403, 'local_only', 'Cross-site requests are not accepted');
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (!origin || !allowedOrigins.has(origin)) {
      return rejectRequest(reply, 403, 'local_origin_required', 'A local Origin header is required');
    }
    const contentType = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
    if (contentType !== 'application/json') {
      return rejectRequest(reply, 415, 'json_required', 'Mutations require application/json');
    }
  }
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const mode = options.mode ?? (process.env.LUMABYTE_MODE === 'development' ? 'development' : 'production');
  const port = options.port ?? (mode === 'development' ? 4781 : 4780);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Server port must be an integer between 1 and 65535');
  }

  const server = Fastify({ logger: false, trustProxy: false });
  server.addHook('onRequest', async (request, reply) => requestGuard(port, request, reply));
  server.addHook('onSend', async (request, reply, payload) => {
    if (request.url.split('?', 1)[0] === '/api/v1/state') reply.header('cache-control', 'no-store');
    return payload;
  });

  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return rejectRequest(reply, error.statusCode, error.code, error.message);
    }
    if (typeof error === 'object' && error !== null && 'validation' in error && error.validation) {
      return rejectRequest(reply, 400, 'invalid_request', 'Request validation failed');
    }
    if (typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 400) {
      return rejectRequest(reply, 400, 'invalid_request', 'Request body is invalid');
    }
    if (typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 413) {
      return rejectRequest(reply, 413, 'payload_too_large', 'Request body is too large');
    }
    return rejectRequest(reply, 500, 'internal_error', 'Internal server error');
  });

  if (mode === 'production') {
    const webRoot = resolve(options.webRoot ?? join(dirname(fileURLToPath(import.meta.url)), '../../web'));
    const assetRoot = join(webRoot, 'assets');
    if (!existsSync(assetRoot)) throw new Error('Production web build is missing; run npm run build:web');
    server.register(fastifyStatic, { root: assetRoot, prefix: '/assets/', dotfiles: 'ignore', index: false });
    server.get('/', async (_request, reply) => reply.header('cache-control', 'no-store').sendFile('index.html', webRoot));
    server.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return rejectRequest(reply, 404, 'not_found', 'Route not found');
      }
      if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
        return reply.header('cache-control', 'no-store').sendFile('index.html', webRoot);
      }
      return rejectRequest(reply, 404, 'not_found', 'Route not found');
    });
  } else {
    server.setNotFoundHandler((_request, reply) => rejectRequest(reply, 404, 'not_found', 'Route not found'));
  }

  server.get('/api/v1/health', async (_request, reply) => {
    const apiServices = options.apiServices;
    if (!apiServices) return { service: 'LumaByte', status: 'ok' as const };
    const snapshot = apiServices.store.snapshot;
    let devices;
    try {
      devices = apiServices.devices.listDevices(snapshot.registrations);
    } catch {
      devices = snapshot.registrations.map(registration => ({
        id: registration.publicId,
        name: registration.name,
        model: registration.alias,
        availability: 'unknown' as const,
        capabilities: verifiedLampCapabilities[registration.alias],
        state: null,
      }));
    }
    const health = createHealthReport({
      mode: snapshot.server.mode,
      port,
      storage: apiServices.store.health,
      devices,
      runtimeDiagnostics: apiServices.devices.diagnostics?.() ?? [],
    });
    return reply.code(health.httpStatus).send(health.body);
  });
  if (options.apiServices) registerApi(server, options.apiServices);
  server.addHook('onClose', async () => options.onClose?.());
  return server;
}
