/**
 * Opt-in automatic maintenance for the desktop server.
 *
 * The scheduler owns the maintenance catalog and the read-only tick. This
 * module only decides whether the long-running desktop process should call it
 * on an interval. The loop can never run a mutating job: it calls
 * `maintenance_tick`, which reports due mutating jobs without running them.
 */
import type { ZoveliHost } from '@zoveli/host';

export const MAINTENANCE_LOOP_ENV = 'ZOVELI_MAINTENANCE_LOOP';
export const MAINTENANCE_INTERVAL_ENV = 'ZOVELI_MAINTENANCE_INTERVAL_MS';
export const DEFAULT_MAINTENANCE_INTERVAL_MS = 60_000;
export const MIN_MAINTENANCE_INTERVAL_MS = 10_000;

export interface MaintenanceLoopConfig {
  enabled: boolean;
  intervalMs: number;
}

export interface StartedMaintenanceLoop {
  enabled: boolean;
  intervalMs: number;
  stop: () => void;
}

/** The scheduler service shape this module needs; the desktop stays decoupled. */
interface MaintenanceLoopService {
  startLoop: (options: { intervalMs: number; runImmediately?: boolean }) => unknown;
  stopLoop: () => unknown;
}

function enabledValue(value: string | undefined): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function intervalValue(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAINTENANCE_INTERVAL_MS;
  return Math.max(MIN_MAINTENANCE_INTERVAL_MS, Math.floor(parsed));
}

export function maintenanceLoopConfig(
  env: Record<string, string | undefined> = process.env
): MaintenanceLoopConfig {
  return {
    enabled: enabledValue(env[MAINTENANCE_LOOP_ENV]),
    intervalMs: intervalValue(env[MAINTENANCE_INTERVAL_ENV]),
  };
}

/**
 * Start the opt-in loop when enabled and when the scheduler service exists.
 * Returns a disabled no-op otherwise; the desktop still starts normally.
 */
export function startMaintenanceLoop(
  host: ZoveliHost,
  env: Record<string, string | undefined> = process.env
): StartedMaintenanceLoop {
  const config = maintenanceLoopConfig(env);
  const disabled: StartedMaintenanceLoop = {
    enabled: false,
    intervalMs: config.intervalMs,
    stop: () => {},
  };
  if (!config.enabled) return disabled;

  const service = host.ctx.get?.('maintenance') as MaintenanceLoopService | undefined;
  if (
    !service ||
    typeof service.startLoop !== 'function' ||
    typeof service.stopLoop !== 'function'
  ) {
    console.warn(
      '[zoveli-desktop] ZOVELI_MAINTENANCE_LOOP is set but the scheduler maintenance service is not mounted; the loop is disabled.'
    );
    return disabled;
  }

  try {
    service.startLoop({ intervalMs: config.intervalMs, runImmediately: true });
    console.log(
      `[zoveli-desktop] maintenance loop enabled every ${config.intervalMs} ms (read-only jobs only)`
    );
    return {
      enabled: true,
      intervalMs: config.intervalMs,
      stop: () => {
        try {
          service.stopLoop();
        } catch (error) {
          console.warn(
            `[zoveli-desktop] could not stop the maintenance loop: ${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      },
    };
  } catch (error) {
    console.warn(
      `[zoveli-desktop] could not start the maintenance loop: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    return disabled;
  }
}
