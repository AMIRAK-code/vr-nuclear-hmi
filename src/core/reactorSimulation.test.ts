import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AlarmEngine } from './alarmEngine';
import { ROLE_PERMISSIONS, SENSOR_CONFIGS, SENSOR_ORDER, formatSensorValue } from './config';
import { computePrediction, formatTimeToTrip } from './predictor';
import { ReactorSimulation } from './reactorSimulation';
import { computeVirtualSensors } from './virtualSensors';

describe('LFR-4G Reactor Simulation & HMI Core', () => {
  it('exposes exactly 16 physical sensors and 3 authoritative RBAC roles (OL, OD, AS)', () => {
    assert.equal(SENSOR_ORDER.length, 16);
    assert.deepEqual(Object.keys(ROLE_PERMISSIONS).sort(), ['AS', 'OD', 'OL']);
    assert.equal(SENSOR_CONFIGS.CORE_TEMP.tripHigh, 1200);
    assert.equal(SENSOR_CONFIGS.PRIM_PRESS.tripHigh, 250);
  });

  it('maintains stable nominal operation with zero active alarms at startup', () => {
    const sim = new ReactorSimulation({ seed: 1001, startTimeMs: 1_700_000_000_000 });
    const snap = sim.getSnapshot();
    assert.equal(snap.plantStatus, 'NOMINAL');
    assert.equal(snap.alarms.activeCount, 0);
    assert.equal(snap.virtualSensors.length, 3);
    assert.ok(snap.readings.CORE_TEMP.value > 1000 && snap.readings.CORE_TEMP.value < 1090);
    assert.ok(snap.readings.PUMP_A.value > 3100);
    assert.ok(snap.predictions.CORE_TEMP.ready);
  });

  it('couples control rod withdrawal to neutron flux and core temperature', () => {
    const sim = new ReactorSimulation({ seed: 2002, initialRole: 'OD' });
    const initialTemp = sim.getSnapshot().readings.CORE_TEMP.value;
    const res = sim.setRodTarget(92);
    assert.equal(res.allowed, true);

    for (let i = 0; i < 20; i++) sim.step();
    const after = sim.getSnapshot();
    assert.ok(after.readings.ROD_POS.value > 85);
    assert.ok(after.readings.NEUTRON_FLUX.value > 3.7);
    assert.ok(after.readings.CORE_TEMP.value > initialTemp + 30);
  });

  it('enforces RBAC boundaries for OL, OD, and AS', () => {
    const sim = new ReactorSimulation({ seed: 3003, initialRole: 'OL' });

    // OL cannot adjust rods, trigger scenarios, shelve alarms, SCRAM, or reset interlocks
    assert.equal(sim.setRodTarget(80).allowed, false);
    assert.equal(sim.setScenario('thermal_escalation').allowed, false);
    assert.equal(sim.shelveNonCriticalAlarms().allowed, false);
    assert.equal(sim.triggerScram().allowed, false);
    assert.equal(sim.resetInterlocks().allowed, false);

    // OD can adjust rods, inject scenarios, and SCRAM, but cannot reset interlocks
    sim.setRole('OD');
    assert.equal(sim.setRodTarget(75).allowed, true);
    assert.equal(sim.setScenario('pump_fault').allowed, true);
    assert.equal(sim.triggerScram('Test SCRAM').allowed, true);
    assert.equal(sim.setRodTarget(70).allowed, false); // blocked during SCRAM
    assert.equal(sim.resetInterlocks().allowed, false);

    // AS can reset interlocks and recover to nominal
    sim.setRole('AS');
    assert.equal(sim.resetInterlocks().allowed, true);
    const recovered = sim.getSnapshot();
    assert.equal(recovered.scramActive, false);
    assert.equal(recovered.plantStatus, 'NOMINAL');
  });

  it('triggers P1 thermal alarms and predictive Time-to-Trip during thermal escalation', () => {
    const sim = new ReactorSimulation({ seed: 4004, initialRole: 'OD' });
    sim.setScenario('thermal_escalation');

    let sawCountdown = false;
    let sawCritical = false;
    for (let i = 0; i < 35; i++) {
      const snap = sim.step();
      if (
        snap.predictions.CORE_TEMP.timeToTripSec !== null &&
        snap.predictions.CORE_TEMP.timeToTripSec > 0
      ) {
        sawCountdown = true;
      }
      if (snap.plantStatus === 'CRITICAL') {
        sawCritical = true;
      }
    }

    const finalSnap = sim.getSnapshot();
    assert.equal(sawCountdown, true);
    assert.equal(sawCritical, true);
    assert.ok(finalSnap.alarms.p1Count >= 1);
    assert.ok(finalSnap.alarms.firstOutId !== null);
  });

  it('never produces NaN or Infinity in linear-regression predictor and handles cold start', () => {
    const cold = computePrediction('CORE_TEMP', [1045, 1046, 1047], 1200, 900, 0.8);
    assert.equal(cold.ready, false);
    assert.equal(cold.timeToTripSec, null);
    assert.match(cold.statusLabel, /BUFFERING/);

    const flat = computePrediction(
      'CORE_TEMP',
      Array.from({ length: 15 }, () => 1045),
      1200,
      900,
      0.8
    );
    assert.equal(flat.ready, true);
    assert.equal(flat.timeToTripSec, null);
    assert.equal(flat.statusLabel, 'SAFE');

    const rising = computePrediction(
      'CORE_TEMP',
      Array.from({ length: 15 }, (_, i) => 1050 + i * 5),
      1200,
      900,
      0.8
    );
    assert.equal(rising.ready, true);
    assert.ok(rising.timeToTripSec !== null && Number.isFinite(rising.timeToTripSec));
    assert.equal(rising.tripDirection, 'high');
    assert.equal(formatTimeToTrip(Infinity), 'SAFE');
    assert.equal(formatTimeToTrip(65), '01:05');
  });

  it('computes EVS virtual sensors as strictly advisory-only and isolated from errors', () => {
    const sim = new ReactorSimulation({ seed: 5005 });
    const readings = sim.getSnapshot().readings;
    const evs = computeVirtualSensors(readings);
    assert.equal(evs.length, 3);
    for (const v of evs) {
      assert.equal(v.provenance, 'VIRTUAL');
      assert.equal(v.advisoryOnly, true);
      assert.ok(Number.isFinite(v.value));
    }

    // Pump fault drops lead velocity visibly
    sim.setScenario('pump_fault');
    for (let i = 0; i < 12; i++) sim.step();
    const faultEvs = sim.getSnapshot().virtualSensors;
    const nominalVel = evs.find((v) => v.id === 'V-LEAD-VELOCITY')!.value;
    const faultVel = faultEvs.find((v) => v.id === 'V-LEAD-VELOCITY')!.value;
    assert.ok(faultVel < nominalVel * 0.7);
  });

  it('latches First-Out alarm, blocks P1 shelving, and preserves P1 during alarm flood', () => {
    const engine = new AlarmEngine();
    const sim = new ReactorSimulation({ seed: 6006 });
    const baseReadings = sim.getSnapshot().readings;

    // Trigger 10+ alarm events in rapid succession to induce ISA-18.2 flood
    const now = 1_700_000_100_000;
    const hotReadings = structuredClone(baseReadings);
    hotReadings.CORE_TEMP.value = 1230; // P1
    hotReadings.COOLANT_IN.value = 635; // P2
    hotReadings.COOLANT_OUT.value = 920; // P2
    hotReadings.SG_INLET.value = 565; // P2
    hotReadings.STEAM_PRESS.value = 186; // P2
    hotReadings.TURBINE_RPM.value = 3240; // P2
    hotReadings.SEC_FLOW.value = 3260; // P2
    hotReadings.LEAD_LEVEL.value = 85; // P2
    hotReadings.FUEL_BURNUP.value = 60.5; // P3
    hotReadings.GRID_OUT.value = 520; // P3

    const summary = engine.evaluate(hotReadings, now, false);
    assert.equal(summary.floodActive, true);
    assert.ok(summary.suppressedCount > 0);
    // P1 critical alarm must still be visible and unshelvable
    const p1 = summary.alarms.find((a) => a.sensorId === 'CORE_TEMP');
    assert.ok(p1);
    assert.equal(p1.firstOut, true);
    assert.equal(engine.shelve('CORE_TEMP', now), false);
    assert.equal(engine.shelve('COOLANT_IN', now), true);
  });

  it('retains last known values marked STALE during OFFLINE graceful degradation', () => {
    const sim = new ReactorSimulation({ seed: 7007, initialRole: 'AS' });
    const before = sim.getSnapshot().readings.CORE_TEMP.value;
    sim.setConnectionState('OFFLINE');
    const after = sim.step();
    assert.equal(after.connectionState, 'OFFLINE');
    assert.equal(after.readings.CORE_TEMP.provenance, 'STALE');
    assert.equal(after.readings.CORE_TEMP.health, 'stale');
    assert.equal(after.readings.CORE_TEMP.value, before);
  });

  it('converts metric and imperial units cleanly', () => {
    const c = formatSensorValue('CORE_TEMP', 1000, 'metric');
    const f = formatSensorValue('CORE_TEMP', 1000, 'imperial');
    assert.equal(c.formatted, '1000.0');
    assert.equal(c.unit, '°C');
    assert.equal(f.formatted, '1832.0');
    assert.equal(f.unit, '°F');
  });
});
