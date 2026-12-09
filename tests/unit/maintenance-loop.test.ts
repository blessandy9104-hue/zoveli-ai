import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MAINTENANCE_INTERVAL_MS,
  MaintenanceLoop,
  MIN_MAINTENANCE_INTERVAL_MS,
} from '../../packages/scheduler/src/index';

function fakeTimers() {
  let callback: (() => void) | null = null;
  let handle: { unref: ReturnType<typeof vi.fn> } | null = null;
  const setInterval = vi.fn((fn: () => void, _ms: number) => {
    callback = fn;
    handle = { unref: vi.fn() };
    return handle;
  });
  const clearInterval = vi.fn(() => {
    callback = null;
  });
  return {
    setInterval,
    clearInterval,
    fire: () => callback?.(),
    handle: () => handle,
  };
}

describe('maintenance loop', () => {
  it('starts, unrefs the timer, and runs immediately by default', async () => {
    const timers = fakeTimers();
    let checks = 0;
    const loop = new MaintenanceLoop(
      async () => {
        checks += 1;
      },
      {
        now: () => 42,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
      }
    );

    const started = loop.start({ intervalMs: 5_000 });
    expect(started).toMatchObject({
      running: true,
      intervalMs: 5_000,
      inFlight: true,
      checks: 0,
      skipped: 0,
      lastCheckAt: null,
      lastCheckOk: null,
      lastError: null,
    });
    expect(timers.setInterval).toHaveBeenCalledTimes(1);
    expect(timers.handle()?.unref).toHaveBeenCalledTimes(1);

    await vi.waitFor(() => expect(loop.status().checks).toBe(1));
    expect(checks).toBe(1);
    expect(loop.status()).toEqual({
      running: true,
      intervalMs: 5_000,
      inFlight: false,
      checks: 1,
      skipped: 0,
      lastCheckAt: new Date(42).toISOString(),
      lastCheckOk: true,
      lastError: null,
    });
  });

  it('runs again when the interval fires and uses the default interval', async () => {
    const timers = fakeTimers();
    let checks = 0;
    const loop = new MaintenanceLoop(
      async () => {
        checks += 1;
      },
      {
        runImmediately: false,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
      }
    );

    const started = loop.start();
    expect(started.intervalMs).toBe(DEFAULT_MAINTENANCE_INTERVAL_MS);
    expect(checks).toBe(0);

    timers.fire();
    await vi.waitFor(() => expect(checks).toBe(1));
    timers.fire();
    await vi.waitFor(() => expect(checks).toBe(2));
    expect(loop.status().checks).toBe(2);
  });

  it('skips overlapping ticks instead of stacking work', async () => {
    const timers = fakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let checks = 0;
    const loop = new MaintenanceLoop(
      async () => {
        checks += 1;
        await gate;
      },
      {
        runImmediately: false,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
      }
    );
    loop.start({ intervalMs: MIN_MAINTENANCE_INTERVAL_MS });

    timers.fire();
    timers.fire();
    timers.fire();
    expect(checks).toBe(1);
    expect(loop.status()).toMatchObject({
      inFlight: true,
      checks: 0,
      skipped: 2,
    });

    release();
    await vi.waitFor(() => expect(loop.status().checks).toBe(1));
    expect(loop.status()).toMatchObject({
      inFlight: false,
      checks: 1,
      skipped: 2,
      lastCheckOk: true,
    });
  });

  it('records errors without throwing or stopping the timer', async () => {
    const timers = fakeTimers();
    const onError = vi.fn();
    const loop = new MaintenanceLoop(
      async () => {
        throw new Error('boom');
      },
      {
        now: () => 7,
        onError,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
      }
    );

    loop.start({ intervalMs: 1_000 });
    await vi.waitFor(() => expect(loop.status().lastCheckOk).toBe(false));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(loop.status()).toMatchObject({
      running: true,
      lastCheckAt: new Date(7).toISOString(),
      lastCheckOk: false,
      lastError: 'boom',
    });
  });

  it('stops idempotently and ignores later timer fires', async () => {
    const timers = fakeTimers();
    let checks = 0;
    const loop = new MaintenanceLoop(
      async () => {
        checks += 1;
      },
      {
        runImmediately: false,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
      }
    );
    loop.start({ intervalMs: 1_000 });

    const stopped = loop.stop();
    expect(stopped.running).toBe(false);
    expect(timers.clearInterval).toHaveBeenCalledTimes(1);
    timers.fire();
    await Promise.resolve();
    expect(checks).toBe(0);

    loop.stop();
    expect(timers.clearInterval).toHaveBeenCalledTimes(1);
  });

  it('is idempotent while running and rejects an unsafe interval', () => {
    const timers = fakeTimers();
    const loop = new MaintenanceLoop(async () => {}, {
      runImmediately: false,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
    });

    loop.start({ intervalMs: 1_000 });
    loop.start({ intervalMs: 2_000 });
    expect(timers.setInterval).toHaveBeenCalledTimes(1);
    expect(loop.status().intervalMs).toBe(1_000);

    loop.stop();
    expect(() => loop.start({ intervalMs: 10 })).toThrow(/at least/);
    expect(loop.status().running).toBe(false);
    expect(loop.status().intervalMs).toBe(1_000);
  });
});
