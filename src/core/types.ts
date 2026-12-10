export type RoleId = 'OL' | 'OD' | 'AS';

export type SensorSystem = 'Primary' | 'Secondary' | 'Safety';

export type AlarmPriority = 'P1' | 'P2' | 'P3';

export type SensorProvenance = 'LIVE' | 'SIM' | 'VIRTUAL' | 'STALE';

export type ConnectionState = 'SIMULATION' | 'LIVE' | 'DEGRADED' | 'OFFLINE';

export type ScenarioId =
  | 'nominal'
  | 'thermal_escalation'
  | 'pump_fault'
  | 'blackout';

export type UnitSystem = 'metric' | 'imperial';

export type SensorId =
  | 'CORE_TEMP'
  | 'COOLANT_IN'
  | 'COOLANT_OUT'
  | 'PRIM_PRESS'
  | 'PUMP_A'
  | 'PUMP_B'
  | 'NEUTRON_FLUX'
  | 'FUEL_BURNUP'
  | 'SG_INLET'
  | 'STEAM_PRESS'
  | 'TURBINE_RPM'
  | 'GRID_OUT'
  | 'ROD_POS'
  | 'SCRAM_V'
  | 'LEAD_LEVEL'
  | 'SEC_FLOW';

export type VirtualSensorId =
  | 'V-CORE-BOTTOM'
  | 'V-VESSEL-STRESS'
  | 'V-LEAD-VELOCITY';

export type SensorHealth = 'nominal' | 'warning' | 'alarm' | 'stale';

export interface SensorConfig {
  id: SensorId;
  tag: string;
  label: string;
  shortLabel: string;
  system: SensorSystem;
  nominalStart: number;
  nominalLow: number;
  nominalHigh: number;
  tripLow: number;
  tripHigh: number;
  unit: string;
  imperialUnit: string;
  decimals: number;
  priority: AlarmPriority;
  noiseAmp: number;
}

export interface SensorReading {
  id: SensorId;
  tag: string;
  value: number;
  unit: string;
  provenance: SensorProvenance;
  health: SensorHealth;
  outOfRange: boolean;
  timestampMs: number;
}

export interface VirtualSensorReading {
  id: VirtualSensorId;
  tag: string;
  label: string;
  value: number;
  unit: string;
  provenance: 'VIRTUAL';
  advisoryOnly: true;
  formulaLabel: string;
  error?: string;
}

export interface PredictionResult {
  sensorId: SensorId;
  ready: boolean;
  sampleCount: number;
  minSamples: number;
  slopePerSec: number;
  projectedValues: number[];
  timeToTripSec: number | null;
  tripDirection: 'high' | 'low' | null;
  statusLabel: string;
}

export interface AlarmRecord {
  id: string;
  sensorId: SensorId;
  tag: string;
  label: string;
  priority: AlarmPriority;
  message: string;
  value: number;
  limit: number;
  unit: string;
  active: boolean;
  acknowledged: boolean;
  firstOut: boolean;
  shelvedUntilMs: number | null;
  triggeredAtMs: number;
  acknowledgedAtMs: number | null;
}

export interface AlarmSummary {
  alarms: AlarmRecord[];
  activeCount: number;
  unackedCount: number;
  p1Count: number;
  p2Count: number;
  p3Count: number;
  shelvedCount: number;
  floodActive: boolean;
  suppressedCount: number;
  firstOutId: string | null;
}

export interface AuditEntry {
  id: number;
  timestampMs: number;
  role: RoleId;
  action: string;
  detail: string;
  allowed: boolean;
}

export type PlantStatus = 'NOMINAL' | 'WARNING' | 'CRITICAL' | 'SCRAM';

export interface RolePermissions {
  role: RoleId;
  title: string;
  summary: string;
  canAcknowledgeAlarms: boolean;
  canControlRods: boolean;
  canChangeScenario: boolean;
  canShelveAlarms: boolean;
  canTriggerScram: boolean;
  canResetInterlocks: boolean;
  canChangeConnectionMode: boolean;
}

export interface ReactorSnapshot {
  tick: number;
  elapsedSec: number;
  timestampMs: number;
  role: RoleId;
  scenario: ScenarioId;
  connectionState: ConnectionState;
  scramActive: boolean;
  scramReason: string | null;
  plantStatus: PlantStatus;
  rodTargetPct: number;
  xrayEnabled: boolean;
  predictionEnabled: boolean;
  unitSystem: UnitSystem;
  readings: Record<SensorId, SensorReading>;
  virtualSensors: VirtualSensorReading[];
  history: Record<SensorId, number[]>;
  predictions: {
    CORE_TEMP: PredictionResult;
    PRIM_PRESS: PredictionResult;
  };
  alarms: AlarmSummary;
  auditLog: AuditEntry[];
}
