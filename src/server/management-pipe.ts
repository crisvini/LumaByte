import { createServer, type Server } from 'node:net';

export function managementPipeName(processId: number): string {
  if (!Number.isSafeInteger(processId) || processId < 1) throw new Error('A valid process ID is required');
  return `\\\\.\\pipe\\LumaByte-${processId}`;
}

export async function startManagementPipe(
  onStop: () => void,
  processId = process.pid,
): Promise<Server | undefined> {
  if (process.platform !== 'win32') return undefined;

  let stopRequested = false;
  const pipeServer = createServer(socket => {
    socket.setEncoding('ascii');
    let request = '';
    socket.setTimeout(3000, () => socket.destroy());
    socket.on('data', chunk => {
      request += chunk;
      if (request.length > 5) {
        socket.end('ERR\n');
        return;
      }
      if (!request.endsWith('\n')) return;
      if (request === 'STOP\n' && !stopRequested) {
        stopRequested = true;
        socket.end('OK\n', () => setImmediate(onStop));
      } else {
        socket.end('ERR\n');
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(error);
    };
    pipeServer.once('error', onError);
    pipeServer.listen(managementPipeName(processId), () => {
      pipeServer.off('error', onError);
      resolve();
    });
  });

  return pipeServer;
}

export function closeManagementPipe(pipeServer: Server | undefined): Promise<void> {
  if (!pipeServer?.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    pipeServer.close(error => error ? reject(error) : resolve());
  });
}
