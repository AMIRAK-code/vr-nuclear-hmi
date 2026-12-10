import { AlarmEngine } from './alarmEngine';
import { ROLE_PERMISSIONS, SENSOR_CONFIGS, SENSOR_ORDER } from './config';
import { computePrediction } from './predictor';
import type {
  AuditEntry,
  ConnectionState,
  PlantStatus,
  ReactorSnapshot,
  RoleId,
  ScenarioId,
  SensorHealth,
  SensorId,
  SensorProvenance,
  SensorReading,
  UnitSystem,
} from './types';
import { computeVirtualSensors } from './virtualSensors';

const HISTORY_LIMIT = 120;
const TICK_INTERVAL_SEC = 0.8;
const MAX_AUDIT_ENTRIES = 60;

/**
 * Deterministic pseudo-random generator (Mulberry32) so tests and simulations
 * are reproducible while producing natural sensor micro-fluctuations.
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function approach(current: number, target: number, rate: number): number {
  return current + (target - current) * rate;
}

export interface ActionResult {
  allowed: boolean;
  message: string;
}

/**
 * Pure physics-coupled LFR-4G Lead-Cooled Fast Reactor simulation & HMI state
 * controller. Zero Three.js or DOM dependencies so it is 100% unit-testable.
 */
export class ReactorSimulation {
  private readonly rng: () => number;
  private readonly alarmEngine = new AlarmEngine();
  private readonly values: Record<SensorId, number>;
  private readonly history: Record<SensorId, number[]>;
  private readonly auditLog: AuditEntry[] = [];

  private tickCount = 0;
  private elapsedSec = 0;
  private nowMs: number;
  private auditSeq = 1;

  private role: RoleId = 'OD';
  private scenario: ScenarioId = 'nominal';
  private scenarioElapsedSec = 0;
  private connectionState: ConnectionState = 'SIMULATION';
  private scramActive = false;
  private scramReason: string | null = null;
  private rodTargetPct = SENSOR_CONFIGS.ROD_POS.nominalStart;
  private xrayEnabled = false;
  private predictionEnabled = true;
  private unitSystem: UnitSystem = 'metric';

  constructor(options?: { seed?: number; startTimeMs?: number; initialRole?: RoleId }) {
    this.rng = createRng(options?.seed ?? 42071);
    this.nowMs = options?.startTimeMs ?? Date.now();
    this.role = options?.initialRole ?? 'OD';

    this.values = {} as Record<SensorId, number>;
    this.history = {} as Record<SensorId, number[]>;

    for (const id of SENSOR_ORDER) {
      const start = SENSOR_CONFIGS[id].nominalStart;
      this.values[id] = start;
      this.history[id] = [start];
    }

    // Pre-seed 12 nominal history points so charts & predictor start smoothly
    // with a realistic stable baseline immediately on launch.
    for (let i = 0; i < 12; i++) {
      this.step(TICK_INTERVAL_SEC);
    }

    this.recordAudit('SYSTEM_INIT', 'LFR-4G Unit 4 Digital Twin connected (SIMULATION)', true);
  }

  private nextNoise(amp: number): number {
    return (this.rng() * 2 - 1) * amp;
  }

  private recordAudit(action: string, detail: string, allowed: boolean): void {
    this.auditLog.unshift({
      id: this.auditSeq++,
      timestampMs: this.nowMs,
      role: this.role,
      action,
      detail,
      allowed,
    });
    if (this.auditLog.length > MAX_AUDIT_ENTRIES) {
      this.auditLog.length = MAX_AUDIT_ENTRIES;
    }
  }

  setRole(role: RoleId): ActionResult {
    this.role = role;
    const perms = ROLE_PERMISSIONS[role];
    this.recordAudit('ROLE_SWITCH', `Active role set to ${role} (${perms.title})`, true);
    return { allowed: true, message: `Role switched to ${role} — ${perms.title}` };
  }

  setXrayEnabled(enabled: boolean): ActionResult {
    this.xrayEnabled = enabled;
    this.recordAudit('TWIN_XRAY', enabled ? 'Vessel X-Ray cutaway ON' : 'Vessel X-Ray cutaway OFF', true);
    return { allowed: true, message: enabled ? 'X-Ray cutaway enabled' : 'Opaque vessel restored' };
  }

  toggleXray(): ActionResult {
    return this.setXrayEnabled(!this.xrayEnabled);
  }

  setPredictionEnabled(enabled: boolean): ActionResult {
    this.predictionEnabled = enabled;
    this.recordAudit('TREND_PREDICT', enabled ? 'Predictive trend ghosting ON' : 'Predictive trend ghosting OFF', true);
    return { allowed: true, message: enabled ? 'Predictive ghosting ON' : 'Predictive ghosting OFF' };
  }

  togglePrediction(): ActionResult {
    return this.setPredictionEnabled(!this.predictionEnabled);
  }

  setUnitSystem(unitSystem: UnitSystem): ActionResult {
    this.unitSystem = unitSystem;
    this.recordAudit('UNIT_SYSTEM', `Display units set to ${unitSystem.toUpperCase()}`, true);
    return { allowed: true, message: `Units: ${unitSystem.toUpperCase()}` };
  }

  toggleUnitSystem(): ActionResult {
    return this.setUnitSystem(this.unitSystem === 'metric' ? 'imperial' : 'metric');
  }

  setConnectionState(state: ConnectionState): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canChangeConnectionMode) {
      const msg = `RBAC DENIED (${this.role}): Transport mode requires OD or AS`;
      this.recordAudit('TRANSPORT_MODE', msg, false);
      return { allowed: false, message: msg };
    }
    this.connectionState = state;
    this.recordAudit('TRANSPORT_MODE', `Telemetry transport switched to ${state}`, true);
    return { allowed: true, message: `Transport mode: ${state}` };
  }

  cycleConnectionState(): ActionResult {
    const order: ConnectionState[] = ['SIMULATION', 'LIVE', 'DEGRADED', 'OFFLINE'];
    const next = order[(order.indexOf(this.connectionState) + 1) % order.length];
    return this.setConnectionState(next);
  }

  setRodTarget(percent: number): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canControlRods) {
      const msg = `RBAC DENIED (${this.role}): Control rod adjustment requires OD or AS`;
      this.recordAudit('ROD_SETPOINT', msg, false);
      return { allowed: false, message: msg };
    }
    if (this.scramActive) {
      const msg = 'INTERLOCK BLOCKED: Cannot withdraw rods during active SCRAM';
      this.recordAudit('ROD_SETPOINT', msg, false);
      return { allowed: false, message: msg };
    }
    const clamped = clamp(Math.round(percent * 10) / 10, 5, 95);
    this.rodTargetPct = clamped;
    this.recordAudit('ROD_SETPOINT', `Control rod target set to ${clamped.toFixed(1)}%`, true);
    return { allowed: true, message: `Control rods targeting ${clamped.toFixed(1)}%` };
  }

  setScenario(scenario: ScenarioId): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canChangeScenario) {
      const msg = `RBAC DENIED (${this.role}): Scenario injection requires OD or AS`;
      this.recordAudit('SCENARIO', msg, false);
      return { allowed: false, message: msg };
    }
    this.scenario = scenario;
    this.scenarioElapsedSec = 0;

    if (scenario === 'nominal' && !this.scramActive) {
      this.rodTargetPct = SENSOR_CONFIGS.ROD_POS.nominalStart;
    } else if (scenario === 'thermal_escalation' && !this.scramActive) {
      this.rodTargetPct = 86;
    }

    const labels: Record<ScenarioId, string> = {
      nominal: 'Nominal Steady-State Operation',
      thermal_escalation: 'Thermal Escalation Fault',
      pump_fault: 'Primary Pump-A Loss of Flow',
      blackout: 'Station Blackout (Loss of Offsite Power)',
    };
    this.recordAudit('SCENARIO', `Scenario active: ${labels[scenario]}`, true);
    return { allowed: true, message: `Scenario: ${labels[scenario]}` };
  }

  triggerScram(reason = 'Manual Operator SCRAM'): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canTriggerScram) {
      const msg = `RBAC DENIED (${this.role}): SCRAM authority requires OD or AS`;
      this.recordAudit('SCRAM', msg, false);
      return { allowed: false, message: msg };
    }
    this.scramActive = true;
    this.scramReason = reason;
    this.rodTargetPct = 0;
    this.recordAudit('SCRAM', `EMERGENCY SCRAM EXECUTED — ${reason}`, true);
    return { allowed: true, message: `SCRAM ACTIVE: ${reason}` };
  }

  resetInterlocks(): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canResetInterlocks) {
      const msg = `RBAC DENIED (${this.role}): Interlock reset requires AS (System Admin)`;
      this.recordAudit('INTERLOCK_RESET', msg, false);
      return { allowed: false, message: msg };
    }
    this.scramActive = false;
    this.scramReason = null;
    this.scenario = 'nominal';
    this.scenarioElapsedSec = 0;
    this.rodTargetPct = SENSOR_CONFIGS.ROD_POS.nominalStart;

    for (const id of SENSOR_ORDER) {
      this.values[id] = SENSOR_CONFIGS[id].nominalStart;
    }
    this.alarmEngine.clearAll();
    this.recordAudit('INTERLOCK_RESET', 'Safety interlocks reset; plant returned to NOMINAL', true);
    return { allowed: true, message: 'Interlocks reset — Nominal operation restored' };
  }

  acknowledgeAlarm(alarmId: string): ActionResult {
    const ok = this.alarmEngine.acknowledge(alarmId, this.nowMs);
    if (ok) {
      this.recordAudit('ALARM_ACK', `Acknowledged alarm ${alarmId}`, true);
    }
    return {
      allowed: ok,
      message: ok ? `Acknowledged ${alarmId}` : `Alarm ${alarmId} not found`,
    };
  }

  acknowledgeAllAlarms(): ActionResult {
    const count = this.alarmEngine.acknowledgeAll(this.nowMs);
    this.recordAudit('ALARM_ACK_ALL', `Acknowledged ${count} active alarm(s)`, true);
    return {
      allowed: true,
      message: count > 0 ? `Acknowledged ${count} alarm(s)` : 'No unacknowledged alarms',
    };
  }

  shelveNonCriticalAlarms(): ActionResult {
    const perms = ROLE_PERMISSIONS[this.role];
    if (!perms.canShelveAlarms) {
      const msg = `RBAC DENIED (${this.role}): Alarm shelving requires OD or AS`;
      this.recordAudit('ALARM_SHELF', msg, false);
      return { allowed: false, message: msg };
    }
    const count = this.alarmEngine.shelveNonCritical(this.nowMs);
    this.recordAudit('ALARM_SHELF', `Shelved ${count} P2/P3 alarm(s) for 5 min (P1 never shelved)`, true);
    return {
      allowed: true,
      message: count > 0 ? `Shelved ${count} P2/P3 alarm(s)` : 'No shelvable P2/P3 alarms',
    };
  }

  /**
   * Advances reactor physics by dtSec (default 0.8s telemetry tick).
   * In OFFLINE mode, retains last known values without blanking UI (graceful degradation).
   */
  step(dtSec = TICK_INTERVAL_SEC): ReactorSnapshot {
    this.tickCount += 1;
    this.elapsedSec += dtSec;
    this.nowMs += Math.round(dtSec * 1000);

    // Graceful degradation: OFFLINE retains last known values marked STALE
    if (this.connectionState === 'OFFLINE') {
      return this.getSnapshot();
    }

    this.scenarioElapsedSec += dtSec;

    // 1. Control Rod Position (fast slam on SCRAM)
    const rodRate = this.scramActive ? 0.65 : 0.25;
    this.values.ROD_POS = clamp(
      approach(this.values.ROD_POS, this.scramActive ? 0 : this.rodTargetPct, rodRate) +
        (this.scramActive ? 0 : this.nextNoise(SENSOR_CONFIGS.ROD_POS.noiseAmp)),
      0,
      100
    );

    // 2. Primary Coolant Pumps & SCRAM Bus Voltage
    let targetPumpA = 3200;
    let targetPumpB = 3180;
    let targetScramV = 96.0;
    let targetLeadLevel = 94.2;

    if (this.scenario === 'pump_fault') {
      targetPumpA = 0;
      targetPumpB = 3420;
      targetLeadLevel = 89.2;
    } else if (this.scenario === 'blackout') {
      targetPumpA = 420;
      targetPumpB = 380;
      targetScramV = 28.0;
      targetLeadLevel = 90.4;
    } else if (this.scramActive) {
      // Decay heat removal keeps pumps spinning at pony-motor speed
      targetPumpA = 1650;
      targetPumpB = 1650;
      targetScramV = 12.0;
    }

    this.values.PUMP_A = clamp(
      approach(this.values.PUMP_A, targetPumpA, this.scenario === 'pump_fault' ? 0.35 : 0.2) +
        this.nextNoise(targetPumpA === 0 ? 0 : SENSOR_CONFIGS.PUMP_A.noiseAmp),
      0,
      3700
    );
    this.values.PUMP_B = clamp(
      approach(this.values.PUMP_B, targetPumpB, 0.2) +
        this.nextNoise(SENSOR_CONFIGS.PUMP_B.noiseAmp),
      0,
      3700
    );
    this.values.SCRAM_V = clamp(
      approach(this.values.SCRAM_V, targetScramV, 0.24) +
        this.nextNoise(SENSOR_CONFIGS.SCRAM_V.noiseAmp),
      0,
      160
    );
    this.values.LEAD_LEVEL = clamp(
      approach(this.values.LEAD_LEVEL, targetLeadLevel, 0.14) +
        this.nextNoise(SENSOR_CONFIGS.LEAD_LEVEL.noiseAmp),
      82,
      100
    );

    // 3. Neutron Flux coupled to Control Rod Position
    const rodFactor = this.values.ROD_POS / 68.0;
    let targetFlux = this.scramActive ? 0.12 : 3.42 * (0.28 + 0.72 * rodFactor);
    if (!this.scramActive && this.scenario === 'thermal_escalation') {
      targetFlux += Math.min(0.82, this.scenarioElapsedSec * 0.045);
    }
    this.values.NEUTRON_FLUX = clamp(
      approach(this.values.NEUTRON_FLUX, targetFlux, this.scramActive ? 0.45 : 0.25) +
        this.nextNoise(this.scramActive ? 0.005 : SENSOR_CONFIGS.NEUTRON_FLUX.noiseAmp),
      0.05,
      4.8
    );

    // 4. Core Temperature coupled to Neutron Flux and Pump Cooling
    const coolingRatio = clamp((this.values.PUMP_A + this.values.PUMP_B) / 6380, 0.18, 1.15);
    let targetCoreTemp: number;
    if (this.scramActive) {
      targetCoreTemp = 640 + (1 - coolingRatio) * 140;
    } else {
      const fluxRatio = this.values.NEUTRON_FLUX / 3.42;
      targetCoreTemp = 1045.2 * (0.62 + 0.38 * fluxRatio) + (1 - coolingRatio) * 215;
      if (this.scenario === 'thermal_escalation') {
        targetCoreTemp += Math.min(185, this.scenarioElapsedSec * 9.5);
      } else if (this.scenario === 'pump_fault') {
        targetCoreTemp += Math.min(135, this.scenarioElapsedSec * 6.0);
      } else if (this.scenario === 'blackout') {
        targetCoreTemp += Math.min(155, this.scenarioElapsedSec * 7.5);
      }
    }
    this.values.CORE_TEMP = clamp(
      approach(this.values.CORE_TEMP, targetCoreTemp, this.scramActive ? 0.16 : 0.18) +
        this.nextNoise(SENSOR_CONFIGS.CORE_TEMP.noiseAmp),
      350,
      1380
    );

    // 5. Primary Pressure & Coolant Loop Temperatures coupled to Core Temp
    const tempDelta = this.values.CORE_TEMP - 1045.2;
    const targetPress = this.scramActive
      ? 162.0
      : 214.8 + tempDelta * 0.22 + (1 - coolingRatio) * 18;
    this.values.PRIM_PRESS = clamp(
      approach(this.values.PRIM_PRESS, targetPress, 0.22) +
        this.nextNoise(SENSOR_CONFIGS.PRIM_PRESS.noiseAmp),
      110,
      290
    );

    const targetCoolantIn = this.scramActive ? 498.0 : 542.4 + tempDelta * 0.16;
    const targetCoolantOut = this.scramActive
      ? 610.0
      : 815.0 + tempDelta * 0.45 + (1 - coolingRatio) * 58;
    this.values.COOLANT_IN = clamp(
      approach(this.values.COOLANT_IN, targetCoolantIn, 0.18) +
        this.nextNoise(SENSOR_CONFIGS.COOLANT_IN.noiseAmp),
      420,
      680
    );
    this.values.COOLANT_OUT = clamp(
      approach(this.values.COOLANT_OUT, targetCoolantOut, 0.18) +
        this.nextNoise(SENSOR_CONFIGS.COOLANT_OUT.noiseAmp),
      520,
      980
    );

    // 6. Secondary Steam Loop & Electrical Grid Output
    const thermalPowerRatio = this.scramActive
      ? 0.08
      : clamp((this.values.CORE_TEMP - 500) / 545.2, 0.15, 1.25);

    const targetSecFlow =
      this.scenario === 'blackout'
        ? 1100
        : this.scramActive
          ? 1450
          : 2840 * clamp(coolingRatio, 0.55, 1.08);
    this.values.SEC_FLOW = clamp(
      approach(this.values.SEC_FLOW, targetSecFlow, 0.2) +
        this.nextNoise(SENSOR_CONFIGS.SEC_FLOW.noiseAmp),
      400,
      3400
    );

    const targetSgInlet = this.scramActive ? 360 : 480 + tempDelta * 0.28;
    this.values.SG_INLET = clamp(
      approach(this.values.SG_INLET, targetSgInlet, 0.18) +
        this.nextNoise(SENSOR_CONFIGS.SG_INLET.noiseAmp),
      300,
      590
    );

    const targetSteamPress = this.scramActive
      ? 92
      : 165 * clamp(0.65 + 0.35 * thermalPowerRatio, 0.5, 1.15);
    this.values.STEAM_PRESS = clamp(
      approach(this.values.STEAM_PRESS, targetSteamPress, 0.2) +
        this.nextNoise(SENSOR_CONFIGS.STEAM_PRESS.noiseAmp),
      60,
      205
    );

    const targetTurbine =
      this.scramActive || this.scenario === 'blackout'
        ? 450
        : 3000 * clamp(0.85 + 0.15 * thermalPowerRatio, 0.75, 1.08);
    this.values.TURBINE_RPM = clamp(
      approach(this.values.TURBINE_RPM, targetTurbine, 0.2) +
        this.nextNoise(SENSOR_CONFIGS.TURBINE_RPM.noiseAmp),
      0,
      3350
    );

    const targetGrid =
      this.scramActive || this.scenario === 'blackout'
        ? 0
        : 472.5 * clamp(thermalPowerRatio * (coolingRatio > 0.7 ? 1 : 0.78), 0, 1.12);
    this.values.GRID_OUT = clamp(
      approach(this.values.GRID_OUT, targetGrid, 0.22) +
        this.nextNoise(targetGrid === 0 ? 0 : SENSOR_CONFIGS.GRID_OUT.noiseAmp),
      0,
      540
    );

    // Slow monotonic burnup accumulation
    this.values.FUEL_BURNUP = clamp(
      this.values.FUEL_BURNUP + (this.scramActive ? 0 : 0.0004 * dtSec),
      0,
      60
    );

    // Record ring buffers
    for (const id of SENSOR_ORDER) {
      const buf = this.history[id];
      buf.push(this.values[id]);
      if (buf.length > HISTORY_LIMIT) {
        buf.shift();
      }
    }

    return this.getSnapshot();
  }

  private getProvenance(): SensorProvenance {
    if (this.connectionState === 'OFFLINE') return 'STALE';
    if (this.connectionState === 'LIVE') return 'LIVE';
    return 'SIM';
  }

  private computeHealth(id: SensorId, value: number): { health: SensorHealth; outOfRange: boolean } {
    if (this.connectionState === 'OFFLINE') {
      return { health: 'stale', outOfRange: false };
    }
    const cfg = SENSOR_CONFIGS[id];
    const suppressShutdownLow =
      this.scramActive &&
      (id === 'ROD_POS' ||
        id === 'NEUTRON_FLUX' ||
        id === 'TURBINE_RPM' ||
        id === 'GRID_OUT' ||
        id === 'STEAM_PRESS');

    if (value >= cfg.tripHigh || (!suppressShutdownLow && value <= cfg.tripLow)) {
      return { health: 'alarm', outOfRange: true };
    }
    if (value >= cfg.nominalHigh || (!suppressShutdownLow && value <= cfg.nominalLow)) {
      return { health: 'warning', outOfRange: false };
    }
    return { health: 'nominal', outOfRange: false };
  }

  getSnapshot(): ReactorSnapshot {
    const provenance = this.getProvenance();
    const readings = {} as Record<SensorId, SensorReading>;
    const historyCopy = {} as Record<SensorId, number[]>;

    for (const id of SENSOR_ORDER) {
      const cfg = SENSOR_CONFIGS[id];
      const val = this.values[id];
      const { health, outOfRange } = this.computeHealth(id, val);
      readings[id] = {
        id,
        tag: cfg.tag,
        value: val,
        unit: cfg.unit,
        provenance,
        health,
        outOfRange,
        timestampMs: this.nowMs,
      };
      historyCopy[id] = [...this.history[id]];
    }

    const virtualSensors = computeVirtualSensors(readings);
    const alarms = this.alarmEngine.evaluate(readings, this.nowMs, this.scramActive);

    const corePred = computePrediction(
      'CORE_TEMP',
      this.history.CORE_TEMP,
      SENSOR_CONFIGS.CORE_TEMP.tripHigh,
      SENSOR_CONFIGS.CORE_TEMP.tripLow,
      TICK_INTERVAL_SEC
    );
    const pressPred = computePrediction(
      'PRIM_PRESS',
      this.history.PRIM_PRESS,
      SENSOR_CONFIGS.PRIM_PRESS.tripHigh,
      SENSOR_CONFIGS.PRIM_PRESS.tripLow,
      TICK_INTERVAL_SEC
    );

    let plantStatus: PlantStatus = 'NOMINAL';
    if (this.scramActive) {
      plantStatus = 'SCRAM';
    } else if (alarms.p1Count > 0) {
      plantStatus = 'CRITICAL';
    } else if (alarms.p2Count > 0 || alarms.p3Count > 0 || this.connectionState === 'DEGRADED') {
      plantStatus = 'WARNING';
    }

    return {
      tick: this.tickCount,
      elapsedSec: this.elapsedSec,
      timestampMs: this.nowMs,
      role: this.role,
      scenario: this.scenario,
      connectionState: this.connectionState,
      scramActive: this.scramActive,
      scramReason: this.scramReason,
      plantStatus,
      rodTargetPct: this.rodTargetPct,
      xrayEnabled: this.xrayEnabled,
      predictionEnabled: this.predictionEnabled,
      unitSystem: this.unitSystem,
      readings,
      virtualSensors,
      history: historyCopy,
      predictions: {
        CORE_TEMP: corePred,
        PRIM_PRESS: pressPred,
      },
      alarms,
      auditLog: this.auditLog.slice(0, 24),
    };
  }
}
