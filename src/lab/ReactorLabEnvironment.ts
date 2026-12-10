import * as THREE from 'three';

import type { ReactorSnapshot } from '../core/types';

interface LabTextures {
  floorTile: THREE.CanvasTexture;
  wallPanel: THREE.CanvasTexture;
  rackFace: THREE.CanvasTexture;
  hazardSign: THREE.CanvasTexture;
  scopeScreen: THREE.CanvasTexture;
  padRing: THREE.CanvasTexture;
}

function createLabTextures(maxAnisotropy: number): LabTextures {
  // 1. Cleanroom anti-static epoxy floor tile texture
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = 512;
  floorCanvas.height = 512;
  const fctx = floorCanvas.getContext('2d');
  if (fctx) {
    fctx.fillStyle = '#1b2432';
    fctx.fillRect(0, 0, 512, 512);
    // Subtle anti-static terrazzo speckle
    for (let i = 0; i < 650; i++) {
      const sx = (i * 97) % 512;
      const sy = (i * 193) % 512;
      fctx.fillStyle = i % 3 === 0 ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.18)';
      fctx.fillRect(sx, sy, 2, 2);
    }
    // 2x2 cleanroom tile seams
    fctx.strokeStyle = '#0f172a';
    fctx.lineWidth = 4;
    fctx.strokeRect(2, 2, 252, 252);
    fctx.strokeRect(258, 2, 252, 252);
    fctx.strokeRect(2, 258, 252, 252);
    fctx.strokeRect(258, 258, 252, 252);
    // Crisp micro-bevel highlights
    fctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    fctx.lineWidth = 1;
    fctx.strokeRect(5, 5, 246, 246);
    fctx.strokeRect(261, 5, 246, 246);
    fctx.strokeRect(5, 261, 246, 246);
    fctx.strokeRect(261, 261, 246, 246);
  }
  const floorTile = new THREE.CanvasTexture(floorCanvas);
  floorTile.colorSpace = THREE.SRGBColorSpace;
  floorTile.wrapS = THREE.RepeatWrapping;
  floorTile.wrapT = THREE.RepeatWrapping;
  floorTile.repeat.set(7, 7);
  floorTile.anisotropy = maxAnisotropy;

  // 2. Cleanroom modular insulated wall panel texture
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 512;
  wallCanvas.height = 512;
  const wctx = wallCanvas.getContext('2d');
  if (wctx) {
    // Upper matte clinical slate-white panel
    wctx.fillStyle = '#253142';
    wctx.fillRect(0, 0, 512, 512);
    // Lower darker steel dado kickplate
    wctx.fillStyle = '#18212e';
    wctx.fillRect(0, 355, 512, 157);
    // Technical cyan-slate datum band
    wctx.fillStyle = '#1e3a5f';
    wctx.fillRect(0, 342, 512, 13);
    wctx.fillStyle = '#38bdf8';
    wctx.fillRect(0, 340, 512, 3);
    // Vertical panel joints
    wctx.strokeStyle = '#0f172a';
    wctx.lineWidth = 4;
    for (let x = 0; x <= 512; x += 128) {
      wctx.beginPath();
      wctx.moveTo(x, 0);
      wctx.lineTo(x, 512);
      wctx.stroke();
    }
    // Horizontal upper seam
    wctx.beginPath();
    wctx.moveTo(0, 120);
    wctx.lineTo(512, 120);
    wctx.stroke();
    // Subtle corner fastener dots
    wctx.fillStyle = '#475569';
    for (let x = 10; x < 512; x += 128) {
      wctx.fillRect(x, 12, 4, 4);
      wctx.fillRect(x + 104, 12, 4, 4);
      wctx.fillRect(x, 326, 4, 4);
      wctx.fillRect(x + 104, 326, 4, 4);
    }
  }
  const wallPanel = new THREE.CanvasTexture(wallCanvas);
  wallPanel.colorSpace = THREE.SRGBColorSpace;
  wallPanel.wrapS = THREE.RepeatWrapping;
  wallPanel.wrapT = THREE.ClampToEdgeWrapping;
  wallPanel.repeat.set(3, 1);
  wallPanel.anisotropy = maxAnisotropy;

  // 3. SCADA / Instrumentation server rack faceplate
  const rackCanvas = document.createElement('canvas');
  rackCanvas.width = 256;
  rackCanvas.height = 512;
  const rctx = rackCanvas.getContext('2d');
  if (rctx) {
    rctx.fillStyle = '#111827';
    rctx.fillRect(0, 0, 256, 512);
    // 8 rack units (2U blades)
    for (let u = 0; u < 8; u++) {
      const uy = 14 + u * 60;
      rctx.fillStyle = '#1e293b';
      rctx.fillRect(14, uy, 228, 50);
      rctx.strokeStyle = '#334155';
      rctx.lineWidth = 2;
      rctx.strokeRect(14, uy, 228, 50);

      // Ventilation slots
      rctx.fillStyle = '#090e17';
      for (let s = 0; s < 9; s++) {
        rctx.fillRect(24 + s * 14, uy + 12, 8, 26);
      }

      // Status LEDs (green / cyan / amber)
      const ledColors = ['#22c55e', '#38bdf8', '#22c55e', u === 2 ? '#f59e0b' : '#22c55e'];
      ledColors.forEach((col, li) => {
        rctx.fillStyle = col;
        rctx.fillRect(164 + li * 16, uy + 18, 8, 8);
      });
    }
  }
  const rackFace = new THREE.CanvasTexture(rackCanvas);
  rackFace.colorSpace = THREE.SRGBColorSpace;
  rackFace.anisotropy = maxAnisotropy;

  // 4. Radiological Test Lab Wall Placard (Radiation trefoil + sector ID)
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 256;
  const sctx = signCanvas.getContext('2d');
  if (sctx) {
    sctx.fillStyle = '#0f172a';
    sctx.fillRect(0, 0, 512, 256);
    sctx.strokeStyle = '#eab308';
    sctx.lineWidth = 8;
    sctx.strokeRect(10, 10, 492, 236);
    // Top amber warning header bar
    sctx.fillStyle = '#eab308';
    sctx.fillRect(14, 14, 484, 58);
    sctx.fillStyle = '#0f172a';
    sctx.font = 'bold 30px "Google Sans", Roboto, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('CAUTION - NUCLEAR TEST LAB', 256, 44);

    // Stylized trefoil emblem on left
    const cx = 92;
    const cy = 158;
    sctx.fillStyle = '#eab308';
    for (let i = 0; i < 3; i++) {
      const a0 = (i * Math.PI * 2) / 3 - Math.PI / 2 - 0.45;
      const a1 = a0 + 0.9;
      sctx.beginPath();
      sctx.moveTo(cx, cy);
      sctx.arc(cx, cy, 48, a0, a1);
      sctx.closePath();
      sctx.fill();
    }
    sctx.fillStyle = '#0f172a';
    sctx.beginPath();
    sctx.arc(cx, cy, 16, 0, Math.PI * 2);
    sctx.fill();
    sctx.fillStyle = '#eab308';
    sctx.beginPath();
    sctx.arc(cx, cy, 9, 0, Math.PI * 2);
    sctx.fill();

    // Right technical text
    sctx.fillStyle = '#f8fafc';
    sctx.font = 'bold 28px "Google Sans", Roboto, sans-serif';
    sctx.textAlign = 'left';
    sctx.fillText('SECTOR 04 // LFR-4G', 165, 130);
    sctx.fillStyle = '#94a3b8';
    sctx.font = '600 18px "Google Sans", Roboto, sans-serif';
    sctx.fillText('LEAD-COOLED FAST REACTOR', 165, 166);
    sctx.fillStyle = '#38bdf8';
    sctx.fillText('AUTHORIZED PERSONNEL ONLY', 165, 200);
  }
  const hazardSign = new THREE.CanvasTexture(signCanvas);
  hazardSign.colorSpace = THREE.SRGBColorSpace;
  hazardSign.anisotropy = maxAnisotropy;

  // 5. Bench Oscilloscope / Radiation Spectrometer Screen
  const scopeCanvas = document.createElement('canvas');
  scopeCanvas.width = 256;
  scopeCanvas.height = 160;
  const octx = scopeCanvas.getContext('2d');
  if (octx) {
    octx.fillStyle = '#06111c';
    octx.fillRect(0, 0, 256, 160);
    // Grid
    octx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    octx.lineWidth = 1;
    for (let x = 0; x <= 256; x += 32) {
      octx.beginPath();
      octx.moveTo(x, 0);
      octx.lineTo(x, 160);
      octx.stroke();
    }
    for (let y = 0; y <= 160; y += 32) {
      octx.beginPath();
      octx.moveTo(0, y);
      octx.lineTo(256, y);
      octx.stroke();
    }
    // Spectrum waveform 1 (cyan)
    octx.strokeStyle = '#38bdf8';
    octx.lineWidth = 2.5;
    octx.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = 78 + Math.sin(x * 0.08) * 24 + Math.cos(x * 0.21) * 9;
      if (x === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    }
    octx.stroke();
    // Gamma peak trace 2 (green)
    octx.strokeStyle = '#4ade80';
    octx.lineWidth = 2;
    octx.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const peak = Math.exp(-Math.pow((x - 148) / 22, 2)) * 55;
      const y = 132 - peak - Math.abs(Math.sin(x * 0.14)) * 8;
      if (x === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    }
    octx.stroke();
    octx.fillStyle = '#bae6fd';
    octx.font = 'bold 12px monospace';
    octx.fillText('NEUTRON SPECTROMETER CH-04', 10, 18);
  }
  const scopeScreen = new THREE.CanvasTexture(scopeCanvas);
  scopeScreen.colorSpace = THREE.SRGBColorSpace;
  scopeScreen.anisotropy = maxAnisotropy;

  // 6. Central Floor Test-Bay Safety Ring Texture
  const padCanvas = document.createElement('canvas');
  padCanvas.width = 512;
  padCanvas.height = 512;
  const pctx = padCanvas.getContext('2d');
  if (pctx) {
    pctx.fillStyle = '#151e2b';
    pctx.fillRect(0, 0, 512, 512);
    // Concentric radial steel plates
    pctx.strokeStyle = '#334155';
    pctx.lineWidth = 4;
    for (const r of [90, 155, 210]) {
      pctx.beginPath();
      pctx.arc(256, 256, r, 0, Math.PI * 2);
      pctx.stroke();
    }
    // Outer hazard ring
    pctx.strokeStyle = '#eab308';
    pctx.lineWidth = 14;
    pctx.setLineDash([24, 18]);
    pctx.beginPath();
    pctx.arc(256, 256, 232, 0, Math.PI * 2);
    pctx.stroke();
    pctx.setLineDash([]);
    // Radial divider lines
    pctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    pctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pctx.beginPath();
      pctx.moveTo(256 + Math.cos(a) * 45, 256 + Math.sin(a) * 45);
      pctx.lineTo(256 + Math.cos(a) * 210, 256 + Math.sin(a) * 210);
      pctx.stroke();
    }
  }
  const padRing = new THREE.CanvasTexture(padCanvas);
  padRing.colorSpace = THREE.SRGBColorSpace;
  padRing.anisotropy = maxAnisotropy;

  return { floorTile, wallPanel, rackFace, hazardSign, scopeScreen, padRing };
}

/**
 * Full 3D enclosed Nuclear Engineering Research Laboratory environment
 * surrounding the LFR-4G Reactor Digital Twin & Spatial HMI Dashboard.
 * Completely non-interactive (pointerEvents: 'none') so raycasts pass through
 * cleanly to the reactor and HMI cards.
 */
export class ReactorLabEnvironment extends THREE.Group {
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly beaconStripMat: THREE.MeshStandardMaterial;
  private readonly galleryGlowMat: THREE.MeshBasicMaterial;
  private readonly targetStripColor = new THREE.Color(0x38bdf8);
  private readonly currentStripColor = new THREE.Color(0x38bdf8);
  private readonly colorNominal = new THREE.Color(0x0ea5e9);
  private readonly colorWarning = new THREE.Color(0xf59e0b);
  private readonly colorCritical = new THREE.Color(0xdc2626);
  private readonly galleryNominal = new THREE.Color(0x071220);
  private readonly galleryWarning = new THREE.Color(0x211408);
  private readonly galleryCritical = new THREE.Color(0x2b090d);
  private readonly currentGalleryColor = new THREE.Color(0x071220);
  private readonly targetGalleryColor = new THREE.Color(0x071220);

  private latestStatus: ReactorSnapshot['plantStatus'] = 'NOMINAL';
  private elapsedTime = 0;

  constructor(maxAnisotropy = 4) {
    super();
    this.name = 'Nuclear Engineering Research Laboratory';
    this.xb = { pointerEvents: 'none' };

    const tex = createLabTextures(maxAnisotropy);
    this.disposables.push(
      tex.floorTile,
      tex.wallPanel,
      tex.rackFace,
      tex.hazardSign,
      tex.scopeScreen,
      tex.padRing
    );

    // Calibrated PBR materials with clear roughness/metalness contrast
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.floorTile,
      roughness: 0.72,
      metalness: 0.16,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.wallPanel,
      roughness: 0.82,
      metalness: 0.12,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x161f2c,
      roughness: 0.86,
      metalness: 0.14,
    });
    const steelBeamMat = new THREE.MeshStandardMaterial({
      color: 0x3b495e,
      roughness: 0.42,
      metalness: 0.72,
    });
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xa6b4c6,
      roughness: 0.28,
      metalness: 0.84,
    });
    const darkChassisMat = new THREE.MeshStandardMaterial({
      color: 0x1c2533,
      roughness: 0.62,
      metalness: 0.42,
    });
    const pipeYellowMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.44,
      metalness: 0.52,
    });
    const pipeBlueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82b6,
      roughness: 0.42,
      metalness: 0.58,
    });
    const valveRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.48,
      metalness: 0.35,
    });
    const ledLightMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: new THREE.Color(0xe0f2fe),
      emissiveIntensity: 1.85,
      roughness: 0.2,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    const rackFaceMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.rackFace,
      emissive: new THREE.Color(0x1e293b),
      emissiveMap: tex.rackFace,
      emissiveIntensity: 0.65,
      roughness: 0.5,
      metalness: 0.3,
    });
    const hazardSignMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.hazardSign,
      roughness: 0.55,
      metalness: 0.15,
    });
    const scopeMat = new THREE.MeshBasicMaterial({
      map: tex.scopeScreen,
    });
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.padRing,
      roughness: 0.64,
      metalness: 0.35,
    });

    this.beaconStripMat = new THREE.MeshStandardMaterial({
      color: 0x0b1524,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 1.05,
      roughness: 0.35,
      metalness: 0.2,
    });
    this.galleryGlowMat = new THREE.MeshBasicMaterial({
      color: 0x071220,
    });

    this.disposables.push(
      floorMat,
      wallMat,
      ceilingMat,
      steelBeamMat,
      stainlessMat,
      darkChassisMat,
      pipeYellowMat,
      pipeBlueMat,
      valveRedMat,
      ledLightMat,
      glassMat,
      rackFaceMat,
      hazardSignMat,
      scopeMat,
      padMat,
      this.beaconStripMat,
      this.galleryGlowMat
    );

    const roomW = 8.2;
    const roomH = 4.0;
    const roomD = 8.4;
    const centerZ = -0.95;
    const backZ = centerZ - roomD / 2; // -5.15
    const frontZ = centerZ + roomD / 2; // +3.25

    // =====================================================================
    // 1. Cleanroom Floor, Central Test Pad & Ceiling
    // =====================================================================
    const floorGeo = new THREE.PlaneGeometry(roomW, roomD);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, centerZ);
    this.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, roomH, centerZ);
    this.add(ceiling);

    // Central raised circular reactor test-bay floor deck under the twin (z = -1.16)
    const testPadGeo = new THREE.CylinderGeometry(1.18, 1.24, 0.04, 32);
    const testPad = new THREE.Mesh(testPadGeo, padMat);
    testPad.position.set(0, 0.02, -1.16);
    this.add(testPad);

    // Low-profile floor containment emitter collar (kept low so the lower HMI console card stays 100% unobstructed)
    const plinthBaseGeo = new THREE.CylinderGeometry(0.56, 0.66, 0.06, 24);
    const plinthBase = new THREE.Mesh(plinthBaseGeo, darkChassisMat);
    plinthBase.position.set(0, 0.06, -1.16);
    this.add(plinthBase);

    const emitterRingGeo = new THREE.TorusGeometry(0.52, 0.016, 10, 36);
    const emitterRing = new THREE.Mesh(emitterRingGeo, this.beaconStripMat);
    emitterRing.rotation.x = Math.PI / 2;
    emitterRing.position.set(0, 0.095, -1.16);
    this.add(emitterRing);

    const emitterInnerGeo = new THREE.CylinderGeometry(0.36, 0.44, 0.04, 24);
    const emitterInner = new THREE.Mesh(emitterInnerGeo, steelBeamMat);
    emitterInner.position.set(0, 0.1, -1.16);
    this.add(emitterInner);

    // Cable conduit channels across the floor from central deck to side walls
    const conduitGeo = new THREE.BoxGeometry(3.0, 0.025, 0.16);
    for (const sign of [-1, 1]) {
      const conduit = new THREE.Mesh(conduitGeo, darkChassisMat);
      conduit.position.set(sign * 2.45, 0.022, -1.16);
      this.add(conduit);
    }

    this.disposables.push(
      floorGeo,
      testPadGeo,
      plinthBaseGeo,
      emitterRingGeo,
      emitterInnerGeo,
      conduitGeo
    );

    // =====================================================================
    // 2. Enclosed Walls (Left, Right, Front Behind Viewer, Rear Observation Bulkhead)
    // =====================================================================
    const sideWallGeo = new THREE.PlaneGeometry(roomD, roomH);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-roomW / 2, roomH / 2, centerZ);
    this.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(roomW / 2, roomH / 2, centerZ);
    this.add(rightWall);

    const frontWallGeo = new THREE.PlaneGeometry(roomW, roomH);
    const frontWall = new THREE.Mesh(frontWallGeo, wallMat);
    frontWall.rotation.y = Math.PI;
    frontWall.position.set(0, roomH / 2, frontZ);
    this.add(frontWall);

    // Rear bulkhead split around a wide observation window bay looking into Reactor Hall
    const backLowerGeo = new THREE.BoxGeometry(roomW, 1.28, 0.18);
    const backLower = new THREE.Mesh(backLowerGeo, wallMat);
    backLower.position.set(0, 0.64, backZ);
    this.add(backLower);

    const backUpperGeo = new THREE.BoxGeometry(roomW, 1.05, 0.18);
    const backUpper = new THREE.Mesh(backUpperGeo, wallMat);
    backUpper.position.set(0, roomH - 0.525, backZ);
    this.add(backUpper);

    const backPillarGeo = new THREE.BoxGeometry(1.75, 1.68, 0.2);
    for (const sign of [-1, 1]) {
      const pillar = new THREE.Mesh(backPillarGeo, wallMat);
      pillar.position.set(sign * 3.22, 2.11, backZ);
      this.add(pillar);
    }

    // Observation window frame, mullions & armored glass
    const windowGlassGeo = new THREE.PlaneGeometry(4.7, 1.68);
    const windowGlass = new THREE.Mesh(windowGlassGeo, glassMat);
    windowGlass.position.set(0, 2.11, backZ + 0.04);
    this.add(windowGlass);

    const sillGeo = new THREE.BoxGeometry(4.78, 0.08, 0.28);
    const sillBot = new THREE.Mesh(sillGeo, steelBeamMat);
    sillBot.position.set(0, 1.28, backZ + 0.02);
    this.add(sillBot);
    const sillTop = new THREE.Mesh(sillGeo, steelBeamMat);
    sillTop.position.set(0, 2.95, backZ + 0.02);
    this.add(sillTop);

    const mullionGeo = new THREE.BoxGeometry(0.06, 1.68, 0.12);
    for (const mx of [-1.55, 0, 1.55]) {
      const mullion = new THREE.Mesh(mullionGeo, darkChassisMat);
      mullion.position.set(mx, 2.11, backZ + 0.03);
      this.add(mullion);
    }

    // Recessed Reactor Containment Gallery visible through the rear observation bay
    const galleryBackGeo = new THREE.PlaneGeometry(5.6, 2.6);
    const galleryBack = new THREE.Mesh(galleryBackGeo, this.galleryGlowMat);
    galleryBack.position.set(0, 2.1, backZ - 1.35);
    this.add(galleryBack);

    // Distant silhouetted containment cooling pipes & gantry inside the rear gallery
    const distantPipeGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.6, 14);
    for (const px of [-1.85, -1.1, 1.1, 1.85]) {
      const pipe = new THREE.Mesh(
        distantPipeGeo,
        px < 0 ? pipeBlueMat : pipeYellowMat
      );
      pipe.position.set(px, 2.05, backZ - 0.82);
      this.add(pipe);
    }
    const distantVesselGeo = new THREE.CylinderGeometry(0.55, 0.58, 2.2, 20);
    const distantVessel = new THREE.Mesh(distantVesselGeo, darkChassisMat);
    distantVessel.position.set(0, 1.85, backZ - 1.02);
    this.add(distantVessel);

    const galleryBeamGeo = new THREE.BoxGeometry(5.2, 0.14, 0.14);
    const galleryBeam = new THREE.Mesh(galleryBeamGeo, pipeYellowMat);
    galleryBeam.position.set(0, 2.72, backZ - 0.58);
    this.add(galleryBeam);

    this.disposables.push(
      sideWallGeo,
      frontWallGeo,
      backLowerGeo,
      backUpperGeo,
      backPillarGeo,
      windowGlassGeo,
      sillGeo,
      mullionGeo,
      galleryBackGeo,
      distantPipeGeo,
      distantVesselGeo,
      galleryBeamGeo
    );

    // =====================================================================
    // 3. Structural Steel Ribs, Overhead Cleanroom LED Strips & Status Beacons
    // =====================================================================
    const colGeo = new THREE.BoxGeometry(0.18, roomH, 0.22);
    const beamGeo = new THREE.BoxGeometry(roomW, 0.18, 0.2);
    const ledGeo = new THREE.BoxGeometry(2.2, 0.04, 0.18);
    const beaconGeo = new THREE.BoxGeometry(0.05, 0.06, roomD - 0.8);
    const rearBeaconGeo = new THREE.BoxGeometry(roomW - 0.6, 0.06, 0.05);

    for (const zPos of [-4.6, -2.5, -0.4, 1.7]) {
      for (const sign of [-1, 1]) {
        const col = new THREE.Mesh(colGeo, steelBeamMat);
        col.position.set(sign * (roomW / 2 - 0.09), roomH / 2, zPos);
        this.add(col);
      }
      const ceilingBeam = new THREE.Mesh(beamGeo, steelBeamMat);
      ceilingBeam.position.set(0, roomH - 0.09, zPos);
      this.add(ceilingBeam);
    }

    // 6 cleanroom linear LED ceiling fixtures
    for (const lz of [-3.55, -1.45, 0.65]) {
      for (const lx of [-1.75, 1.75]) {
        const lightFixture = new THREE.Mesh(ledGeo, ledLightMat);
        lightFixture.position.set(lx, roomH - 0.04, lz);
        this.add(lightFixture);
      }
    }

    // Dynamic Plant Status LED Accent Strips along left, right, and rear bulkheads
    for (const sign of [-1, 1]) {
      const strip = new THREE.Mesh(beaconGeo, this.beaconStripMat);
      strip.position.set(sign * (roomW / 2 - 0.04), 3.32, centerZ);
      this.add(strip);
    }
    const rearStrip = new THREE.Mesh(rearBeaconGeo, this.beaconStripMat);
    rearStrip.position.set(0, 3.32, backZ + 0.11);
    this.add(rearStrip);

    // Overhead central cable tray running along ceiling
    const trayGeo = new THREE.BoxGeometry(0.45, 0.05, roomD - 0.6);
    const tray = new THREE.Mesh(trayGeo, darkChassisMat);
    tray.position.set(0, roomH - 0.24, centerZ);
    this.add(tray);

    this.disposables.push(colGeo, beamGeo, ledGeo, beaconGeo, rearBeaconGeo, trayGeo);

    // =====================================================================
    // 4. Left & Right Rear SCADA Telemetry Server Racks
    // =====================================================================
    const rackBodyGeo = new THREE.BoxGeometry(0.76, 2.25, 0.64);
    const rackFaceGeo = new THREE.PlaneGeometry(0.68, 2.08);
    for (const sign of [-1, 1]) {
      const rx = sign * 3.15;
      const rz = backZ + 0.56;
      const body = new THREE.Mesh(rackBodyGeo, darkChassisMat);
      body.position.set(rx, 1.125, rz);
      this.add(body);

      const face = new THREE.Mesh(rackFaceGeo, rackFaceMat);
      face.position.set(rx, 1.13, rz + 0.325);
      this.add(face);
    }

    // Wall-mounted Radiation Safety Placards flanking rear bulkhead
    const signGeo = new THREE.PlaneGeometry(0.95, 0.48);
    const leftSign = new THREE.Mesh(signGeo, hazardSignMat);
    leftSign.position.set(-3.15, 2.62, backZ + 0.11);
    this.add(leftSign);

    const rightSign = new THREE.Mesh(signGeo, hazardSignMat);
    rightSign.position.set(3.15, 2.62, backZ + 0.11);
    this.add(rightSign);

    this.disposables.push(rackBodyGeo, rackFaceGeo, signGeo);

    // =====================================================================
    // 5. Left Wall Cleanroom Lab Bench + Spectrometer + Shielded Sample Flasks
    // =====================================================================
    this.buildLeftLabBench(
      -3.52,
      -1.75,
      darkChassisMat,
      stainlessMat,
      steelBeamMat,
      scopeMat,
      glassMat,
      pipeYellowMat
    );

    // =====================================================================
    // 6. Right Wall Instrumentation Bench + Coolant Pipe Manifold & Valve Wheels
    // =====================================================================
    this.buildRightPipeManifoldAndBench(
      3.52,
      -1.75,
      darkChassisMat,
      stainlessMat,
      steelBeamMat,
      pipeBlueMat,
      pipeYellowMat,
      valveRedMat,
      scopeMat
    );
  }

  private buildLeftLabBench(
    x: number,
    z: number,
    darkMat: THREE.Material,
    stainlessMat: THREE.Material,
    steelMat: THREE.Material,
    scopeMat: THREE.Material,
    glassMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Benchtop + legs (grounded flush at y = 0)
    const topGeo = new THREE.BoxGeometry(0.86, 0.06, 2.6);
    const top = new THREE.Mesh(topGeo, stainlessMat);
    top.position.set(0, 0.88, 0);
    group.add(top);

    const shelfGeo = new THREE.BoxGeometry(0.76, 0.04, 2.45);
    const shelf = new THREE.Mesh(shelfGeo, steelMat);
    shelf.position.set(0, 0.28, 0);
    group.add(shelf);

    const legGeo = new THREE.BoxGeometry(0.06, 0.85, 0.06);
    for (const lx of [-0.36, 0.36]) {
      for (const lz of [-1.18, 1.18]) {
        const leg = new THREE.Mesh(legGeo, darkMat);
        leg.position.set(lx, 0.425, lz);
        group.add(leg);
      }
    }

    // Radiation Spectrometer / Oscilloscope console on bench
    const scopeBoxGeo = new THREE.BoxGeometry(0.36, 0.32, 0.54);
    const scopeBox = new THREE.Mesh(scopeBoxGeo, darkMat);
    scopeBox.position.set(-0.08, 1.07, -0.55);
    group.add(scopeBox);

    const screenGeo = new THREE.PlaneGeometry(0.46, 0.26);
    const screen = new THREE.Mesh(screenGeo, scopeMat);
    screen.rotation.y = Math.PI / 2;
    screen.position.set(0.105, 1.08, -0.55);
    group.add(screen);

    // Shielded Lead Containment Sample Cylinder + Glass Bell Jar
    const caskGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.28, 16);
    const cask = new THREE.Mesh(caskGeo, accentMat);
    cask.position.set(0.02, 1.05, 0.55);
    group.add(cask);

    const jarGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.48, 20);
    const jar = new THREE.Mesh(jarGeo, glassMat);
    jar.position.set(0.02, 1.15, 0.55);
    group.add(jar);

    // Upper wall-mounted storage cabinet
    const cabGeo = new THREE.BoxGeometry(0.42, 0.65, 2.2);
    const cab = new THREE.Mesh(cabGeo, steelMat);
    cab.position.set(-0.34, 2.15, 0);
    group.add(cab);

    this.add(group);
    this.disposables.push(topGeo, shelfGeo, legGeo, scopeBoxGeo, screenGeo, caskGeo, jarGeo, cabGeo);
  }

  private buildRightPipeManifoldAndBench(
    x: number,
    z: number,
    darkMat: THREE.Material,
    stainlessMat: THREE.Material,
    steelMat: THREE.Material,
    pipeBlueMat: THREE.Material,
    pipeYellowMat: THREE.Material,
    valveRedMat: THREE.Material,
    scopeMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Engineering bench
    const topGeo = new THREE.BoxGeometry(0.86, 0.06, 2.4);
    const top = new THREE.Mesh(topGeo, stainlessMat);
    top.position.set(0, 0.88, 0.2);
    group.add(top);

    const legGeo = new THREE.BoxGeometry(0.06, 0.85, 0.06);
    for (const lx of [-0.36, 0.36]) {
      for (const lz of [-0.92, 1.32]) {
        const leg = new THREE.Mesh(legGeo, darkMat);
        leg.position.set(lx, 0.425, lz);
        group.add(leg);
      }
    }

    // Diagnostic terminal monitor on right bench
    const monitorGeo = new THREE.BoxGeometry(0.1, 0.34, 0.52);
    const monitor = new THREE.Mesh(monitorGeo, darkMat);
    monitor.position.set(0.16, 1.15, 0.18);
    group.add(monitor);

    const monScreenGeo = new THREE.PlaneGeometry(0.46, 0.28);
    const monScreen = new THREE.Mesh(monScreenGeo, scopeMat);
    monScreen.rotation.y = -Math.PI / 2;
    monScreen.position.set(0.105, 1.15, 0.18);
    group.add(monScreen);

    // Floor-to-ceiling vertical industrial coolant manifold pipes + red isolation valve wheels
    const vPipeGeo = new THREE.CylinderGeometry(0.065, 0.065, 3.85, 14);
    const wheelGeo = new THREE.TorusGeometry(0.085, 0.015, 8, 18);
    const collarGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14);

    const pipeSpecs = [
      { pz: -1.45, mat: pipeBlueMat },
      { pz: -1.15, mat: pipeYellowMat },
      { pz: -0.85, mat: pipeBlueMat },
    ];
    for (const spec of pipeSpecs) {
      const pipe = new THREE.Mesh(vPipeGeo, spec.mat);
      pipe.position.set(0.38, 1.92, spec.pz);
      group.add(pipe);

      const collar = new THREE.Mesh(collarGeo, steelMat);
      collar.position.set(0.38, 1.48, spec.pz);
      group.add(collar);

      const wheel = new THREE.Mesh(wheelGeo, valveRedMat);
      wheel.rotation.y = Math.PI / 2;
      wheel.position.set(0.28, 1.48, spec.pz);
      group.add(wheel);
    }

    this.add(group);
    this.disposables.push(
      topGeo,
      legGeo,
      monitorGeo,
      monScreenGeo,
      vPipeGeo,
      wheelGeo,
      collarGeo
    );
  }

  setSnapshot(snapshot: ReactorSnapshot): void {
    this.latestStatus = snapshot.plantStatus;
  }

  updateFrame(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
    this.elapsedTime += safeDt;

    if (this.latestStatus === 'SCRAM' || this.latestStatus === 'CRITICAL') {
      this.targetStripColor.copy(this.colorCritical);
      this.targetGalleryColor.copy(this.galleryCritical);
      const pulse = 0.65 + (Math.sin(this.elapsedTime * 7.5) * 0.5 + 0.5) * 0.7;
      this.beaconStripMat.emissiveIntensity = pulse;
    } else if (this.latestStatus === 'WARNING') {
      this.targetStripColor.copy(this.colorWarning);
      this.targetGalleryColor.copy(this.galleryWarning);
      this.beaconStripMat.emissiveIntensity = 1.05;
    } else {
      this.targetStripColor.copy(this.colorNominal);
      this.targetGalleryColor.copy(this.galleryNominal);
      this.beaconStripMat.emissiveIntensity = 1.05;
    }

    const alpha = 1 - Math.exp(-5.5 * safeDt);
    this.currentStripColor.lerp(this.targetStripColor, alpha);
    this.beaconStripMat.emissive.copy(this.currentStripColor);

    this.currentGalleryColor.lerp(this.targetGalleryColor, alpha);
    this.galleryGlowMat.color.copy(this.currentGalleryColor);
  }

  dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }
}
