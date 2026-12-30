import { EventEmitter } from 'node:events';
import { Server } from 'node:http';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSandboxServer } from '../../src/commands/automation-sandbox.js';

vi.mock('node:worker_threads', async () => {
  const { EventEmitter } = await import('node:events');
  return { Worker: vi.fn(class {
    private events = new EventEmitter();
    once = this.events.once.bind(this.events);
    emit = this.events.emit.bind(this.events);
    terminate = vi.fn(async () => 0);
  }) };
});

const token = 'synthetic'.repeat(4);
function openSandbox() {
  const signals = new EventEmitter();
  const server = runSandboxServer({ AUTOMATION_SANDBOX_TOKEN: token }, signals);
  const close = vi.spyOn(server, 'close').mockReturnThis();
  const force = vi.spyOn(server, 'closeAllConnections').mockImplementation(() => {});
  const submit = (credential = token) => {
    const response = { writeHead: vi.fn().mockReturnThis(), end: vi.fn() };
    const request = {
      method: 'POST', headers: { authorization: 'Bearer ' + credential },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ code: 'return input;', input: 1 }));
      },
    };
    server.emit('request', request, response);
    return response;
  };
  return { signals, server, close, force, submit };
}

describe('sandbox shutdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // No sockets or real scripts in these tests.
    vi.spyOn(Server.prototype, 'listen').mockReturnThis();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('preserves authentication, worker isolation and the four-job concurrency limit', async () => {
    const { signals, submit, server } = openSandbox();
    expect(submit('x'.repeat(token.length)).writeHead).toHaveBeenCalledWith(401);
    const requests = Array.from({ length: 4 }, () => submit());
    expect(submit().writeHead).toHaveBeenCalledWith(429);
    await vi.advanceTimersByTimeAsync(0);
    expect(Worker).toHaveBeenCalledTimes(4);
    expect(Worker).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 1 },
    }));
    signals.emit('SIGTERM');
    for (const worker of vi.mocked(Worker).mock.instances) worker.emit('message', { ok: true, value: 1 });
    await vi.advanceTimersByTimeAsync(0);
    for (const response of requests) expect(response.end).toHaveBeenCalledOnce();
    server.emit('close');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('finishes an accepted job once and rejects new requests on an existing connection', async () => {
    const { signals, server, close, force, submit } = openSandbox();
    const pending = submit();
    await vi.advanceTimersByTimeAsync(0);
    const worker = vi.mocked(Worker).mock.instances[0]!;
    signals.emit('SIGTERM');
    signals.emit('SIGINT');
    signals.emit('SIGTERM');
    expect(close).toHaveBeenCalledTimes(1);
    expect(worker.terminate).not.toHaveBeenCalled();
    const late = submit();
    await vi.advanceTimersByTimeAsync(0);
    expect(late.writeHead).toHaveBeenCalledWith(503, expect.objectContaining({ connection: 'close' }));
    expect(late.end).toHaveBeenCalledTimes(1);
    expect(Worker).toHaveBeenCalledTimes(1);
    worker.emit('message', { ok: true, value: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(pending.writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(pending.end).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    server.emit('close');
    expect(vi.getTimerCount()).toBe(0);
    expect(signals.listenerCount('SIGTERM')).toBe(0);
    expect(signals.listenerCount('SIGINT')).toBe(0);
    expect(force).not.toHaveBeenCalled();
  });

  it('preserves the execution timeout and bounds the wait for stalled sockets', async () => {
    const { signals, server, close, force, submit } = openSandbox();
    const pending = submit();
    await vi.advanceTimersByTimeAsync(0);
    signals.emit('SIGINT');
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(pending.writeHead).toHaveBeenCalledWith(422, expect.anything());
    expect(vi.mocked(Worker).mock.instances[0]!.terminate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2499);
    expect(force).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(force).toHaveBeenCalledTimes(1);
    server.emit('close');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes signal handlers on a normal server close', () => {
    const { signals, server, close } = openSandbox();
    expect(signals.listenerCount('SIGTERM')).toBe(1);
    server.emit('close');
    signals.emit('SIGINT');
    signals.emit('SIGTERM');
    expect(close).not.toHaveBeenCalled();
    expect(signals.listenerCount('SIGTERM')).toBe(0);
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });
});
