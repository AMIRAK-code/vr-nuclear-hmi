import * as THREE from 'three';
import * as xb from 'xrblocks';

import {
  ISA_COLORS,
  PRIORITY_GLYPHS,
  ROLE_PERMISSIONS,
  SENSOR_CONFIGS,
  SENSOR_ORDER,
  formatSensorValue,
} from '../core/config';
import type { ActionResult, ReactorSimulation } from '../core/reactorSimulation';
import type {
  ReactorSnapshot,
  RoleId,
  ScenarioId,
  SensorHealth,
  SensorId,
} from '../core/types';
import { TrendCanvas } from './TrendCanvas';

type ConsoleTab = 'alarms' | 'sensors' | 'audit';

interface KpiCell {
  sensorId: SensorId;
  valueText: xb.UIText;
  metaText: xb.UIText;
  panel: xb.UIPanel;
}

function asciiUnit(unit: string): string {
  return unit
    .replace(/°C/g, 'C')
    .replace(/°F/g, 'F')
    .replace(/²/g, '2')
    .replace(/·/g, '.');
}

function healthColor(health: SensorHealth): string {
  if (health === 'alarm') return '#f87171';
  if (health === 'warning') return '#fbbf24';
  if (health === 'stale') return '#9ca3af';
  return '#4ade80';
}

function healthBorder(health: SensorHealth): string {
  if (health === 'alarm') return 'rgba(227, 26, 26, 0.78)';
  if (health === 'warning') return 'rgba(217, 125, 6, 0.72)';
  if (health === 'stale') return 'rgba(156, 163, 175, 0.45)';
  return 'rgba(34, 197, 94, 0.38)';
}

function provenanceBadge(prov: string): string {
  if (prov === 'LIVE') return '[LIVE]';
  if (prov === 'STALE') return '[STALE]';
  if (prov === 'VIRTUAL') return '[VIRT]';
  return '[SIM]';
}

function formatClock(timestampMs: number): string {
  const d = new Date(timestampMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Immersive Spatial HMI Dashboard built exclusively with XR Blocks spatial UI
 * primitives (UICard, UIOverlay, UIPanel, UIText, UIButton, UISlider,
 * UIScrollView, UIImage, UIExitButton).
 *
 * Ergonomic close-range cockpit framing the central 3D LFR-4G Reactor Twin:
 * - Left UICard: Primary Telemetry KPIs, Dual Live Trend Charts + Predictive Ghosting, EVS Virtual Sensors
 * - Right UICard: RBAC Role Switcher (OL/OD/AS), Control Rod Slider, Twin View Toggles, Scenarios, SCRAM & Interlocks
 * - Lower Console UICard: Tabbed ISA-18.2 Alarms / 16-Sensor Diagnostics / Operator Audit Trail
 * - Top Compact UIOverlay: Unit identity, plant status badge, active alarm counter, and XR Exit button
 */
export class HmiDashboard extends THREE.Group {
  private readonly sim: ReactorSimulation;
  private readonly onStateChanged: () => void;
  private readonly trendCanvas: TrendCanvas;

  readonly telemetryCard: xb.UICard;
  readonly controlsCard: xb.UICard;
  readonly consoleCard: xb.UICard;
  readonly topOverlay: xb.UIOverlay;

  private activeTab: ConsoleTab = 'alarms';
  private scramArmed = false;
  private scramArmTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFeedback = 'Ready - Point, pinch, or click controls.';

  // Retained UI element references updated in-place
  private readonly kpiCells: KpiCell[] = [];
  private readonly evsValueTexts: xb.UIText[] = [];
  private readonly connBadgeText: xb.UIText;
  private readonly statusBadgeText: xb.UIText;
  private readonly overlayStatusText: xb.UIText;
  private readonly overlayAlarmText: xb.UIText;

  private readonly roleButtons: Record<RoleId, xb.UIButton>;
  private readonly roleSummaryText: xb.UIText;
  private readonly rodValueText: xb.UIText;
  private readonly rodSlider: xb.UISlider;
  private readonly xrayBtn: xb.UIButton;
  private readonly predictBtn: xb.UIButton;
  private readonly unitBtn: xb.UIButton;
  private readonly transportBtn: xb.UIButton;
  private readonly scenarioButtons: Record<ScenarioId, xb.UIButton>;
  private readonly scramBtn: xb.UIButton;
  private readonly resetBtn: xb.UIButton;
  private readonly feedbackText: xb.UIText;

  private readonly tabAlarmsBtn: xb.UIButton;
  private readonly tabSensorsBtn: xb.UIButton;
  private readonly tabAuditBtn: xb.UIButton;
  private readonly ackAllBtn: xb.UIButton;
  private readonly shelfBtn: xb.UIButton;
  private readonly consoleHeaderMeta: xb.UIText;
  private readonly consoleBodyText: xb.UIText;

  private isSyncingSlider = false;

  constructor(sim: ReactorSimulation, onStateChanged: () => void) {
    super();
    this.name = 'CORE-SENTINEL Spatial HMI Dashboard';
    this.sim = sim;
    this.onStateChanged = onStateChanged;
    this.trendCanvas = new TrendCanvas(820, 310);

    // =========================================================================
    // 1. LEFT CARD: Primary Telemetry, Dual Predictive Trends & EVS Virtual Sensors
    // =========================================================================
    this.connBadgeText = new xb.UIText({
      text: '[SIM] SIMULATION MODE',
      style: { fontSize: 15, fontWeight: 'bold', color: '#94a3b8' },
    });
    this.statusBadgeText = new xb.UIText({
      text: 'NOMINAL',
      style: { fontSize: 16, fontWeight: 'bold', color: '#4ade80' },
    });

    const telemetryHeader = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
      },
      children: [
        new xb.UIPanel({
          style: { flexDirection: 'column', gap: 3 },
          children: [
            new xb.UIText({
              text: 'LFR-4G PRIMARY TELEMETRY',
              style: { fontSize: 22, fontWeight: 'bold', color: '#f8fafc' },
            }),
            this.connBadgeText,
          ],
        }),
        new xb.UIPanel({
          style: {
            paddingTop: 6,
            paddingBottom: 6,
            paddingLeft: 12,
            paddingRight: 12,
            borderRadius: 10,
            backgroundColor: 'rgba(21, 150, 71, 0.25)',
            borderColor: 'rgba(34, 197, 94, 0.55)',
            borderWidth: 1,
          },
          children: [this.statusBadgeText],
        }),
      ],
    });

    const kpiIds: SensorId[] = [
      'CORE_TEMP',
      'PRIM_PRESS',
      'NEUTRON_FLUX',
      'ROD_POS',
      'PUMP_A',
      'GRID_OUT',
    ];
    const row1Cells = kpiIds.slice(0, 3).map((id) => this.createKpiCell(id));
    const row2Cells = kpiIds.slice(3, 6).map((id) => this.createKpiCell(id));

    const kpiGrid = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 8 },
      children: [
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: row1Cells.map((c) => c.panel),
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: row2Cells.map((c) => c.panel),
        }),
      ],
    });

    const trendImage = new xb.UIImage({
      src: this.trendCanvas.texture,
      ariaLabel: 'Real-time Core Temperature and Primary Pressure trend charts',
      pointerEvents: 'none',
      style: {
        width: '100%',
        height: 220,
        objectFit: 'fill',
        borderRadius: 10,
      },
    });

    // EVS Virtual Sensors Row (strictly advisory blue)
    const evsLabels = ['V-CORE-BOT', 'V-STRESS', 'V-LEAD-VEL'];
    const evsPanels = evsLabels.map((title) => {
      const valText = new xb.UIText({
        text: '--',
        style: { fontSize: 17, fontWeight: 'bold', color: '#60a5fa' },
      });
      this.evsValueTexts.push(valText);
      return new xb.UIPanel({
        style: {
          flexGrow: 1,
          flexBasis: 0,
          flexDirection: 'column',
          gap: 3,
          padding: 8,
          borderRadius: 10,
          backgroundColor: 'rgba(30, 58, 138, 0.28)',
          borderColor: 'rgba(59, 130, 246, 0.5)',
          borderWidth: 1,
        },
        children: [
          new xb.UIText({
            text: title,
            style: { fontSize: 13, fontWeight: 'bold', color: '#93c5fd' },
          }),
          valText,
        ],
      });
    });

    const evsStrip = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 5 },
      children: [
        new xb.UIText({
          text: 'EVS VIRTUAL SENSORS [ADVISORY ONLY - NON-SAFETY]',
          style: { fontSize: 13, fontWeight: 'bold', color: '#60a5fa' },
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: evsPanels,
        }),
      ],
    });

    this.telemetryCard = new xb.UICard({
      size: { width: 0.72, height: 'auto' },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 11,
        padding: 16,
        backgroundColor: ISA_COLORS.panelBg,
        borderRadius: 18,
      },
      children: [telemetryHeader, kpiGrid, trendImage, evsStrip],
    });
    this.telemetryCard.name = 'Telemetry & Predictive Trends Card';
    this.telemetryCard.position.set(-0.68, 1.56, -1.24);
    this.telemetryCard.rotation.y = 0.25;
    this.add(this.telemetryCard);

    // =========================================================================
    // 2. RIGHT CARD: RBAC Role Switcher, Rod Control, Twin View & Scenarios
    // =========================================================================
    this.roleSummaryText = new xb.UIText({
      text: 'OD (Diagnostic Operator) - Full ops + SCRAM',
      style: { fontSize: 14, color: '#cbd5e1', lineHeight: 1.3 },
    });

    this.roleButtons = {
      OL: new xb.UIButton({
        label: 'OL',
        style: { flexGrow: 1, height: 38, fontSize: 16 },
        onClick: () => this.applyAction(this.sim.setRole('OL')),
      }),
      OD: new xb.UIButton({
        label: 'OD',
        style: { flexGrow: 1, height: 38, fontSize: 16 },
        onClick: () => this.applyAction(this.sim.setRole('OD')),
      }),
      AS: new xb.UIButton({
        label: 'AS',
        style: { flexGrow: 1, height: 38, fontSize: 16 },
        onClick: () => this.applyAction(this.sim.setRole('AS')),
      }),
    };

    const roleSection = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 6 },
      children: [
        new xb.UIText({
          text: 'REACTOR OPERATIONS & RBAC',
          style: { fontSize: 21, fontWeight: 'bold', color: '#f8fafc' },
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [this.roleButtons.OL, this.roleButtons.OD, this.roleButtons.AS],
        }),
        this.roleSummaryText,
      ],
    });

    this.rodValueText = new xb.UIText({
      text: '68.0% (Set 68%)',
      style: { fontSize: 17, fontWeight: 'bold', color: '#38bdf8' },
    });
    this.rodSlider = new xb.UISlider({
      ariaLabel: 'Control rod bank target position',
      min: 5,
      max: 95,
      step: 1,
      value: 68,
      style: { width: '100%', height: 38 },
      onInput: (value) => {
        if (this.isSyncingSlider) return;
        this.applyAction(this.sim.setRodTarget(value));
      },
    });

    const rodSection = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 6,
        padding: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(30, 41, 59, 0.62)',
      },
      children: [
        new xb.UIPanel({
          style: {
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          },
          children: [
            new xb.UIText({
              text: 'CONTROL RODS',
              style: { fontSize: 15, fontWeight: 'bold', color: '#e2e8f0' },
            }),
            this.rodValueText,
          ],
        }),
        this.rodSlider,
      ],
    });

    // Digital Twin & Display Toggles (2x2)
    this.xrayBtn = new xb.UIButton({
      label: 'X-Ray: OFF',
      icon: 'visibility',
      style: { flexGrow: 1, height: 40, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.toggleXray()),
    });
    this.predictBtn = new xb.UIButton({
      label: 'Predict: ON',
      icon: 'trending_up',
      style: { flexGrow: 1, height: 40, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.togglePrediction()),
    });
    this.unitBtn = new xb.UIButton({
      label: 'Units: METRIC',
      icon: 'straighten',
      style: { flexGrow: 1, height: 40, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.toggleUnitSystem()),
    });
    this.transportBtn = new xb.UIButton({
      label: 'Link: SIM',
      icon: 'sensors',
      style: { flexGrow: 1, height: 40, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.cycleConnectionState()),
    });

    const viewToggles = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 6 },
      children: [
        new xb.UIText({
          text: 'DIGITAL TWIN & TELEMETRY VIEW',
          style: { fontSize: 14, fontWeight: 'bold', color: '#94a3b8' },
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [this.xrayBtn, this.predictBtn],
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [this.unitBtn, this.transportBtn],
        }),
      ],
    });

    // Scenario Fault Injection (2x2)
    this.scenarioButtons = {
      nominal: new xb.UIButton({
        label: 'Nominal',
        style: { flexGrow: 1, height: 38, fontSize: 15 },
        onClick: () => this.applyAction(this.sim.setScenario('nominal')),
      }),
      thermal_escalation: new xb.UIButton({
        label: 'Thermal Esc.',
        style: { flexGrow: 1, height: 38, fontSize: 15 },
        onClick: () => this.applyAction(this.sim.setScenario('thermal_escalation')),
      }),
      pump_fault: new xb.UIButton({
        label: 'Pump-A Fault',
        style: { flexGrow: 1, height: 38, fontSize: 15 },
        onClick: () => this.applyAction(this.sim.setScenario('pump_fault')),
      }),
      blackout: new xb.UIButton({
        label: 'Blackout',
        style: { flexGrow: 1, height: 38, fontSize: 15 },
        onClick: () => this.applyAction(this.sim.setScenario('blackout')),
      }),
    };

    const scenarioSection = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'column', gap: 6 },
      children: [
        new xb.UIText({
          text: 'FAULT SCENARIO SIMULATOR (OD / AS)',
          style: { fontSize: 14, fontWeight: 'bold', color: '#94a3b8' },
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [
            this.scenarioButtons.nominal,
            this.scenarioButtons.thermal_escalation,
          ],
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 8 },
          children: [
            this.scenarioButtons.pump_fault,
            this.scenarioButtons.blackout,
          ],
        }),
      ],
    });

    // Safety Controls: SCRAM (two-step arm/confirm) & Reset Interlocks (AS only)
    this.scramBtn = new xb.UIButton({
      label: 'SCRAM SHUTDOWN',
      icon: 'warning',
      style: {
        flexGrow: 1,
        height: 44,
        fontSize: 15,
        backgroundColor: 'rgba(227, 26, 26, 0.88)',
        color: '#ffffff',
      },
      onClick: () => this.handleScramClick(),
    });

    this.resetBtn = new xb.UIButton({
      label: 'Reset Interlocks',
      icon: 'restart_alt',
      style: { flexGrow: 1, height: 44, fontSize: 15 },
      onClick: () => {
        this.disarmScram();
        this.applyAction(this.sim.resetInterlocks());
      },
    });

    const safetySection = new xb.UIPanel({
      style: { width: '100%', flexDirection: 'row', gap: 8 },
      children: [this.scramBtn, this.resetBtn],
    });

    this.feedbackText = new xb.UIText({
      text: this.lastFeedback,
      style: {
        width: '100%',
        fontSize: 14,
        color: '#93c5fd',
        textAlign: 'center',
      },
    });

    this.controlsCard = new xb.UICard({
      size: { width: 0.68, height: 'auto' },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 10,
        padding: 16,
        backgroundColor: ISA_COLORS.panelBg,
        borderRadius: 18,
      },
      children: [
        roleSection,
        rodSection,
        viewToggles,
        scenarioSection,
        safetySection,
        this.feedbackText,
      ],
    });
    this.controlsCard.name = 'Reactor Operations & RBAC Card';
    this.controlsCard.position.set(0.67, 1.56, -1.24);
    this.controlsCard.rotation.y = -0.25;
    this.add(this.controlsCard);

    // =========================================================================
    // 3. LOWER CONSOLE CARD: ISA-18.2 Alarms, 16-Sensor Diagnostics & Audit Log
    // =========================================================================
    this.tabAlarmsBtn = new xb.UIButton({
      label: 'Alarms (0)',
      style: { height: 36, fontSize: 15 },
      onClick: () => this.setTab('alarms'),
    });
    this.tabSensorsBtn = new xb.UIButton({
      label: '16 Sensors',
      style: { height: 36, fontSize: 15 },
      onClick: () => this.setTab('sensors'),
    });
    this.tabAuditBtn = new xb.UIButton({
      label: 'Audit Log',
      style: { height: 36, fontSize: 15 },
      onClick: () => this.setTab('audit'),
    });
    this.ackAllBtn = new xb.UIButton({
      label: 'Ack All',
      icon: 'check_circle',
      style: { height: 36, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.acknowledgeAllAlarms()),
    });
    this.shelfBtn = new xb.UIButton({
      label: 'Shelf P2/P3',
      style: { height: 36, fontSize: 15 },
      onClick: () => this.applyAction(this.sim.shelveNonCriticalAlarms()),
    });

    this.consoleHeaderMeta = new xb.UIText({
      text: 'ISA-18.2 NOMINAL - 0 ACTIVE ALARMS',
      style: { fontSize: 15, fontWeight: 'bold', color: '#4ade80' },
    });

    const consoleTopBar = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 8,
      },
      children: [
        new xb.UIPanel({
          style: { flexDirection: 'row', gap: 6 },
          children: [this.tabAlarmsBtn, this.tabSensorsBtn, this.tabAuditBtn],
        }),
        this.consoleHeaderMeta,
        new xb.UIPanel({
          style: { flexDirection: 'row', gap: 6 },
          children: [this.ackAllBtn, this.shelfBtn],
        }),
      ],
    });

    this.consoleBodyText = new xb.UIText({
      text: 'OK: No active alarms. All 16 physical LFR-4G Unit 4 channels within nominal bounds.',
      style: {
        width: '100%',
        fontSize: 15,
        lineHeight: 1.45,
        whiteSpace: 'pre-line',
        color: '#e2e8f0',
      },
    });

    const consoleScroll = new xb.UIScrollView({
      ariaLabel: 'Alarms, sensors, and audit diagnostics',
      style: {
        width: '100%',
        flexGrow: 1,
        flexBasis: 0,
        minHeight: 110,
        padding: 12,
        borderRadius: 10,
        backgroundColor: 'rgba(9, 14, 23, 0.88)',
      },
      children: [this.consoleBodyText],
    });

    this.consoleCard = new xb.UICard({
      size: { width: 1.18, height: 0.34 },
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 8,
        padding: 14,
        backgroundColor: ISA_COLORS.panelBg,
        borderRadius: 16,
      },
      children: [consoleTopBar, consoleScroll],
    });
    this.consoleCard.name = 'Alarms, Diagnostics & Audit Console';
    this.consoleCard.position.set(0, 0.94, -1.10);
    this.consoleCard.rotation.x = -0.22;
    this.add(this.consoleCard);

    // =========================================================================
    // 4. COMPACT TOP VIEW-SPACE OVERLAY (Status Strip + UIExitButton)
    // =========================================================================
    this.overlayStatusText = new xb.UIText({
      text: 'CORE-SENTINEL XR  |  LFR-4G UNIT 4  |  NOMINAL',
      pointerEvents: 'none',
      style: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#f8fafc',
        textAlign: 'center',
      },
    });
    this.overlayAlarmText = new xb.UIText({
      text: '0 ALARMS  |  ROLE: OD  |  SIMULATION  |  Drag Reactor to Rotate',
      pointerEvents: 'none',
      style: {
        fontSize: 14,
        color: '#cbd5e1',
        textAlign: 'center',
      },
    });

    this.topOverlay = new xb.UIOverlay({
      style: {
        width: 720,
        position: 'absolute',
        left: '50%',
        top: 16,
        transform: { translateX: '-50%' },
        flexDirection: 'column',
        alignItems: 'center',
        paddingTop: 10,
        paddingBottom: 10,
        paddingLeft: 24,
        paddingRight: 24,
        gap: 4,
        backgroundColor: 'rgba(11, 17, 27, 0.90)',
        borderRadius: 14,
      },
      children: [
        new xb.UIExitButton(),
        this.overlayStatusText,
        this.overlayAlarmText,
      ],
    });
    this.topOverlay.name = 'CORE-SENTINEL Top Status Overlay';
    this.add(this.topOverlay);
  }

  private createKpiCell(sensorId: SensorId): KpiCell {
    const cfg = SENSOR_CONFIGS[sensorId];
    const valueText = new xb.UIText({
      text: '--',
      style: { fontSize: 19, fontWeight: 'bold', color: '#4ade80' },
    });
    const metaText = new xb.UIText({
      text: `${cfg.tag} [SIM]`,
      style: { fontSize: 12, color: '#94a3b8' },
    });
    const panel = new xb.UIPanel({
      style: {
        flexGrow: 1,
        flexBasis: 0,
        flexDirection: 'column',
        gap: 3,
        padding: 9,
        borderRadius: 10,
        backgroundColor: 'rgba(15, 23, 42, 0.88)',
        borderColor: 'rgba(34, 197, 94, 0.36)',
        borderWidth: 1,
      },
      children: [
        new xb.UIText({
          text: cfg.shortLabel,
          style: { fontSize: 13, fontWeight: 'bold', color: '#cbd5e1' },
        }),
        valueText,
        metaText,
      ],
    });

    const cell: KpiCell = { sensorId, valueText, metaText, panel };
    this.kpiCells.push(cell);
    return cell;
  }

  setTab(tab: ConsoleTab): void {
    this.activeTab = tab;
    this.renderSnapshot(this.sim.getSnapshot());
  }

  private handleScramClick(): void {
    const perms = ROLE_PERMISSIONS[this.sim.getSnapshot().role];
    if (!perms.canTriggerScram) {
      this.applyAction(this.sim.triggerScram());
      return;
    }
    if (!this.scramArmed) {
      this.scramArmed = true;
      this.scramBtn.label = 'CONFIRM SCRAM!';
      this.lastFeedback = 'SCRAM ARMED - Click again within 5s to drop rods.';
      this.feedbackText.text = this.lastFeedback;
      this.feedbackText.style.color = '#f87171';
      if (this.scramArmTimer) clearTimeout(this.scramArmTimer);
      this.scramArmTimer = setTimeout(() => {
        this.disarmScram();
        this.renderSnapshot(this.sim.getSnapshot());
      }, 5000);
      return;
    }
    this.disarmScram();
    this.applyAction(this.sim.triggerScram('Operator Manual SCRAM'));
  }

  private disarmScram(): void {
    this.scramArmed = false;
    if (this.scramArmTimer) {
      clearTimeout(this.scramArmTimer);
      this.scramArmTimer = null;
    }
  }

  applyAction(result: ActionResult): void {
    this.lastFeedback = result.message.replace(/—/g, '-');
    this.feedbackText.text = this.lastFeedback;
    this.feedbackText.style.color = result.allowed ? '#93c5fd' : '#f87171';
    this.onStateChanged();
  }

  renderSnapshot(snapshot: ReactorSnapshot): void {
    const perms = ROLE_PERMISSIONS[snapshot.role];

    // 1. Telemetry Card Header & Status
    const connIcons: Record<string, string> = {
      SIMULATION: '[SIM] SIMULATION MODE',
      LIVE: '[LIVE] LIVE TELEMETRY',
      DEGRADED: '[WARN] DEGRADED LINK',
      OFFLINE: '[STALE] OFFLINE CACHED',
    };
    this.connBadgeText.text = connIcons[snapshot.connectionState] ?? snapshot.connectionState;
    this.connBadgeText.style.color =
      snapshot.connectionState === 'LIVE'
        ? '#4ade80'
        : snapshot.connectionState === 'DEGRADED'
          ? '#fb923c'
          : snapshot.connectionState === 'OFFLINE'
            ? '#9ca3af'
            : '#94a3b8';

    this.statusBadgeText.text = snapshot.plantStatus;
    this.statusBadgeText.style.color =
      snapshot.plantStatus === 'SCRAM' || snapshot.plantStatus === 'CRITICAL'
        ? '#f87171'
        : snapshot.plantStatus === 'WARNING'
          ? '#fbbf24'
          : '#4ade80';

    // 2. KPI Grid Cells
    for (const cell of this.kpiCells) {
      const reading = snapshot.readings[cell.sensorId];
      const formatted = formatSensorValue(
        cell.sensorId,
        reading.value,
        snapshot.unitSystem
      );
      const unitStr = asciiUnit(formatted.unit);
      cell.valueText.text = `${formatted.formatted} ${unitStr}`;
      cell.valueText.style.color = healthColor(reading.health);
      cell.metaText.text = `${reading.tag} ${provenanceBadge(reading.provenance)}`;
      cell.panel.style.borderColor = healthBorder(reading.health);
    }

    // 3. Trend Canvas Update
    this.trendCanvas.render(snapshot);

    // 4. EVS Virtual Sensors Strip
    snapshot.virtualSensors.forEach((vs, idx) => {
      const target = this.evsValueTexts[idx];
      if (!target) return;
      target.text = vs.error ? 'ERR' : `${vs.value} ${asciiUnit(vs.unit)}`;
    });

    // 5. Right Operations Card (RBAC & Controls)
    (['OL', 'OD', 'AS'] as RoleId[]).forEach((r) => {
      const btn = this.roleButtons[r];
      const active = snapshot.role === r;
      btn.label = active ? `* ${r}` : r;
      btn.style.backgroundColor = active
        ? 'rgba(37, 99, 235, 0.88)'
        : 'rgba(51, 65, 85, 0.72)';
    });
    this.roleSummaryText.text = `${snapshot.role} (${perms.title}) - ${perms.summary}`;

    this.rodValueText.text = `${snapshot.readings.ROD_POS.value.toFixed(1)}% (Set ${snapshot.rodTargetPct.toFixed(0)}%)`;
    this.rodSlider.disabled = !perms.canControlRods || snapshot.scramActive;
    if (!snapshot.scramActive) {
      this.isSyncingSlider = true;
      this.rodSlider.value = Math.round(snapshot.rodTargetPct);
      this.isSyncingSlider = false;
    }

    this.xrayBtn.label = snapshot.xrayEnabled ? 'X-Ray: ON' : 'X-Ray: OFF';
    this.xrayBtn.style.backgroundColor = snapshot.xrayEnabled
      ? 'rgba(14, 165, 233, 0.78)'
      : 'rgba(51, 65, 85, 0.72)';

    this.predictBtn.label = snapshot.predictionEnabled ? 'Predict: ON' : 'Predict: OFF';
    this.predictBtn.style.backgroundColor = snapshot.predictionEnabled
      ? 'rgba(139, 92, 246, 0.78)'
      : 'rgba(51, 65, 85, 0.72)';

    this.unitBtn.label =
      snapshot.unitSystem === 'metric' ? 'Units: METRIC' : 'Units: IMPERIAL';
    this.transportBtn.label = `Link: ${snapshot.connectionState.slice(0, 4)}`;
    this.transportBtn.disabled = !perms.canChangeConnectionMode;

    const scenarioList: ScenarioId[] = [
      'nominal',
      'thermal_escalation',
      'pump_fault',
      'blackout',
    ];
    for (const sc of scenarioList) {
      const btn = this.scenarioButtons[sc];
      btn.disabled = !perms.canChangeScenario;
      const isSelected = snapshot.scenario === sc;
      btn.style.backgroundColor = isSelected
        ? sc === 'nominal'
          ? 'rgba(21, 150, 71, 0.82)'
          : 'rgba(217, 125, 6, 0.85)'
        : 'rgba(51, 65, 85, 0.72)';
    }

    if (!this.scramArmed) {
      this.scramBtn.label = snapshot.scramActive ? 'SCRAM ACTIVE' : 'SCRAM SHUTDOWN';
    }
    this.scramBtn.disabled = !perms.canTriggerScram || snapshot.scramActive;
    this.resetBtn.disabled = !perms.canResetInterlocks;

    // 6. Lower Console Card (Alarms / 16 Sensors / Audit Log)
    this.tabAlarmsBtn.label = `Alarms (${snapshot.alarms.activeCount})`;
    this.tabAlarmsBtn.style.backgroundColor =
      this.activeTab === 'alarms' ? 'rgba(37, 99, 235, 0.88)' : 'rgba(51, 65, 85, 0.72)';
    this.tabSensorsBtn.style.backgroundColor =
      this.activeTab === 'sensors' ? 'rgba(37, 99, 235, 0.88)' : 'rgba(51, 65, 85, 0.72)';
    this.tabAuditBtn.style.backgroundColor =
      this.activeTab === 'audit' ? 'rgba(37, 99, 235, 0.88)' : 'rgba(51, 65, 85, 0.72)';

    this.shelfBtn.disabled = !perms.canShelveAlarms;

    if (snapshot.alarms.floodActive) {
      this.consoleHeaderMeta.text = `ALARM FLOOD - P1:${snapshot.alarms.p1Count} (${snapshot.alarms.suppressedCount} P2/P3 SUPPRESSED)`;
      this.consoleHeaderMeta.style.color = '#f87171';
    } else if (snapshot.alarms.activeCount > 0) {
      this.consoleHeaderMeta.text = `ACTIVE: ${snapshot.alarms.activeCount}  (P1:${snapshot.alarms.p1Count} P2:${snapshot.alarms.p2Count} P3:${snapshot.alarms.p3Count})  SHELVED:${snapshot.alarms.shelvedCount}`;
      this.consoleHeaderMeta.style.color =
        snapshot.alarms.p1Count > 0 ? '#f87171' : '#fbbf24';
    } else {
      this.consoleHeaderMeta.text = 'ISA-18.2 NOMINAL - 0 ACTIVE ALARMS';
      this.consoleHeaderMeta.style.color = '#4ade80';
    }

    if (this.activeTab === 'alarms') {
      this.consoleBodyText.text = this.formatAlarmsText(snapshot);
    } else if (this.activeTab === 'sensors') {
      this.consoleBodyText.text = this.formatAllSensorsText(snapshot);
    } else {
      this.consoleBodyText.text = this.formatAuditText(snapshot);
    }

    // 7. Top View-Space Overlay
    this.overlayStatusText.text = `CORE-SENTINEL XR  |  LFR-4G UNIT 4  |  ${snapshot.plantStatus}`;
    this.overlayStatusText.style.color =
      snapshot.plantStatus === 'SCRAM' || snapshot.plantStatus === 'CRITICAL'
        ? '#f87171'
        : snapshot.plantStatus === 'WARNING'
          ? '#fbbf24'
          : '#f8fafc';

    this.overlayAlarmText.text = `${snapshot.alarms.activeCount} Active Alarms  |  Role: ${snapshot.role}  |  ${snapshot.connectionState}  |  Drag Reactor to Inspect`;
  }

  private formatAlarmsText(snapshot: ReactorSnapshot): string {
    if (snapshot.alarms.alarms.length === 0) {
      return 'OK: No active ISA-18.2 alarms. All 16 physical LFR-4G sensors are within nominal operating limits.\nTip: Trigger Thermal Esc., Pump-A Fault, or Blackout on the right panel to test First-Out latching & predictive countdowns.';
    }
    return snapshot.alarms.alarms
      .map((a) => {
        const glyph = PRIORITY_GLYPHS[a.priority];
        const firstTag = a.firstOut ? ' [FIRST-OUT]' : ' [CONSEQ]';
        const ackTag = a.acknowledged ? 'ACK' : 'UNACK';
        const shelfTag = a.shelvedUntilMs !== null ? ' [SHELVED]' : '';
        const cleanMsg = asciiUnit(a.message);
        const cleanUnit = asciiUnit(a.unit);
        return `${glyph}${firstTag}  ${cleanMsg}  (Lim ${a.limit} ${cleanUnit})  - ${ackTag}${shelfTag}`;
      })
      .join('\n');
  }

  private formatAllSensorsText(snapshot: ReactorSnapshot): string {
    const lines: string[] = [];
    for (let i = 0; i < SENSOR_ORDER.length; i += 2) {
      const idA = SENSOR_ORDER[i];
      const idB = SENSOR_ORDER[i + 1];
      const fmtOne = (id: SensorId): string => {
        const r = snapshot.readings[id];
        const cfg = SENSOR_CONFIGS[id];
        const val = formatSensorValue(id, r.value, snapshot.unitSystem);
        const unitStr = asciiUnit(val.unit);
        const flag = r.health === 'alarm' ? '!' : r.health === 'warning' ? '~' : ' ';
        return `${flag}${cfg.tag.padEnd(11)} ${val.formatted.padStart(6)} ${unitStr.padEnd(9)} [${r.provenance.slice(0, 4)}]`;
      };
      const left = fmtOne(idA);
      const right = idB ? fmtOne(idB) : '';
      lines.push(`${left}   |   ${right}`);
    }
    const evsSummary = snapshot.virtualSensors
      .map((v) => `${v.tag}: ${v.value} ${asciiUnit(v.unit)} [VIRT]`)
      .join('  |  ');
    lines.push(`EVS ADVISORY: ${evsSummary}`);
    return lines.join('\n');
  }

  private formatAuditText(snapshot: ReactorSnapshot): string {
    if (snapshot.auditLog.length === 0) {
      return 'No operator actions recorded yet.';
    }
    return snapshot.auditLog
      .slice(0, 12)
      .map((entry) => {
        const status = entry.allowed ? 'OK' : 'DENIED';
        return `[${formatClock(entry.timestampMs)}] [${entry.role}] [${status}] ${entry.action}: ${entry.detail.replace(/—/g, '-')}`;
      })
      .join('\n');
  }

  dispose(): void {
    this.disarmScram();
    this.trendCanvas.dispose();
  }
}
