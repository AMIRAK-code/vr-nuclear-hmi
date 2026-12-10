import { SENSOR_CONFIGS, SENSOR_ORDER } from './config';
import type {
  AlarmPriority,
  AlarmRecord,
  AlarmSummary,
  SensorId,
  SensorReading,
} from './types';

const FIRST_OUT_WINDOW_MS = 500;
const FLOOD_WINDOW_MS = 60_000;
const FLOOD_THRESHOLD = 10;
const DEFAULT_SHELF_DURATION_MS = 5 * 60_000;

const PRIORITY_RANK: Record<AlarmPriority, number> = {
  P1: 0,
  P2: 1,
  P3: 2,
};

/**
 * Pure ISA-18.2 Alarm Manager:
 * - Evaluates physical sensors only (virtual sensors never generate safety alarms)
 * - Latches First-Out root cause alarm in cascade events
 * - Supports Acknowledge, timed Shelving, and Flood suppression (P1 always visible)
 */
export class AlarmEngine {
  private readonly records = new Map<string, AlarmRecord>();
  private readonly triggerTimestampsMs: number[] = [];
  private firstOutId: string | null = null;
  private cascadeStartMs: number | null = null;

  evaluate(
    readings: Record<SensorId, SensorReading>,
    nowMs: number,
    scramActive: boolean
  ): AlarmSummary {
    for (const sensorId of SENSOR_ORDER) {
      const cfg = SENSOR_CONFIGS[sensorId];
      const reading = readings[sensorId];
      if (!reading || !Number.isFinite(reading.value)) continue;

      // During SCRAM, expected low rod position / neutron flux / turbine / grid drop
      // are normal shutdown states rather than separate fault alarms.
      const suppressShutdownLow =
        scramActive &&
        (sensorId === 'ROD_POS' ||
          sensorId === 'NEUTRON_FLUX' ||
          sensorId === 'TURBINE_RPM' ||
          sensorId === 'GRID_OUT' ||
          sensorId === 'STEAM_PRESS');

      const highTrip = reading.value >= cfg.tripHigh;
      const lowTrip = !suppressShutdownLow && reading.value <= cfg.tripLow;
      const highWarn = !highTrip && reading.value >= cfg.nominalHigh;
      const lowWarn =
        !lowTrip && !suppressShutdownLow && reading.value <= cfg.nominalLow;

      const alarmId = `${sensorId}`;
      const existing = this.records.get(alarmId);

      // Expire shelved state if past deadline
      if (existing && existing.shelvedUntilMs !== null && nowMs >= existing.shelvedUntilMs) {
        existing.shelvedUntilMs = null;
      }

      if (highTrip || lowTrip || highWarn || lowWarn) {
        const isTrip = highTrip || lowTrip;
        const priority: AlarmPriority = isTrip
          ? cfg.priority
          : cfg.priority === 'P1'
            ? 'P2'
            : 'P3';
        const limit = highTrip
          ? cfg.tripHigh
          : lowTrip
            ? cfg.tripLow
            : highWarn
              ? cfg.nominalHigh
              : cfg.nominalLow;
        const direction = highTrip || highWarn ? 'HIGH' : 'LOW';
        const severityWord = isTrip ? 'TRIP' : 'WARN';
        const message = `${cfg.tag} ${direction} ${severityWord} (${reading.value.toFixed(cfg.decimals)} ${cfg.unit})`;

        if (!existing || !existing.active) {
          this.triggerTimestampsMs.push(nowMs);
          let isFirstOut = false;
          if (this.firstOutId === null) {
            this.firstOutId = alarmId;
            this.cascadeStartMs = nowMs;
            isFirstOut = true;
          } else if (
            this.cascadeStartMs !== null &&
            nowMs - this.cascadeStartMs <= FIRST_OUT_WINDOW_MS &&
            this.firstOutId === alarmId
          ) {
            isFirstOut = true;
          }

          this.records.set(alarmId, {
            id: alarmId,
            sensorId,
            tag: cfg.tag,
            label: cfg.shortLabel,
            priority,
            message,
            value: reading.value,
            limit,
            unit: cfg.unit,
            active: true,
            acknowledged: false,
            firstOut: isFirstOut,
            shelvedUntilMs: existing?.shelvedUntilMs ?? null,
            triggeredAtMs: nowMs,
            acknowledgedAtMs: null,
          });
        } else {
          // Escalate priority & unacknowledge if transitioning from warning to trip
          if (PRIORITY_RANK[priority] < PRIORITY_RANK[existing.priority]) {
            existing.priority = priority;
            existing.acknowledged = false;
            existing.acknowledgedAtMs = null;
          }
          existing.value = reading.value;
          existing.limit = limit;
          existing.message = message;
        }
      } else if (existing && existing.active) {
        existing.active = false;
        if (existing.acknowledged) {
          this.records.delete(alarmId);
        }
      }
    }

    // Clear First-Out latch once all active alarms return to normal
    const anyActive = Array.from(this.records.values()).some((a) => a.active);
    if (!anyActive) {
      this.firstOutId = null;
      this.cascadeStartMs = null;
    }

    return this.getSummary(nowMs);
  }

  acknowledge(alarmId: string, nowMs: number): boolean {
    const rec = this.records.get(alarmId);
    if (!rec) return false;
    rec.acknowledged = true;
    rec.acknowledgedAtMs = nowMs;
    if (!rec.active) {
      this.records.delete(alarmId);
    }
    return true;
  }

  acknowledgeAll(nowMs: number): number {
    let count = 0;
    for (const [id, rec] of this.records.entries()) {
      if (!rec.acknowledged) {
        rec.acknowledged = true;
        rec.acknowledgedAtMs = nowMs;
        count++;
      }
      if (!rec.active) {
        this.records.delete(id);
      }
    }
    return count;
  }

  shelve(alarmId: string, nowMs: number, durationMs = DEFAULT_SHELF_DURATION_MS): boolean {
    const rec = this.records.get(alarmId);
    if (!rec) return false;
    // ISA-18.2 safety rule: P1 Critical alarms cannot be shelved
    if (rec.priority === 'P1') return false;
    rec.shelvedUntilMs = nowMs + durationMs;
    return true;
  }

  shelveNonCritical(nowMs: number, durationMs = DEFAULT_SHELF_DURATION_MS): number {
    let count = 0;
    for (const rec of this.records.values()) {
      if (rec.active && rec.priority !== 'P1' && rec.shelvedUntilMs === null) {
        rec.shelvedUntilMs = nowMs + durationMs;
        count++;
      }
    }
    return count;
  }

  clearAll(): void {
    this.records.clear();
    this.triggerTimestampsMs.length = 0;
    this.firstOutId = null;
    this.cascadeStartMs = null;
  }

  getSummary(nowMs: number): AlarmSummary {
    // Prune flood window
    while (
      this.triggerTimestampsMs.length > 0 &&
      nowMs - this.triggerTimestampsMs[0] > FLOOD_WINDOW_MS
    ) {
      this.triggerTimestampsMs.shift();
    }

    const floodActive = this.triggerTimestampsMs.length >= FLOOD_THRESHOLD;

    const all = Array.from(this.records.values()).sort((a, b) => {
      if (a.firstOut !== b.firstOut) return a.firstOut ? -1 : 1;
      if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      }
      return b.triggeredAtMs - a.triggeredAtMs;
    });

    let activeCount = 0;
    let unackedCount = 0;
    let p1Count = 0;
    let p2Count = 0;
    let p3Count = 0;
    let shelvedCount = 0;
    let suppressedCount = 0;

    const visible: AlarmRecord[] = [];
    for (const rec of all) {
      const isShelved = rec.shelvedUntilMs !== null && nowMs < rec.shelvedUntilMs;
      if (isShelved) {
        shelvedCount++;
      }
      if (rec.active) {
        activeCount++;
        if (rec.priority === 'P1') p1Count++;
        else if (rec.priority === 'P2') p2Count++;
        else p3Count++;
      }
      if (!rec.acknowledged && !isShelved) {
        unackedCount++;
      }

      // During alarm flood, P1 critical alarms always stay visible; lower-priority non-first-out are suppressed
      if (floodActive && rec.priority !== 'P1' && !rec.firstOut) {
        suppressedCount++;
        continue;
      }

      visible.push({ ...rec });
    }

    return {
      alarms: visible,
      activeCount,
      unackedCount,
      p1Count,
      p2Count,
      p3Count,
      shelvedCount,
      floodActive,
      suppressedCount,
      firstOutId: this.firstOutId,
    };
  }
}
