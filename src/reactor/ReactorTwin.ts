import * as THREE from 'three';

import type { ReactorSnapshot } from '../core/types';

interface ProceduralTextures {
  brushedBump: THREE.CanvasTexture;
  hazardStripe: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // 1. Brushed stainless steel bump/roughness micro-relief
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 256;
  metalCanvas.height = 256;
  const mctx = metalCanvas.getContext('2d');
  if (mctx) {
    mctx.fillStyle = '#808080';
    mctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      const band = 112 + Math.floor(Math.sin(y * 0.45) * 14 + ((y * 37) % 19));
      mctx.fillStyle = `rgb(${band},${band},${band})`;
      mctx.fillRect(0, y, 256, 1);
    }
    // Subtle machined weld seams
    mctx.fillStyle = '#5a5a5a';
    mctx.fillRect(0, 84, 256, 2);
    mctx.fillRect(0, 172, 256, 2);
  }
  const brushedBump = new THREE.CanvasTexture(metalCanvas);
  brushedBump.wrapS = THREE.RepeatWrapping;
  brushedBump.wrapT = THREE.RepeatWrapping;
  brushedBump.repeat.set(3, 2);
  brushedBump.anisotropy = maxAnisotropy;

  // 2. Industrial safety hazard stripe band for pedestal base
  const hazardCanvas = document.createElement('canvas');
  hazardCanvas.width = 256;
  hazardCanvas.height = 64;
  const hctx = hazardCanvas.getContext('2d');
  if (hctx) {
    hctx.fillStyle = '#1e293b';
    hctx.fillRect(0, 0, 256, 64);
    hctx.fillStyle = '#d97706';
    for (let x = -64; x < 320; x += 32) {
      hctx.beginPath();
      hctx.moveTo(x, 64);
      hctx.lineTo(x + 14, 64);
      hctx.lineTo(x + 34, 0);
      hctx.lineTo(x + 20, 0);
      hctx.closePath();
      hctx.fill();
    }
    hctx.fillStyle = '#0f172a';
    hctx.fillRect(0, 0, 256, 8);
    hctx.fillRect(0, 56, 256, 8);
  }
  const hazardStripe = new THREE.CanvasTexture(hazardCanvas);
  hazardStripe.colorSpace = THREE.SRGBColorSpace;
  hazardStripe.wrapS = THREE.RepeatWrapping;
  hazardStripe.wrapT = THREE.ClampToEdgeWrapping;
  hazardStripe.repeat.set(4, 1);
  hazardStripe.anisotropy = maxAnisotropy;

  // 3. Soft radial contact shadow disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d');
  if (sctx) {
    const grad = sctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.24)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
  }
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  return { brushedBump, hazardStripe, contactShadow };
}

/**
 * Procedural 3D Digital Twin of the LFR-4G Lead-Cooled Fast Reactor.
 * Built as a multi-part composite THREE.Group (bottom-centered at y = 0)
 * whose physical sub-assemblies respond smoothly to live HMI telemetry.
 */
export class ReactorTwin extends THREE.Group {
  private readonly disposables: Array<{ dispose(): void }> = [];

  // Animated materials & meshes
  private readonly vesselMaterial: THREE.MeshStandardMaterial;
  private readonly domeMaterial: THREE.MeshStandardMaterial;
  private readonly sightGlassMaterial: THREE.MeshStandardMaterial;
  private readonly fuelCoreMaterial: THREE.MeshStandardMaterial;
  private readonly statusHaloMaterial: THREE.MeshStandardMaterial;
  private readonly pumpAMaterial: THREE.MeshStandardMaterial;
  private readonly pumpBMaterial: THREE.MeshStandardMaterial;
  private readonly pumpABeaconMat: THREE.MeshStandardMaterial;
  private readonly pumpBBeaconMat: THREE.MeshStandardMaterial;
  private readonly leadPoolMaterial: THREE.MeshStandardMaterial;
  private readonly neutronMaterial: THREE.PointsMaterial;

  private readonly coreLight: THREE.PointLight;
  private readonly controlRodGroup: THREE.Group;
  private readonly leadPoolMesh: THREE.Mesh;
  private readonly leadSurfaceMesh: THREE.Mesh;
  private readonly pumpARotor: THREE.Group;
  private readonly pumpBRotor: THREE.Group;
  private readonly neutronPoints: THREE.Points;
  private readonly neutronBasePos: Float32Array;
  private readonly neutronAngles: Float32Array;

  // Damped visual state (pre-allocated to avoid GC in update loop)
  private currentVesselOpacity = 0.96;
  private currentRodY = 0.42;
  private currentLeadScaleY = 0.94;
  private currentCoreIntensity = 1.4;
  private elapsedTime = 0;

  private readonly targetCoreColor = new THREE.Color(0xff7a2f);
  private readonly currentCoreColor = new THREE.Color(0xff7a2f);
  private readonly targetHaloColor = new THREE.Color(0x22c55e);
  private readonly currentHaloColor = new THREE.Color(0x22c55e);
  private readonly colorNominal = new THREE.Color(0x22c55e);
  private readonly colorWarning = new THREE.Color(0xf59e0b);
  private readonly colorCritical = new THREE.Color(0xef4444);
  private readonly colorScramCore = new THREE.Color(0x6b21a8);
  private readonly colorCoolCore = new THREE.Color(0xff7a2f);
  private readonly colorHotCore = new THREE.Color(0xff3b1f);
  private readonly colorTripCore = new THREE.Color(0xff1e1e);

  private latestSnapshot: ReactorSnapshot | null = null;

  constructor(maxAnisotropy = 4) {
    super();
    this.name = 'LFR-4G Nuclear Reactor Digital Twin';

    const textures = createProceduralTextures(maxAnisotropy);
    this.disposables.push(
      textures.brushedBump,
      textures.hazardStripe,
      textures.contactShadow
    );

    // Shared PBR materials with clear roughness/metalness contrast
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x263142,
      roughness: 0.78,
      metalness: 0.28,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.hazardStripe,
      roughness: 0.65,
      metalness: 0.15,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.75,
      bumpMap: textures.brushedBump,
      bumpScale: 0.004,
    });
    const flangeSteelMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.28,
      metalness: 0.85,
      bumpMap: textures.brushedBump,
      bumpScale: 0.003,
    });
    const hotPipeMat = new THREE.MeshStandardMaterial({
      color: 0xc26a3d,
      roughness: 0.34,
      metalness: 0.78,
    });
    const coldPipeMat = new THREE.MeshStandardMaterial({
      color: 0x4b7fa8,
      roughness: 0.36,
      metalness: 0.74,
    });
    const ihxMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.35,
      metalness: 0.8,
      bumpMap: textures.brushedBump,
      bumpScale: 0.004,
    });
    const rodAbsorberMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.76,
      metalness: 0.35,
    });
    const rodShaftMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.88,
    });

    this.vesselMaterial = new THREE.MeshStandardMaterial({
      color: 0x8a99ad,
      roughness: 0.32,
      metalness: 0.82,
      bumpMap: textures.brushedBump,
      bumpScale: 0.004,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    this.domeMaterial = new THREE.MeshStandardMaterial({
      color: 0x7a8a9e,
      roughness: 0.3,
      metalness: 0.84,
      bumpMap: textures.brushedBump,
      bumpScale: 0.003,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    this.sightGlassMaterial = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.fuelCoreMaterial = new THREE.MeshStandardMaterial({
      color: 0x3b2720,
      emissive: new THREE.Color(0xff7a2f),
      emissiveIntensity: 1.5,
      roughness: 0.45,
      metalness: 0.55,
    });
    this.statusHaloMaterial = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x22c55e),
      emissiveIntensity: 1.6,
      roughness: 0.3,
      metalness: 0.2,
    });
    this.pumpAMaterial = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.72,
    });
    this.pumpBMaterial = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.72,
    });
    this.pumpABeaconMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x22c55e),
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    this.pumpBBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: new THREE.Color(0x22c55e),
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    this.leadPoolMaterial = new THREE.MeshStandardMaterial({
      color: 0x7b98b8,
      emissive: new THREE.Color(0x1d3557),
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.78,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });

    this.disposables.push(
      pedestalMat,
      hazardMat,
      darkSteelMat,
      flangeSteelMat,
      hotPipeMat,
      coldPipeMat,
      ihxMat,
      rodAbsorberMat,
      rodShaftMat,
      this.vesselMaterial,
      this.domeMaterial,
      this.sightGlassMaterial,
      this.fuelCoreMaterial,
      this.statusHaloMaterial,
      this.pumpAMaterial,
      this.pumpBMaterial,
      this.pumpABeaconMat,
      this.pumpBBeaconMat,
      this.leadPoolMaterial
    );

    // ------------------------------------------------------------------
    // 1. Grounded Contact Shadow + Biological Shield Containment Pedestal
    // ------------------------------------------------------------------
    const shadowGeo = new THREE.CircleGeometry(0.42, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.004;
    this.add(shadowDisc);
    this.disposables.push(shadowGeo, shadowMat);

    const basePlinthGeo = new THREE.CylinderGeometry(0.32, 0.35, 0.055, 8);
    const basePlinth = new THREE.Mesh(basePlinthGeo, pedestalMat);
    basePlinth.position.y = 0.032;
    this.add(basePlinth);

    const hazardRingGeo = new THREE.CylinderGeometry(0.305, 0.312, 0.024, 32, 1, true);
    const hazardRing = new THREE.Mesh(hazardRingGeo, hazardMat);
    hazardRing.position.y = 0.068;
    this.add(hazardRing);

    const supportSkirtGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.07, 24);
    const supportSkirt = new THREE.Mesh(supportSkirtGeo, darkSteelMat);
    supportSkirt.position.y = 0.095;
    this.add(supportSkirt);

    // Status Halo Ring around pedestal perimeter
    const haloGeo = new THREE.TorusGeometry(0.34, 0.008, 12, 48);
    const haloMesh = new THREE.Mesh(haloGeo, this.statusHaloMaterial);
    haloMesh.rotation.x = Math.PI / 2;
    haloMesh.position.y = 0.058;
    this.add(haloMesh);
    this.disposables.push(basePlinthGeo, hazardRingGeo, supportSkirtGeo, haloGeo);

    // ------------------------------------------------------------------
    // 2. Reactor Pressure Vessel (RPV) with Front Observation Cutaway Bay
    // ------------------------------------------------------------------
    const rpvProfile = [
      new THREE.Vector2(0.01, 0.11),
      new THREE.Vector2(0.11, 0.12),
      new THREE.Vector2(0.18, 0.16),
      new THREE.Vector2(0.21, 0.22),
      new THREE.Vector2(0.21, 0.61),
      new THREE.Vector2(0.235, 0.615),
      new THREE.Vector2(0.235, 0.648),
      new THREE.Vector2(0.205, 0.648),
    ];
    // 290-degree outer steel shell leaving a 70-degree front inspection window
    const rpvShellGeo = new THREE.LatheGeometry(
      rpvProfile,
      36,
      Math.PI * 0.195,
      Math.PI * 1.61
    );
    const rpvShell = new THREE.Mesh(rpvShellGeo, this.vesselMaterial);
    this.add(rpvShell);

    // Front armored sight-glass glazing over the 70-degree observation bay
    const sightGlassProfile = [
      new THREE.Vector2(0.208, 0.21),
      new THREE.Vector2(0.208, 0.612),
    ];
    const sightGlassGeo = new THREE.LatheGeometry(
      sightGlassProfile,
      14,
      -Math.PI * 0.195,
      Math.PI * 0.39
    );
    const sightGlass = new THREE.Mesh(sightGlassGeo, this.sightGlassMaterial);
    this.add(sightGlass);

    // Structural cutaway bezel rails framing the front inspection bay
    const railGeo = new THREE.BoxGeometry(0.014, 0.405, 0.02);
    for (const sign of [-1, 1]) {
      const angle = sign * Math.PI * 0.195;
      const rail = new THREE.Mesh(railGeo, flangeSteelMat);
      rail.position.set(Math.sin(angle) * 0.208, 0.41, Math.cos(angle) * 0.208);
      rail.rotation.y = angle;
      this.add(rail);
    }

    // Upper bolted flange collar + 16 bolts (InstancedMesh)
    const upperFlangeGeo = new THREE.CylinderGeometry(0.242, 0.242, 0.028, 32);
    const upperFlange = new THREE.Mesh(upperFlangeGeo, flangeSteelMat);
    upperFlange.position.y = 0.642;
    this.add(upperFlange);

    const boltGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.044, 6);
    const boltCount = 16;
    const bolts = new THREE.InstancedMesh(boltGeo, darkSteelMat, boltCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < boltCount; i++) {
      const a = (i / boltCount) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 0.224, 0.654, Math.sin(a) * 0.224);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      bolts.setMatrixAt(i, dummy.matrix);
    }
    bolts.instanceMatrix.needsUpdate = true;
    this.add(bolts);

    // Upper Closure Head Dome + 7 CRDM Drive Towers
    const domeGeo = new THREE.SphereGeometry(
      0.205,
      28,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5
    );
    const domeMesh = new THREE.Mesh(domeGeo, this.domeMaterial);
    domeMesh.scale.set(1, 0.58, 1);
    domeMesh.position.y = 0.652;
    this.add(domeMesh);

    const crdmGeo = new THREE.CylinderGeometry(0.013, 0.015, 0.16, 12);
    const crdmCapGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12);
    const rodOffsets: Array<[number, number]> = [[0, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      rodOffsets.push([Math.cos(a) * 0.068, Math.sin(a) * 0.068]);
    }
    for (const [rx, rz] of rodOffsets) {
      const housing = new THREE.Mesh(crdmGeo, flangeSteelMat);
      housing.position.set(rx, 0.785, rz);
      this.add(housing);
      const cap = new THREE.Mesh(crdmCapGeo, darkSteelMat);
      cap.position.set(rx, 0.87, rz);
      this.add(cap);
    }

    // Upper seismic tie ring linking CRDM towers
    const crdmRingGeo = new THREE.TorusGeometry(0.072, 0.006, 8, 24);
    const crdmRing = new THREE.Mesh(crdmRingGeo, darkSteelMat);
    crdmRing.rotation.x = Math.PI / 2;
    crdmRing.position.y = 0.835;
    this.add(crdmRing);

    this.disposables.push(
      rpvShellGeo,
      sightGlassGeo,
      railGeo,
      upperFlangeGeo,
      boltGeo,
      domeGeo,
      crdmGeo,
      crdmCapGeo,
      crdmRingGeo
    );

    // ------------------------------------------------------------------
    // 3. Internal Hexagonal MOX Fuel Core + Core Barrel + Core Light
    // ------------------------------------------------------------------
    const coreBarrelGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.25, 24, 1, true);
    const coreBarrelMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.45,
      metalness: 0.7,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    const coreBarrel = new THREE.Mesh(coreBarrelGeo, coreBarrelMat);
    coreBarrel.position.y = 0.30;
    this.add(coreBarrel);

    const lowerGridGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.018, 24);
    const lowerGrid = new THREE.Mesh(lowerGridGeo, darkSteelMat);
    lowerGrid.position.y = 0.175;
    this.add(lowerGrid);

    const fuelHexGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.20, 6);
    const fuelCoords: Array<[number, number]> = [[0, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      fuelCoords.push([Math.cos(a) * 0.046, Math.sin(a) * 0.046]);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      fuelCoords.push([Math.cos(a) * 0.092, Math.sin(a) * 0.092]);
    }
    const fuelLattice = new THREE.InstancedMesh(
      fuelHexGeo,
      this.fuelCoreMaterial,
      fuelCoords.length
    );
    fuelCoords.forEach(([fx, fz], idx) => {
      dummy.position.set(fx, 0.285, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fuelLattice.setMatrixAt(idx, dummy.matrix);
    });
    fuelLattice.instanceMatrix.needsUpdate = true;
    this.add(fuelLattice);

    this.coreLight = new THREE.PointLight(0xff7a2f, 2.0, 1.4, 2);
    this.coreLight.position.set(0, 0.32, 0.06);
    this.add(this.coreLight);

    this.disposables.push(coreBarrelGeo, coreBarrelMat, lowerGridGeo, fuelHexGeo);

    // ------------------------------------------------------------------
    // 4. 7 Animated Control Rods (vertical Y mapped to ROD_POS 0–100%)
    // ------------------------------------------------------------------
    this.controlRodGroup = new THREE.Group();
    this.controlRodGroup.name = 'ControlRodBank';
    const absorberGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.19, 8);
    const shaftGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.25, 8);
    const spiderPlateGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.01, 12);

    const spiderPlate = new THREE.Mesh(spiderPlateGeo, flangeSteelMat);
    spiderPlate.position.y = 0.21;
    this.controlRodGroup.add(spiderPlate);

    for (const [rx, rz] of rodOffsets) {
      const absorber = new THREE.Mesh(absorberGeo, rodAbsorberMat);
      absorber.position.set(rx, 0.0, rz);
      this.controlRodGroup.add(absorber);

      const shaft = new THREE.Mesh(shaftGeo, rodShaftMat);
      shaft.position.set(rx, 0.21, rz);
      this.controlRodGroup.add(shaft);
    }
    this.controlRodGroup.position.y = this.currentRodY;
    this.add(this.controlRodGroup);
    this.disposables.push(absorberGeo, shaftGeo, spiderPlateGeo);

    // ------------------------------------------------------------------
    // 5. Liquid Lead Coolant Pool (height mapped to LEAD_LEVEL 88–100%)
    // ------------------------------------------------------------------
    const leadPoolGeo = new THREE.CylinderGeometry(0.188, 0.182, 0.38, 28);
    leadPoolGeo.translate(0, 0.19, 0); // pivot at bottom of pool
    this.leadPoolMesh = new THREE.Mesh(leadPoolGeo, this.leadPoolMaterial);
    this.leadPoolMesh.position.y = 0.17;
    this.add(this.leadPoolMesh);

    const leadSurfaceGeo = new THREE.RingGeometry(0.08, 0.188, 28);
    const leadSurfaceMat = new THREE.MeshStandardMaterial({
      color: 0xa5c4e0,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.25,
      roughness: 0.15,
      metalness: 0.85,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    this.leadSurfaceMesh = new THREE.Mesh(leadSurfaceGeo, leadSurfaceMat);
    this.leadSurfaceMesh.rotation.x = -Math.PI / 2;
    this.leadSurfaceMesh.position.y = 0.17 + 0.38 * this.currentLeadScaleY;
    this.add(this.leadSurfaceMesh);
    this.disposables.push(leadPoolGeo, leadSurfaceGeo, leadSurfaceMat);

    // ------------------------------------------------------------------
    // 6. Primary Coolant Pumps A (-X) & B (+X) with Spinning Impellers
    // ------------------------------------------------------------------
    const pumpBuiltA = this.createPrimaryPump(
      -0.31,
      this.pumpAMaterial,
      this.pumpABeaconMat,
      darkSteelMat,
      flangeSteelMat,
      this.sightGlassMaterial
    );
    this.pumpARotor = pumpBuiltA.rotor;
    this.add(pumpBuiltA.group);

    const pumpBuiltB = this.createPrimaryPump(
      0.31,
      this.pumpBMaterial,
      this.pumpBBeaconMat,
      darkSteelMat,
      flangeSteelMat,
      this.sightGlassMaterial
    );
    this.pumpBRotor = pumpBuiltB.rotor;
    this.add(pumpBuiltB.group);

    // ------------------------------------------------------------------
    // 7. Twin Intermediate Heat Exchangers (IHX) & Primary Piping Loops
    // ------------------------------------------------------------------
    const ihxGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.34, 18);
    const ihxCapGeo = new THREE.SphereGeometry(0.056, 16, 10);
    const finGeo = new THREE.TorusGeometry(0.06, 0.005, 8, 20);
    this.disposables.push(ihxGeo, ihxCapGeo, finGeo);

    for (const sign of [-1, 1]) {
      const ix = sign * 0.255;
      const iz = -0.175;
      const ihxBody = new THREE.Mesh(ihxGeo, ihxMat);
      ihxBody.position.set(ix, 0.37, iz);
      this.add(ihxBody);

      const topCap = new THREE.Mesh(ihxCapGeo, flangeSteelMat);
      topCap.scale.set(1, 0.55, 1);
      topCap.position.set(ix, 0.54, iz);
      this.add(topCap);

      for (let f = 0; f < 4; f++) {
        const fin = new THREE.Mesh(finGeo, darkSteelMat);
        fin.rotation.x = Math.PI / 2;
        fin.position.set(ix, 0.26 + f * 0.075, iz);
        this.add(fin);
      }

      // Hot-leg pipe from RPV upper plenum to IHX
      const hotCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign * 0.19, 0.52, -0.05),
        new THREE.Vector3(sign * 0.27, 0.52, -0.09),
        new THREE.Vector3(ix, 0.49, iz),
      ]);
      const hotPipeGeo = new THREE.TubeGeometry(hotCurve, 16, 0.022, 10, false);
      this.add(new THREE.Mesh(hotPipeGeo, hotPipeMat));

      // Cold-leg pipe from IHX to Pump suction & back to RPV lower plenum
      const coldCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ix, 0.24, iz),
        new THREE.Vector3(sign * 0.31, 0.22, -0.09),
        new THREE.Vector3(sign * 0.31, 0.25, 0.0),
      ]);
      const coldPipeGeo = new THREE.TubeGeometry(coldCurve, 16, 0.02, 10, false);
      this.add(new THREE.Mesh(coldPipeGeo, coldPipeMat));

      const returnCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sign * 0.31, 0.26, 0.02),
        new THREE.Vector3(sign * 0.24, 0.23, 0.03),
        new THREE.Vector3(sign * 0.18, 0.22, 0.0),
      ]);
      const returnPipeGeo = new THREE.TubeGeometry(returnCurve, 12, 0.02, 10, false);
      this.add(new THREE.Mesh(returnPipeGeo, coldPipeMat));

      this.disposables.push(hotPipeGeo, coldPipeGeo, returnPipeGeo);
    }

    // ------------------------------------------------------------------
    // 8. Neutron Flux Particle Field inside Core Cavity
    // ------------------------------------------------------------------
    const particleCount = 84;
    const positions = new Float32Array(particleCount * 3);
    this.neutronBasePos = new Float32Array(particleCount * 3);
    this.neutronAngles = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const r = 0.025 + ((i * 37) % 100) / 100 * 0.10;
      const theta = (i / particleCount) * Math.PI * 2 * 5;
      const y = 0.20 + ((i * 53) % 100) / 100 * 0.19;
      this.neutronBasePos[i * 3] = r;
      this.neutronBasePos[i * 3 + 1] = y;
      this.neutronBasePos[i * 3 + 2] = 0.8 + ((i * 29) % 10) * 0.15; // speed factor
      this.neutronAngles[i] = theta;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }
    const neutronGeo = new THREE.BufferGeometry();
    neutronGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.neutronMaterial = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.015,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.neutronPoints = new THREE.Points(neutronGeo, this.neutronMaterial);
    this.add(this.neutronPoints);
    this.disposables.push(neutronGeo, this.neutronMaterial);
  }

  private createPrimaryPump(
    posX: number,
    rotorMat: THREE.MeshStandardMaterial,
    beaconMat: THREE.MeshStandardMaterial,
    darkSteelMat: THREE.MeshStandardMaterial,
    flangeMat: THREE.MeshStandardMaterial,
    glassMat: THREE.MeshStandardMaterial
  ): { group: THREE.Group; rotor: THREE.Group } {
    const group = new THREE.Group();
    group.position.set(posX, 0, 0.02);

    const standGeo = new THREE.CylinderGeometry(0.055, 0.068, 0.18, 16);
    const stand = new THREE.Mesh(standGeo, darkSteelMat);
    stand.position.y = 0.095;
    group.add(stand);

    // Transparent impeller chamber so operator sees rotor speed live
    const chamberGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.11, 20);
    const chamber = new THREE.Mesh(chamberGeo, glassMat);
    chamber.position.y = 0.24;
    group.add(chamber);

    const collarGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.02, 20);
    const collarBot = new THREE.Mesh(collarGeo, flangeMat);
    collarBot.position.y = 0.185;
    group.add(collarBot);
    const collarTop = new THREE.Mesh(collarGeo, flangeMat);
    collarTop.position.y = 0.295;
    group.add(collarTop);

    // Motor housing on top of pump
    const motorGeo = new THREE.CylinderGeometry(0.05, 0.055, 0.14, 16);
    const motor = new THREE.Mesh(motorGeo, darkSteelMat);
    motor.position.y = 0.375;
    group.add(motor);

    // Top pump status beacon LED
    const beaconGeo = new THREE.SphereGeometry(0.018, 14, 10);
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.y = 0.455;
    group.add(beacon);

    // Spinning 6-blade impeller rotor
    const rotor = new THREE.Group();
    rotor.position.y = 0.24;
    const hubGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.08, 12);
    rotor.add(new THREE.Mesh(hubGeo, flangeMat));

    const bladeGeo = new THREE.BoxGeometry(0.044, 0.052, 0.008);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, rotorMat);
      blade.position.set(Math.cos(a) * 0.026, 0, Math.sin(a) * 0.026);
      blade.rotation.y = -a + 0.35;
      rotor.add(blade);
    }
    group.add(rotor);

    this.disposables.push(standGeo, chamberGeo, collarGeo, motorGeo, beaconGeo, hubGeo, bladeGeo);
    return { group, rotor };
  }

  setSnapshot(snapshot: ReactorSnapshot): void {
    this.latestSnapshot = snapshot;
  }

  /**
   * Smooth frame-rate-independent visual synchronization (called every frame).
   */
  updateFrame(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
    this.elapsedTime += safeDt;

    const snap = this.latestSnapshot;
    if (!snap) return;

    const coreTemp = snap.readings.CORE_TEMP.value;
    const rodPos = snap.readings.ROD_POS.value;
    const pumpARpm = snap.readings.PUMP_A.value;
    const pumpBRpm = snap.readings.PUMP_B.value;
    const leadLevel = snap.readings.LEAD_LEVEL.value;
    const neutronFlux = snap.readings.NEUTRON_FLUX.value;

    // 1. X-Ray Cutaway vessel opacity damping
    const targetOpacity = snap.xrayEnabled ? 0.15 : 0.96;
    this.currentVesselOpacity = THREE.MathUtils.damp(
      this.currentVesselOpacity,
      targetOpacity,
      7.5,
      safeDt
    );
    this.vesselMaterial.opacity = this.currentVesselOpacity;
    this.domeMaterial.opacity = this.currentVesselOpacity;
    const isTranslucent = this.currentVesselOpacity < 0.85;
    this.vesselMaterial.depthWrite = !isTranslucent;
    this.domeMaterial.depthWrite = !isTranslucent;

    // 2. Fuel core thermal glow (CORE_TEMP -> color & emissive intensity)
    if (snap.scramActive) {
      this.targetCoreColor.copy(this.colorScramCore);
      this.currentCoreIntensity = THREE.MathUtils.damp(
        this.currentCoreIntensity,
        0.55 + Math.sin(this.elapsedTime * 2.2) * 0.1,
        5,
        safeDt
      );
    } else {
      const tNorm = THREE.MathUtils.clamp((coreTemp - 940) / (1220 - 940), 0, 1);
      if (tNorm < 0.65) {
        this.targetCoreColor.lerpColors(
          this.colorCoolCore,
          this.colorHotCore,
          tNorm / 0.65
        );
      } else {
        this.targetCoreColor.lerpColors(
          this.colorHotCore,
          this.colorTripCore,
          (tNorm - 0.65) / 0.35
        );
      }
      const pulse =
        tNorm > 0.72 ? Math.sin(this.elapsedTime * 7.0) * 0.45 : Math.sin(this.elapsedTime * 2.4) * 0.14;
      const targetInt = 1.85 + tNorm * 2.6 + pulse;
      this.currentCoreIntensity = THREE.MathUtils.damp(
        this.currentCoreIntensity,
        targetInt,
        5.5,
        safeDt
      );
    }
    this.currentCoreColor.lerp(this.targetCoreColor, 1 - Math.exp(-5 * safeDt));
    this.fuelCoreMaterial.emissive.copy(this.currentCoreColor);
    this.fuelCoreMaterial.emissiveIntensity = this.currentCoreIntensity;
    this.coreLight.color.copy(this.currentCoreColor);
    this.coreLight.intensity = this.currentCoreIntensity * 1.15;

    // 3. Control Rod Bank vertical position (0% = 0.285 seated in core; 100% = 0.495 withdrawn)
    const targetRodY = THREE.MathUtils.lerp(0.285, 0.495, THREE.MathUtils.clamp(rodPos / 100, 0, 1));
    this.currentRodY = THREE.MathUtils.damp(
      this.currentRodY,
      targetRodY,
      snap.scramActive ? 14 : 6,
      safeDt
    );
    this.controlRodGroup.position.y = this.currentRodY;

    // 4. Liquid Lead Pool Level (82–100% -> scale 0.65–1.05)
    const leadNorm = THREE.MathUtils.clamp((leadLevel - 82) / 18, 0.1, 1.05);
    const targetLeadScale = 0.62 + leadNorm * 0.42;
    this.currentLeadScaleY = THREE.MathUtils.damp(
      this.currentLeadScaleY,
      targetLeadScale,
      4.5,
      safeDt
    );
    this.leadPoolMesh.scale.y = this.currentLeadScaleY;
    this.leadSurfaceMesh.position.y =
      0.17 + 0.38 * this.currentLeadScaleY + Math.sin(this.elapsedTime * 2.6) * 0.0025;

    // 5. Primary Pumps A & B Impellers + Fault Beacons
    this.pumpARotor.rotation.y += (pumpARpm / 3200) * 9.5 * safeDt;
    this.pumpBRotor.rotation.y -= (pumpBRpm / 3200) * 9.5 * safeDt;

    const pumpAFault = pumpARpm < 2600 && !snap.scramActive;
    const pumpBFault = pumpBRpm < 2600 && !snap.scramActive;
    const blink = Math.sin(this.elapsedTime * 9.0) > 0;

    this.updatePumpVisuals(this.pumpAMaterial, this.pumpABeaconMat, pumpARpm, pumpAFault, blink);
    this.updatePumpVisuals(this.pumpBMaterial, this.pumpBBeaconMat, pumpBRpm, pumpBFault, blink);

    // 6. Status Halo Ring
    if (snap.plantStatus === 'SCRAM' || snap.plantStatus === 'CRITICAL') {
      this.targetHaloColor.copy(this.colorCritical);
      this.statusHaloMaterial.emissiveIntensity = blink ? 2.4 : 0.7;
    } else if (snap.plantStatus === 'WARNING') {
      this.targetHaloColor.copy(this.colorWarning);
      this.statusHaloMaterial.emissiveIntensity = 1.5;
    } else {
      this.targetHaloColor.copy(this.colorNominal);
      this.statusHaloMaterial.emissiveIntensity = 1.25;
    }
    this.currentHaloColor.lerp(this.targetHaloColor, 1 - Math.exp(-6 * safeDt));
    this.statusHaloMaterial.color.copy(this.currentHaloColor);
    this.statusHaloMaterial.emissive.copy(this.currentHaloColor);

    // 7. Neutron Flux Particle Cloud
    const fluxNorm = THREE.MathUtils.clamp(neutronFlux / 4.0, 0, 1.2);
    this.neutronMaterial.opacity = snap.scramActive
      ? 0.06
      : THREE.MathUtils.clamp(0.22 + fluxNorm * 0.72, 0.1, 0.95);
    if (fluxNorm > 0.88) {
      this.neutronMaterial.color.setHex(0xfdba74);
    } else {
      this.neutronMaterial.color.setHex(0x7dd3fc);
    }

    const posAttr = this.neutronPoints.geometry.attributes
      .position as THREE.BufferAttribute;
    const speedScale = snap.scramActive ? 0.15 : 0.8 + fluxNorm * 2.8;
    const count = this.neutronAngles.length;
    for (let i = 0; i < count; i++) {
      const r = this.neutronBasePos[i * 3];
      const baseY = this.neutronBasePos[i * 3 + 1];
      const sp = this.neutronBasePos[i * 3 + 2];
      this.neutronAngles[i] += safeDt * speedScale * sp;
      const a = this.neutronAngles[i];
      const yBob = Math.sin(this.elapsedTime * 2.5 + i) * 0.012;
      posAttr.setXYZ(i, Math.cos(a) * r, baseY + yBob, Math.sin(a) * r);
    }
    posAttr.needsUpdate = true;
  }

  private updatePumpVisuals(
    rotorMat: THREE.MeshStandardMaterial,
    beaconMat: THREE.MeshStandardMaterial,
    rpm: number,
    isFault: boolean,
    blink: boolean
  ): void {
    if (isFault) {
      rotorMat.color.setHex(rpm < 100 ? 0x64748b : 0xf97316);
      rotorMat.emissive.setHex(0xef4444);
      rotorMat.emissiveIntensity = blink ? 0.9 : 0.15;
      beaconMat.color.setHex(0xef4444);
      beaconMat.emissive.setHex(0xef4444);
      beaconMat.emissiveIntensity = blink ? 2.6 : 0.4;
    } else if (rpm < 2000) {
      rotorMat.color.setHex(0x94a3b8);
      rotorMat.emissive.setHex(0x334155);
      rotorMat.emissiveIntensity = 0.2;
      beaconMat.color.setHex(0xf59e0b);
      beaconMat.emissive.setHex(0xf59e0b);
      beaconMat.emissiveIntensity = 1.2;
    } else {
      rotorMat.color.setHex(0x38bdf8);
      rotorMat.emissive.setHex(0x0284c7);
      rotorMat.emissiveIntensity = 0.45;
      beaconMat.color.setHex(0x22c55e);
      beaconMat.emissive.setHex(0x22c55e);
      beaconMat.emissiveIntensity = 1.6;
    }
  }

  dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }
}
