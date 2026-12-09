import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MAINTENANCE_INTERVAL_MS,
  MAINTENANCE_INTERVAL_ENV,
  MAINTENANCE_LOOP_ENV,
  MIN_MAINTENANCE_INTERVAL_MS,
  maintenanceLoopConfig,
  startMaintenanceLoop,
} from '../../apps/desktop/src/server/maintenance-loop';

function hostWith(service?: unknown) {
  return {
    ctx: {
      get: (key: string) => (key === 'maintenance' ? service : undefined),
    },
  } as any;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('desktop maintenance loop config', () => {
  it('is off by default with a one-minute interval', () => {
    expect(maintenanceLoopConfig({})).toEqual({
      enabled: false,
      intervalMs: DEFAULT_MAINTENANCE_INTERVAL_MS,
    });
  });

  it('accepts common true values and ignores false values', () => {
    for (const value of ['1', 'true', 'YES', 'on']) {
      expect(maintenanceLoopConfig({ [MAINTENANCE_LOOP_ENV]: value }).enabled).toBe(true);
    }
    for (const value of ['0', 'false', 'no', 'off', '']) {
      expect(maintenanceLoopConfig({ [MAINTENANCE_LOOP_ENV]: value }).enabled).toBe(false);
    }
  });

  it('parses the interval, enforces the minimum, and falls back on invalid values', () => {
    expect(
      maintenanceLoopConfig({ [MAINTENANCE_INTERVAL_ENV]: '15000' }).intervalMs
    ).toBe(15_000);
    expect(
      maintenanceLoopConfig({ [MAINTENANCE_INTERVAL_ENV]: '5000' }).intervalMs
    ).toBe(MIN_MAINTENANCE_INTERVAL_MS);
    expect(
      maintenanceLoopConfig({ [MAINTENANCE_INTERVAL_ENV]: 'not-a-number' }).intervalMs
    ).toBe(DEFAULT_MAINTENANCE_INTERVAL_MS);
    expect(
      maintenanceLoopConfig({ [MAINTENANCE_INTERVAL_ENV]: '-1' }).intervalMs
    ).toBe(DEFAULT_MAINTENANCE_INTERVAL_MS);
  });
});

describe('desktop maintenance loop wiring', () => {
  it('does not touch the scheduler when the loop is disabled', () => {
    const service = { startLoop: vi.fn(), stopLoop: vi.fn() };
    const started = startMaintenanceLoop(hostWith(service), {});

    expect(started).toMatchObject({ enabled: false });
    expect(service.startLoop).not.toHaveBeenCalled();
    started.stop();
    expect(service.stopLoop).not.toHaveBeenCalled();
  });

  it('starts and stops the scheduler loop when enabled', () => {
    const service = { startLoop: vi.fn(() => ({ running: true })), stopLoop: vi.fn() };
    const started = startMaintenanceLoop(hostWith(service), {
      [MAINTENANCE_LOOP_ENV]: '1',
      [MAINTENANCE_INTERVAL_ENV]: '15000',
    });

    expect(started).toMatchObject({ enabled: true, intervalMs: 15_000 });
    expect(service.startLoop).toHaveBeenCalledWith({
      intervalMs: 15_000,
      runImmediately: true,
    });
    started.stop();
    expect(service.stopLoop).toHaveBeenCalledTimes(1);
  });

  it('stays disabled when the scheduler service is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = startMaintenanceLoop(hostWith(undefined), {
      [MAINTENANCE_LOOP_ENV]: '1',
    });

    expect(started.enabled).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not mounted'));
  });

  it('stays disabled and logs when the scheduler refuses to start', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const service = {
      startLoop: vi.fn(() => {
        throw new Error('timer unavailable');
      }),
      stopLoop: vi.fn(),
    };
    const started = startMaintenanceLoop(hostWith(service), {
      [MAINTENANCE_LOOP_ENV]: '1',
    });

    expect(started.enabled).toBe(false);
    expect(started.stop).toBeTypeOf('function');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timer unavailable'));
  });
});
