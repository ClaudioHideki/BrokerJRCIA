import { timingSafeEqual } from 'node:crypto';
import type { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { z } from 'zod';

export function loadSandboxConfig(environment: NodeJS.ProcessEnv) {
  return {
    token: z.string().min(32).parse(environment.AUTOMATION_SANDBOX_TOKEN),
    port: z.coerce.number().int().min(1).max(65535).default(8080).parse(environment.AUTOMATION_SANDBOX_PORT),
  };
}

export function runSandboxServer(environment: NodeJS.ProcessEnv = process.env, signals: EventEmitter = process) {
  const config = loadSandboxConfig(environment);
  const expected = Buffer.from(`Bearer ${config.token}`);
  let active = 0;
  let draining = false;
  let deadline: NodeJS.Timeout | undefined;
  const server = createServer(async (req, res) => {
    // An existing keep-alive connection can still carry a pipelined request.
    if (draining) {
      res.writeHead(503, { connection: 'close', 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end('{"ok":false,"error":"AUTOMATION_SANDBOX_DRAINING"}');
      return;
    }
    const supplied = Buffer.from(req.headers.authorization ?? '');
    if (req.method !== 'POST' || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.writeHead(401).end();
      return;
    }
    if (active >= 4) {
      res.writeHead(429).end();
      return;
    }
    active++;
    let worker: Worker | undefined;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const value = Buffer.from(chunk);
        size += value.length;
        if (size > 256 * 1024) throw new Error('INPUT_LIMIT');
        chunks.push(value);
      }
      const data = z.strictObject({ code: z.string().max(50000), input: z.unknown() })
        .parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const task = new Worker(new URL('./automation-sandbox-worker.js', import.meta.url), {
        workerData: data,
        env: {},
        resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 1 },
      });
      worker = task;
      const result = await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('TIMEOUT')), 2500);
        task.once('message', value => { clearTimeout(timer); resolve(value); });
        task.once('error', error => { clearTimeout(timer); reject(error); });
      });
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(result));
    } catch {
      res.writeHead(422, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end('{"ok":false,"error":"AUTOMATION_SANDBOX_REJECTED"}');
    } finally {
      await worker?.terminate();
      active--;
    }
  });

  function stop() {
    if (draining) return;
    draining = true;
    // Allow the I/O consumer's 4 s request budget, then close stalled sockets.
    deadline = setTimeout(() => server.closeAllConnections(), 5000);
    deadline.unref();
    server.close();
  }
  signals.on('SIGTERM', stop);
  signals.on('SIGINT', stop);
  server.once('close', () => {
    clearTimeout(deadline);
    signals.off('SIGTERM', stop);
    signals.off('SIGINT', stop);
  });
  return server.listen(config.port, '0.0.0.0');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) runSandboxServer();
