import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';

import { ReactorSimulation } from './core/reactorSimulation';
import type { RoleId, ScenarioId } from './core/types';
import { ReactorLabEnvironment } from './lab/ReactorLabEnvironment';
import { ReactorTwin } from './reactor/ReactorTwin';
import { HmiDashboard } from './ui/HmiDashboard';

const TELEMETRY_TICK_SEC = 0.8;

declare global {
  interface Window {
    __HMI__?: {
      getSnapshot: () => ReturnType<ReactorSimulation['getSnapshot']>;
      setRole: (role: RoleId) => unknown;
      setScenario: (scenario: ScenarioId) => unknown;
      setRodTarget: (pct: number) => unknown;
      toggleXray: () => unknown;
      togglePrediction: () => unknown;
      toggleUnitSystem: () => unknown;
      cycleConnectionState: () => unknown;
      triggerScram: () => unknown;
      resetInterlocks: () => unknown;
      acknowledgeAll: () => unknown;
      shelveNonCritical: () => unknown;
      setTab: (tab: 'alarms' | 'sensors' | 'audit') => unknown;
      stepTicks: (count?: number) => ReturnType<ReactorSimulation['getSnapshot']>;
      validateUi: () => unknown;
    };
  }
}

class NuclearReactorHmiScene extends xb.Script {
  private readonly sim = new ReactorSimulation();
  private labEnvironment: ReactorLabEnvironment | null = null;
  private reactorTwin: ReactorTwin | null = null;
  private modelViewer: xb.ModelViewer | null = null;
  private dashboard: HmiDashboard | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private floorGroup: THREE.Group | null = null;
  private tickAccumulator = 0;

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (key === '1') this.dashboard?.applyAction(this.sim.setScenario('nominal'));
    else if (key === '2') this.dashboard?.applyAction(this.sim.setScenario('thermal_escalation'));
    else if (key === '3') this.dashboard?.applyAction(this.sim.setScenario('pump_fault'));
    else if (key === '4') this.dashboard?.applyAction(this.sim.setScenario('blackout'));
    else if (key === 'x') this.dashboard?.applyAction(this.sim.toggleXray());
    else if (key === 'p') this.dashboard?.applyAction(this.sim.togglePrediction());
    else if (key === 'u') this.dashboard?.applyAction(this.sim.toggleUnitSystem());
    else if (key === 'r') {
      const current = this.sim.getSnapshot().role;
      const next: RoleId = current === 'OL' ? 'OD' : current === 'OD' ? 'AS' : 'OL';
      this.dashboard?.applyAction(this.sim.setRole(next));
    } else if (key === 's') {
      this.dashboard?.applyAction(this.sim.triggerScram('Keyboard SCRAM'));
    } else if (key === 'i') {
      this.dashboard?.applyAction(this.sim.resetInterlocks());
    }
  };

  init(): void {
    const renderer = xb.core.renderer;
    const scene = xb.core.scene;
    let maxAnisotropy = 4;

    if (renderer instanceof THREE.WebGLRenderer) {
      // Detect software WebGL cleanly without changing scene structure
      const gl = renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : '';
      const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererName);

      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = false;
      }

      // Studio PBR environment reflections via RoomEnvironment + PMREMGenerator
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = this.envRenderTarget.texture;
      roomEnv.dispose();
      pmrem.dispose();

      maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
    }

    // Warm key / cool fill three-point industrial studio lighting
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35);
    this.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(2.4, 4.2, 2.2);
    this.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.15);
    rimLight.position.set(-2.6, 2.2, -2.8);
    this.add(rimLight);

    // Enclosed 3D Nuclear Research Laboratory background environment
    this.labEnvironment = new ReactorLabEnvironment(maxAnisotropy);
    this.add(this.labEnvironment);

    // Subtle control-room holographic floor reference ring under the reactor
    this.floorGroup = this.createContainmentFloorRing();
    this.floorGroup.position.set(0, 1.18, -1.16);
    this.floorGroup.scale.setScalar(0.84);
    this.add(this.floorGroup);

    // 3D Virtual LFR-4G Reactor Digital Twin wrapped in xb.ModelViewer
    this.reactorTwin = new ReactorTwin(maxAnisotropy);

    this.modelViewer = new xb.ModelViewer({
      origin: 'center',
      castShadow: false,
      receiveShadow: false,
      manipulation: {
        actions: {
          rotate: { axis: 'y' },
          scale: { minScale: 0.55, maxScale: 1.5 },
        },
        handle: { action: xb.ManipulationAction.Rotate },
      },
    });
    this.modelViewer.name = 'LFR-4G Reactor Model Viewer';
    this.modelViewer.setContent(this.reactorTwin);
    this.modelViewer.position.set(0, 1.56, -1.16);
    this.modelViewer.scale.setScalar(0.84);
    // Ergonomic 3/4 initial rotation so both front cutaway & side pumps read clearly
    this.modelViewer.rotation.y = 0.22;
    this.add(this.modelViewer);

    // Spatial HMI Dashboard flanking the reactor
    this.dashboard = new HmiDashboard(this.sim, () => this.syncAll());
    this.add(this.dashboard);

    window.addEventListener('keydown', this.handleKeyDown);
    this.exposeAutomationBridge();
    this.syncAll();
  }

  private createContainmentFloorRing(): THREE.Group {
    const group = new THREE.Group();
    group.xb = { pointerEvents: 'none' };

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.385, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    innerRing.rotation.x = -Math.PI / 2;
    group.add(innerRing);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.472, 48),
      new THREE.MeshBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = -0.004;
    group.add(outerRing);

    return group;
  }

  private syncAll(): void {
    const snapshot = this.sim.getSnapshot();
    this.labEnvironment?.setSnapshot(snapshot);
    this.reactorTwin?.setSnapshot(snapshot);
    this.dashboard?.renderSnapshot(snapshot);

    // Lightweight DOM state attributes for inspection without debug UI clutter
    const b = document.body.dataset;
    b.hmiStatus = snapshot.plantStatus;
    b.hmiRole = snapshot.role;
    b.hmiScenario = snapshot.scenario;
    b.hmiCoreTemp = snapshot.readings.CORE_TEMP.value.toFixed(1);
    b.hmiPrimPress = snapshot.readings.PRIM_PRESS.value.toFixed(1);
    b.hmiRodPos = snapshot.readings.ROD_POS.value.toFixed(1);
    b.hmiAlarms = String(snapshot.alarms.activeCount);
    b.hmiXray = String(snapshot.xrayEnabled);
    b.hmiScram = String(snapshot.scramActive);
    b.hmiTick = String(snapshot.tick);
  }

  private exposeAutomationBridge(): void {
    window.__HMI__ = {
      getSnapshot: () => this.sim.getSnapshot(),
      setRole: (role) => {
        const res = this.sim.setRole(role);
        this.dashboard?.applyAction(res);
        return res;
      },
      setScenario: (scenario) => {
        const res = this.sim.setScenario(scenario);
        this.dashboard?.applyAction(res);
        return res;
      },
      setRodTarget: (pct) => {
        const res = this.sim.setRodTarget(pct);
        this.dashboard?.applyAction(res);
        return res;
      },
      toggleXray: () => {
        const res = this.sim.toggleXray();
        this.dashboard?.applyAction(res);
        return res;
      },
      togglePrediction: () => {
        const res = this.sim.togglePrediction();
        this.dashboard?.applyAction(res);
        return res;
      },
      toggleUnitSystem: () => {
        const res = this.sim.toggleUnitSystem();
        this.dashboard?.applyAction(res);
        return res;
      },
      cycleConnectionState: () => {
        const res = this.sim.cycleConnectionState();
        this.dashboard?.applyAction(res);
        return res;
      },
      triggerScram: () => {
        const res = this.sim.triggerScram('Operator Manual SCRAM');
        this.dashboard?.applyAction(res);
        return res;
      },
      resetInterlocks: () => {
        const res = this.sim.resetInterlocks();
        this.dashboard?.applyAction(res);
        return res;
      },
      acknowledgeAll: () => {
        const res = this.sim.acknowledgeAllAlarms();
        this.dashboard?.applyAction(res);
        return res;
      },
      shelveNonCritical: () => {
        const res = this.sim.shelveNonCriticalAlarms();
        this.dashboard?.applyAction(res);
        return res;
      },
      setTab: (tab) => {
        this.dashboard?.setTab(tab);
        return tab;
      },
      stepTicks: (count = 1) => {
        for (let i = 0; i < count; i++) {
          this.sim.step(TELEMETRY_TICK_SEC);
        }
        this.syncAll();
        return this.sim.getSnapshot();
      },
      validateUi: () => {
        const uiApi = (xb as unknown as { ui?: { validate?: () => unknown } }).ui;
        return uiApi?.validate ? uiApi.validate() : { ready: false };
      },
    };
  }

  update(): void {
    const dt = xb.getDeltaTime();
    this.tickAccumulator += dt;
    if (this.tickAccumulator >= TELEMETRY_TICK_SEC) {
      this.tickAccumulator %= TELEMETRY_TICK_SEC;
      this.sim.step(TELEMETRY_TICK_SEC);
      this.syncAll();
    }
    this.labEnvironment?.updateFrame(dt);
    this.reactorTwin?.updateFrame(dt);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    delete window.__HMI__;
    this.labEnvironment?.dispose();
    this.reactorTwin?.dispose();
    this.dashboard?.dispose();
    this.envRenderTarget?.dispose();
    if (this.floorGroup) {
      this.floorGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const options = new xb.Options();
  options.setAppTitle('CORE-SENTINEL XR');
  options.setAppDescription(
    'LFR-4G Nuclear Reactor Digital Twin & Real-Time Spatial HMI Dashboard'
  );
  options.enableReticles();
  xb.add(new NuclearReactorHmiScene());
  void xb.init(options);
});
