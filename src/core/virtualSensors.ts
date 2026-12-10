import type { SensorId, SensorReading, VirtualSensorReading } from './types';

function safeNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Computes the 3 EVS (Estimated Virtual Sensors) defined by the LFR-4G HMI spec.
 * Strictly advisory-only: these readings NEVER trigger safety alarms or SCRAM.
 */
export function computeVirtualSensors(
  readings: Record<SensorId, SensorReading>
): VirtualSensorReading[] {
  const coreTemp = readings.CORE_TEMP?.value;
  const secFlow = readings.SEC_FLOW?.value;
  const primPress = readings.PRIM_PRESS?.value;
  const pumpA = readings.PUMP_A?.value;
  const pumpB = readings.PUMP_B?.value;

  const coreBottom: VirtualSensorReading = (() => {
    try {
      const t = safeNumber(coreTemp, NaN);
      const f = safeNumber(secFlow, NaN);
      if (!Number.isFinite(t) || !Number.isFinite(f)) {
        throw new Error('Missing input sensor');
      }
      const val = t * (1 + 0.05 * (1 - f / 4000));
      return {
        id: 'V-CORE-BOTTOM',
        tag: 'V-T-CORE-BOT-01',
        label: 'Core Bottom Temp (Est)',
        value: Number(val.toFixed(1)),
        unit: '°C',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: 'T_core · (1 + 0.05·(1 - F_sec/4000))',
      };
    } catch (err) {
      return {
        id: 'V-CORE-BOTTOM',
        tag: 'V-T-CORE-BOT-01',
        label: 'Core Bottom Temp (Est)',
        value: 0,
        unit: '°C',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: 'T_core · (1 + 0.05·(1 - F_sec/4000))',
        error: err instanceof Error ? err.message : 'Eval error',
      };
    }
  })();

  const vesselStress: VirtualSensorReading = (() => {
    try {
      const t = safeNumber(coreTemp, NaN);
      const p = safeNumber(primPress, NaN);
      if (!Number.isFinite(t) || !Number.isFinite(p)) {
        throw new Error('Missing input sensor');
      }
      const val = Math.max(0, (t - 25) * 0.18 + p * 0.3);
      return {
        id: 'V-VESSEL-STRESS',
        tag: 'V-S-VESSEL-01',
        label: 'RPV Thermal Stress (Est)',
        value: Number(val.toFixed(1)),
        unit: 'MPa',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: '(T_core - 25)·0.18 + P_pri·0.30',
      };
    } catch (err) {
      return {
        id: 'V-VESSEL-STRESS',
        tag: 'V-S-VESSEL-01',
        label: 'RPV Thermal Stress (Est)',
        value: 0,
        unit: 'MPa',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: '(T_core - 25)·0.18 + P_pri·0.30',
        error: err instanceof Error ? err.message : 'Eval error',
      };
    }
  })();

  const leadVelocity: VirtualSensorReading = (() => {
    try {
      const a = safeNumber(pumpA, NaN);
      const b = safeNumber(pumpB, NaN);
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        throw new Error('Missing input sensor');
      }
      const val = Math.max(0, ((a + b) / 7200) * 2.5);
      return {
        id: 'V-LEAD-VELOCITY',
        tag: 'V-F-PB-01',
        label: 'Lead Pool Velocity (Est)',
        value: Number(val.toFixed(2)),
        unit: 'm/s',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: '((RPM_A + RPM_B) / 7200) · 2.5',
      };
    } catch (err) {
      return {
        id: 'V-LEAD-VELOCITY',
        tag: 'V-F-PB-01',
        label: 'Lead Pool Velocity (Est)',
        value: 0,
        unit: 'm/s',
        provenance: 'VIRTUAL',
        advisoryOnly: true,
        formulaLabel: '((RPM_A + RPM_B) / 7200) · 2.5',
        error: err instanceof Error ? err.message : 'Eval error',
      };
    }
  })();

  return [coreBottom, vesselStress, leadVelocity];
}
