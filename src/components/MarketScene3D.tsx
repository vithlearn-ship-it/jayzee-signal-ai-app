import { Eye, EyeOff, Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  DualTimeframeStatus,
  FootprintReport,
  HeatmapReport,
  SymbolPair,
} from '../lib/types.ts';

type CameraPreset = 'perspective' | 'top' | 'side';

function detectSoftwareGl(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(
      gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || ''
    );
    return /swiftshader|llvmpipe|software|mesa offscreen|angle.*swiftshader/i.test(
      renderer
    );
  } catch {
    return false;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      12,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createGlowAuraTexture(hexRgb = '251, 191, 36'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      8,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, `rgba(${hexRgb}, 0.28)`);
    grad.addColorStop(0.45, `rgba(${hexRgb}, 0.10)`);
    grad.addColorStop(1, `rgba(${hexRgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function getConfluenceVisuals(status?: DualTimeframeStatus): {
  color: number;
  emissive: number;
  label: string;
} {
  switch (status) {
    case 'STRONG_BUY':
      return { color: 0x10b981, emissive: 0x059669, label: '2/2 STRONG BUY' };
    case 'STRONG_SELL':
      return { color: 0xf43f5e, emissive: 0xe11d48, label: '2/2 STRONG SELL' };
    case 'PARTIAL_BULL':
      return { color: 0x34d399, emissive: 0x047857, label: 'PARTIAL BULL' };
    case 'PARTIAL_BEAR':
      return { color: 0xfb7185, emissive: 0x9f1239, label: 'PARTIAL BEAR' };
    case 'CONFLICT':
      return { color: 0xf59e0b, emissive: 0xb45309, label: 'CONFLICT · WAIT' };
    case 'NEUTRAL':
      return { color: 0x38bdf8, emissive: 0x0369a1, label: 'NEUTRAL RANGE' };
    default:
      return { color: 0xfbbf24, emissive: 0x92400e, label: 'LIVE DEPTH' };
  }
}

function createGoldBullionGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gold_bullion';

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf0bd52,
    metalness: 0.97,
    roughness: 0.2,
  });
  const satinGoldMat = new THREE.MeshStandardMaterial({
    color: 0xc99632,
    metalness: 0.92,
    roughness: 0.34,
  });
  const darkInsetMat = new THREE.MeshStandardMaterial({
    color: 0x36270e,
    metalness: 0.78,
    roughness: 0.42,
  });

  const shape = new THREE.Shape();
  shape.moveTo(-1.15, -0.5);
  shape.lineTo(1.15, -0.5);
  shape.lineTo(0.95, 0.5);
  shape.lineTo(-0.95, 0.5);
  shape.closePath();

  const barGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.085,
    bevelSize: 0.065,
    bevelSegments: 4,
  });
  barGeo.center();
  const barMesh = new THREE.Mesh(barGeo, goldMat);
  barMesh.rotation.x = Math.PI / 2;
  barMesh.position.y = 0.39;
  barMesh.castShadow = true;
  barMesh.receiveShadow = true;
  group.add(barMesh);

  // Stacked secondary thin ingot accent bar
  const miniBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.72), satinGoldMat);
  miniBar.position.y = 0.77;
  group.add(miniBar);

  // Three embossed assay bars
  const ridgeGeo = new THREE.BoxGeometry(0.18, 0.04, 0.46);
  for (let i = -1; i <= 1; i++) {
    const ridge = new THREE.Mesh(ridgeGeo, darkInsetMat);
    ridge.position.set(i * 0.44, 0.8, 0);
    group.add(ridge);
  }

  // Chamfered collar base
  const baseGeo = new THREE.BoxGeometry(2.44, 0.075, 1.2);
  const baseMesh = new THREE.Mesh(baseGeo, satinGoldMat);
  baseMesh.position.y = 0.038;
  group.add(baseMesh);

  return group;
}

function createBitcoinSculpture(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'btc_disc';

  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x151a24,
    metalness: 0.88,
    roughness: 0.24,
  });
  const orangeMetalMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    metalness: 0.92,
    roughness: 0.22,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.35,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    metalness: 0.95,
    roughness: 0.18,
  });

  const pts = [
    new THREE.Vector2(0, -0.15),
    new THREE.Vector2(0.84, -0.15),
    new THREE.Vector2(0.92, -0.095),
    new THREE.Vector2(0.95, 0),
    new THREE.Vector2(0.92, 0.095),
    new THREE.Vector2(0.84, 0.15),
    new THREE.Vector2(0, 0.15),
  ];
  const bodyGeo = new THREE.LatheGeometry(pts, 48);
  const bodyMesh = new THREE.Mesh(bodyGeo, obsidianMat);
  bodyMesh.rotation.x = Math.PI / 2;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const ringGeo = new THREE.TorusGeometry(0.76, 0.034, 16, 64);
  const frontRing = new THREE.Mesh(ringGeo, orangeMetalMat);
  frontRing.position.z = 0.145;
  group.add(frontRing);
  const backRing = new THREE.Mesh(ringGeo, orangeMetalMat);
  backRing.position.z = -0.145;
  group.add(backRing);

  const emblemGeo = new THREE.OctahedronGeometry(0.34, 0);
  const frontEmblem = new THREE.Mesh(emblemGeo, rimMat);
  frontEmblem.scale.set(0.86, 1.2, 0.22);
  frontEmblem.position.z = 0.16;
  group.add(frontEmblem);

  const backEmblem = new THREE.Mesh(emblemGeo, rimMat);
  backEmblem.scale.set(0.86, 1.2, 0.22);
  backEmblem.position.z = -0.16;
  group.add(backEmblem);

  // Subtle tilted energy halo hugging the coin
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.16, 0.014, 12, 72),
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.55,
    })
  );
  halo.rotation.x = Math.PI / 2.6;
  halo.rotation.y = 0.3;
  group.add(halo);

  // Milled edge notches
  const notchGeo = new THREE.BoxGeometry(0.052, 0.052, 0.27);
  for (let i = 0; i < 20; i++) {
    const angle = (i / 20) * Math.PI * 2;
    const notch = new THREE.Mesh(notchGeo, rimMat);
    notch.position.set(Math.cos(angle) * 0.945, Math.sin(angle) * 0.945, 0);
    notch.rotation.z = angle;
    group.add(notch);
  }

  group.position.set(0, 1.04, 0);
  return group;
}

function createOrbitingCandlesticks(): THREE.Group {
  const candles = new THREE.Group();
  candles.name = 'hero_candlesticks';

  const specs = [
    { h: 0.65, bull: true, y: 0.85 },
    { h: 0.42, bull: false, y: 1.02 },
    { h: 0.82, bull: true, y: 1.15 },
    { h: 0.54, bull: true, y: 1.38 },
    { h: 0.38, bull: false, y: 1.22 },
    { h: 0.92, bull: true, y: 1.46 },
    { h: 0.6, bull: false, y: 1.18 },
    { h: 0.48, bull: true, y: 1.06 },
    { h: 0.74, bull: false, y: 0.95 },
    { h: 0.62, bull: true, y: 1.24 },
    { h: 0.85, bull: true, y: 1.42 },
    { h: 0.52, bull: false, y: 1.12 },
  ];

  const wickGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 8);
  const bodyGeo = new THREE.BoxGeometry(0.11, 1, 0.11);

  specs.forEach((s, idx) => {
    const angle = (idx / specs.length) * Math.PI * 2;
    const radius = 2.48;
    const item = new THREE.Group();
    const color = s.bull ? 0x10b981 : 0xf43f5e;
    const emissive = s.bull ? 0x065f46 : 0x9f1239;

    const body = new THREE.Mesh(
      bodyGeo,
      new THREE.MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity: 0.58,
        metalness: 0.4,
        roughness: 0.25,
        transparent: true,
        opacity: 0.78,
      })
    );
    body.scale.y = s.h;
    item.add(body);

    const wick = new THREE.Mesh(
      wickGeo,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.65,
      })
    );
    wick.scale.y = s.h + 0.36;
    item.add(wick);

    item.position.set(
      Math.cos(angle) * radius,
      s.y,
      Math.sin(angle) * radius
    );
    item.userData = { baseY: s.y, phase: idx * 0.55 };
    candles.add(item);
  });

  return candles;
}

function createAmbientParticles(
  count: number,
  radiusMin: number,
  radiusMax: number,
  heightMax: number,
  mode: 'hero' | 'liquidity'
): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette =
    mode === 'hero'
      ? [new THREE.Color(0xfbbf24), new THREE.Color(0xf97316), new THREE.Color(0x94a3b8)]
      : [new THREE.Color(0x38bdf8), new THREE.Color(0xfbbf24), new THREE.Color(0x34d399)];

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = radiusMin + Math.random() * (radiusMax - radiusMin);
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = 0.25 + Math.random() * heightMax;
    positions[i * 3 + 2] = Math.sin(angle) * r * (mode === 'liquidity' ? 0.72 : 1);

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: mode === 'hero' ? 0.045 : 0.065,
    vertexColors: true,
    transparent: true,
    opacity: mode === 'hero' ? 0.68 : 0.45,
    depthWrite: false,
  });

  return new THREE.Points(geo, mat);
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Points
    ) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        mat.dispose();
      }
    }
  });
}

function formatAxisPrice(price: number, symbol: SymbolPair): string {
  return price.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 0,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 0,
  });
}

export function MarketScene3D({
  mode,
  symbol = 'XAUUSD',
  heatmap,
  footprint,
  spotPrice,
  confluenceStatus,
  className = '',
}: {
  mode: 'hero' | 'liquidity';
  symbol?: SymbolPair;
  heatmap?: HeatmapReport;
  footprint?: FootprintReport;
  spotPrice?: number;
  confluenceStatus?: DualTimeframeStatus;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState(false);
  const [autoSpin, setAutoSpin] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('perspective');
  const [controlsOpen, setControlsOpen] = useState(true);

  const controlsStateRef = useRef<{
    autoSpin: boolean;
    applyPreset?: (p: CameraPreset) => void;
    resetView?: () => void;
  }>({ autoSpin: true });

  useEffect(() => {
    controlsStateRef.current.autoSpin = autoSpin;
  }, [autoSpin]);

  const dataGroupRef = useRef<THREE.Group | null>(null);
  const spotMarkerRef = useRef<THREE.Group | null>(null);
  const beaconRingsRef = useRef<THREE.Mesh[]>([]);
  const requestRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = mode === 'hero' ? 1.24 : 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 260);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgColor = mode === 'hero' ? 0x080a0f : 0x0a0e14;
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.Fog(
      bgColor,
      mode === 'hero' ? 10 : 14,
      mode === 'hero' ? 24 : 36
    );

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(
      mode === 'hero' ? 38 : 42,
      width / height,
      0.1,
      80
    );
    if (mode === 'hero') {
      camera.position.set(5.2, 3.1, 5.8);
    } else {
      camera.position.set(0.4, 6.0, 9.8);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = mode === 'liquidity';
    controls.minDistance = mode === 'hero' ? 3.2 : 4.2;
    controls.maxDistance = mode === 'hero' ? 11.5 : 18.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.target.set(0, mode === 'hero' ? 0.92 : 1.1, 0);
    controls.update();

    // Rich studio 3-point + warm under-fill lighting rig
    const hemi = new THREE.HemisphereLight(0xa3c2f0, 0x1e1812, 0.78);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe7bf, 2.65);
    keyLight.position.set(6, 9, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rimLight.position.set(-7, 4.5, -6);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xf59e0b, mode === 'hero' ? 3.2 : 2.1, 14);
    warmFill.position.set(0, 1.4, 2.6);
    scene.add(warmFill);

    // Contact shadow + subtle radial aura glow
    const shadowTex = createContactShadowTexture();
    const auraTex = createGlowAuraTexture(
      mode === 'hero' ? '251, 191, 36' : '56, 189, 248'
    );

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(
        mode === 'hero' ? 8.2 : 14.2,
        mode === 'hero' ? 8.2 : 10.8
      ),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.004;
    scene.add(shadowPlane);

    const auraPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(
        mode === 'hero' ? 7.6 : 12.8,
        mode === 'hero' ? 7.6 : 8.4
      ),
      new THREE.MeshBasicMaterial({
        map: auraTex,
        transparent: true,
        depthWrite: false,
      })
    );
    auraPlane.rotation.x = -Math.PI / 2;
    auraPlane.position.y = 0.008;
    scene.add(auraPlane);

    // Floating micro-particle dust field
    const particleField = createAmbientParticles(
      isSoftwareGl ? 45 : mode === 'hero' ? 140 : 95,
      mode === 'hero' ? 2.4 : 4.5,
      mode === 'hero' ? 5.2 : 8.8,
      mode === 'hero' ? 3.2 : 4.4,
      mode
    );
    scene.add(particleField);

    const heroPivot = new THREE.Group();
    let orbitRingInner: THREE.Mesh | null = null;
    let orbitRingOuter: THREE.Mesh | null = null;
    let btcMeshGroup: THREE.Group | null = null;
    let goldMeshGroup: THREE.Group | null = null;
    let candleRingGroup: THREE.Group | null = null;

    if (mode === 'hero') {
      // Multi-tiered obsidian & brushed brass plinth
      const baseTier = new THREE.Mesh(
        new THREE.CylinderGeometry(3.25, 3.45, 0.14, 64),
        new THREE.MeshStandardMaterial({
          color: 0x0d1118,
          metalness: 0.45,
          roughness: 0.65,
        })
      );
      baseTier.position.y = -0.18;
      baseTier.receiveShadow = true;
      scene.add(baseTier);

      const upperTier = new THREE.Mesh(
        new THREE.CylinderGeometry(2.76, 2.95, 0.14, 64),
        new THREE.MeshStandardMaterial({
          color: 0x151a24,
          metalness: 0.55,
          roughness: 0.48,
        })
      );
      upperTier.position.y = -0.06;
      upperTier.receiveShadow = true;
      scene.add(upperTier);

      // Concentric engraved brass & amber telemetry rings
      const outerBrassRim = new THREE.Mesh(
        new THREE.TorusGeometry(3.28, 0.02, 12, 84),
        new THREE.MeshStandardMaterial({
          color: 0xb4842f,
          metalness: 0.92,
          roughness: 0.28,
        })
      );
      outerBrassRim.rotation.x = Math.PI / 2;
      outerBrassRim.position.y = -0.11;
      scene.add(outerBrassRim);

      const innerBrassRim = new THREE.Mesh(
        new THREE.TorusGeometry(2.78, 0.022, 12, 84),
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          metalness: 0.96,
          roughness: 0.18,
          emissive: 0x78350f,
          emissiveIntensity: 0.42,
        })
      );
      innerBrassRim.rotation.x = Math.PI / 2;
      innerBrassRim.position.y = 0.014;
      scene.add(innerBrassRim);

      const engravedRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.92, 0.008, 8, 64),
        new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.35,
        })
      );
      engravedRing.rotation.x = Math.PI / 2;
      engravedRing.position.y = 0.015;
      scene.add(engravedRing);

      // Four glowing corner accent pylons
      const pylonMat = new THREE.MeshStandardMaterial({
        color: 0x1e2533,
        metalness: 0.8,
        roughness: 0.3,
      });
      const pylonCapMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const px = Math.cos(a) * 3.04;
        const pz = Math.sin(a) * 3.04;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), pylonMat);
        pylon.position.set(px, 0.01, pz);
        scene.add(pylon);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.09), pylonCapMat);
        cap.position.set(px, 0.14, pz);
        scene.add(cap);
      }

      // Gold bullion seated on left-front
      goldMeshGroup = createGoldBullionGroup();
      goldMeshGroup.position.set(-0.96, 0.01, 0.56);
      goldMeshGroup.rotation.y = 0.36;
      heroPivot.add(goldMeshGroup);

      // Bitcoin anodized sculpture right-back
      btcMeshGroup = createBitcoinSculpture();
      btcMeshGroup.position.set(0.95, 1.08, -0.35);
      btcMeshGroup.rotation.y = -0.36;
      heroPivot.add(btcMeshGroup);

      // Orbiting 3D candlestick ring
      candleRingGroup = createOrbitingCandlesticks();
      heroPivot.add(candleRingGroup);

      // Orbiting telemetry rings
      orbitRingInner = new THREE.Mesh(
        new THREE.TorusGeometry(2.12, 0.014, 12, 96),
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          metalness: 0.96,
          roughness: 0.2,
          transparent: true,
          opacity: 0.72,
        })
      );
      orbitRingInner.rotation.x = Math.PI / 2.38;
      orbitRingInner.rotation.y = 0.28;
      orbitRingInner.position.y = 1.06;
      heroPivot.add(orbitRingInner);

      orbitRingOuter = new THREE.Mesh(
        new THREE.TorusGeometry(2.82, 0.01, 12, 96),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          metalness: 0.88,
          roughness: 0.28,
          transparent: true,
          opacity: 0.45,
        })
      );
      orbitRingOuter.rotation.x = Math.PI / 2.02;
      orbitRingOuter.rotation.z = -0.22;
      orbitRingOuter.position.y = 0.96;
      heroPivot.add(orbitRingOuter);

      scene.add(heroPivot);
    } else {
      // Chamfered obsidian floor slab + glowing perimeter frame for Liquidity & Confluence
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(12.6, 0.18, 7.8),
        new THREE.MeshStandardMaterial({
          color: 0x10151f,
          metalness: 0.42,
          roughness: 0.65,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        })
      );
      floor.position.y = -0.09;
      floor.receiveShadow = true;
      scene.add(floor);

      // Clean perimeter brass/cobalt frame border
      const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(12.62, 0.18, 7.82));
      const frameLines = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: 0x334155,
          transparent: true,
          opacity: 0.65,
        })
      );
      frameLines.position.y = -0.09;
      scene.add(frameLines);

      const grid = new THREE.GridHelper(12, 24, 0x2a3950, 0x182230);
      grid.position.y = 0.012;
      scene.add(grid);

      const dataGroup = new THREE.Group();
      dataGroup.name = 'liquidity_bars';
      scene.add(dataGroup);
      dataGroupRef.current = dataGroup;

      const markerGroup = new THREE.Group();
      markerGroup.name = 'spot_marker';
      scene.add(markerGroup);
      spotMarkerRef.current = markerGroup;
    }

    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3(0, mode === 'hero' ? 0.92 : 1.1, 0);
    let transitionActive = false;

    const applyPreset = (p: CameraPreset) => {
      if (mode === 'hero') {
        if (p === 'top') desiredCamPos.set(0, 7.8, 0.9);
        else if (p === 'side') desiredCamPos.set(7.6, 1.8, 0);
        else desiredCamPos.set(5.2, 3.1, 5.8);
      } else {
        if (p === 'top') desiredCamPos.set(0, 12.6, 0.6);
        else if (p === 'side') desiredCamPos.set(11.8, 2.8, 0.4);
        else desiredCamPos.set(0.4, 6.0, 9.8);
      }
      transitionActive = true;
      requestRender();
    };

    controlsStateRef.current.applyPreset = applyPreset;
    controlsStateRef.current.resetView = () => {
      setPreset('perspective');
      applyPreset('perspective');
    };

    const clock = new THREE.Clock();
    let rafId = 0;
    let disposed = false;
    let needsRender = true;
    const gl = renderer.getContext();
    let syncFence: WebGLSync | null = null;

    const renderFrame = () => {
      if (disposed) return;
      renderer.render(scene, camera);
      if (isSoftwareGl && 'fenceSync' in gl) {
        const gl2 = gl as WebGL2RenderingContext;
        if (syncFence) {
          gl2.deleteSync(syncFence);
          syncFence = null;
        }
        syncFence = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
      }
    };

    const requestRender = () => {
      needsRender = true;
    };
    requestRenderRef.current = requestRender;

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      transitionActive = false;
    });

    const tick = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      if (transitionActive) {
        camera.position.lerp(desiredCamPos, Math.min(1, dt * 6));
        controls.target.lerp(desiredTarget, Math.min(1, dt * 6));
        if (camera.position.distanceTo(desiredCamPos) < 0.05) {
          transitionActive = false;
        }
        needsRender = true;
      }

      // Gentle ambient drift for dust particles
      particleField.rotation.y += dt * (mode === 'hero' ? 0.045 : 0.025);

      if (mode === 'hero') {
        if (controlsStateRef.current.autoSpin) {
          heroPivot.rotation.y += dt * 0.2;
          needsRender = true;
        }
        if (btcMeshGroup) {
          btcMeshGroup.position.y = 1.08 + Math.sin(elapsed * 1.45) * 0.08;
          btcMeshGroup.rotation.y = -0.36 + Math.sin(elapsed * 0.7) * 0.14;
          needsRender = true;
        }
        if (candleRingGroup) {
          candleRingGroup.children.forEach((child) => {
            const { baseY, phase } = child.userData as {
              baseY: number;
              phase: number;
            };
            child.position.y = baseY + Math.sin(elapsed * 1.6 + phase) * 0.08;
          });
          needsRender = true;
        }
        if (orbitRingInner) {
          orbitRingInner.rotation.z += dt * 0.38;
          needsRender = true;
        }
        if (orbitRingOuter) {
          orbitRingOuter.rotation.z -= dt * 0.22;
          needsRender = true;
        }
      } else {
        // Animate Confluence Beacon Rings orbiting along the spot price beam
        if (beaconRingsRef.current.length > 0) {
          beaconRingsRef.current.forEach((ring, i) => {
            const phase = elapsed * 1.3 + i * Math.PI;
            ring.position.y = 1.9 + ((Math.sin(phase) + 1) * 0.5) * 2.15;
            const scale = 0.88 + Math.cos(phase) * 0.16;
            ring.scale.set(scale, scale, 1);
          });
          needsRender = true;
        }
        if (controlsStateRef.current.autoSpin && !transitionActive) {
          controls.autoRotate = true;
          controls.autoRotateSpeed = 0.52;
          needsRender = true;
        } else {
          controls.autoRotate = false;
        }
      }

      controls.update();

      if (needsRender) {
        if (isSoftwareGl && syncFence && 'clientWaitSync' in gl) {
          const gl2 = gl as WebGL2RenderingContext;
          const status = gl2.getSyncParameter(syncFence, gl2.SYNC_STATUS);
          if (status === gl2.UNSIGNALED) {
            return;
          }
          gl2.deleteSync(syncFence);
          syncFence = null;
        }
        renderFrame();
        needsRender = false;
      }
    };

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.round(entry.contentRect.width), 200);
        const h = Math.max(Math.round(entry.contentRect.height), 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      }
    });
    resizeObserver.observe(host);

    renderFrame();
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      shadowTex.dispose();
      auraTex.dispose();
      envTarget.dispose();
      pmrem.dispose();
      disposeScene(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      dataGroupRef.current = null;
      spotMarkerRef.current = null;
      beaconRingsRef.current = [];
      requestRenderRef.current = null;
    };
  }, [mode]);

  // Dynamically populate real liquidity, footprint & 3D Confluence Beacon rings
  useEffect(() => {
    if (mode !== 'liquidity') return;
    const dataGroup = dataGroupRef.current;
    const markerGroup = spotMarkerRef.current;
    if (!dataGroup || !markerGroup) return;

    const clearGroup = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children.pop()!;
        if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material)
            ? child.material
            : [child.material];
          mats.forEach((m) => m?.dispose());
        }
      }
    };
    clearGroup(dataGroup);
    clearGroup(markerGroup);
    beaconRingsRef.current = [];

    const rows = heatmap?.rows ?? [];
    if (rows.length === 0) return;

    const sorted = [...rows].sort((a, b) => a.midPrice - b.midPrice);
    const maxLiq = Math.max(
      ...sorted.map((r) => Math.max(r.bidLiquidity, r.askLiquidity)),
      1
    );
    const spanWidth = 10.4;
    const step = sorted.length > 1 ? spanWidth / (sorted.length - 1) : 1;
    const barWidth = Math.min(Math.max(step * 0.68, 0.18), 0.56);

    const bidMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      metalness: 0.48,
      roughness: 0.28,
      emissive: 0x064e3b,
      emissiveIntensity: 0.48,
    });
    const askMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      metalness: 0.48,
      roughness: 0.28,
      emissive: 0x881337,
      emissiveIntensity: 0.48,
    });
    const wallColor = symbol === 'XAUUSD' ? 0xfbbf24 : 0xf97316;
    const wallEmissive = symbol === 'XAUUSD' ? 0x78350f : 0x7c2d12;
    const wallMat = new THREE.MeshStandardMaterial({
      color: wallColor,
      metalness: 0.92,
      roughness: 0.18,
      emissive: wallEmissive,
      emissiveIntensity: 0.45,
    });

    sorted.forEach((row, idx) => {
      const x = -spanWidth / 2 + idx * step;

      if (row.bidLiquidity > 0) {
        const h = Math.max(0.08, (row.bidLiquidity / maxLiq) * 3.7);
        const geo = new THREE.BoxGeometry(barWidth, h, 0.72);
        const isWall = row.zoneType === 'BID_WALL';
        const mesh = new THREE.Mesh(
          geo,
          isWall ? wallMat.clone() : bidMat.clone()
        );
        mesh.position.set(x, h / 2, -0.52);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        dataGroup.add(mesh);

        if (isWall) {
          const cap = new THREE.Mesh(
            new THREE.BoxGeometry(barWidth + 0.06, 0.06, 0.78),
            new THREE.MeshBasicMaterial({ color: 0xfde68a })
          );
          cap.position.set(x, h + 0.03, -0.52);
          dataGroup.add(cap);
        }
      }

      if (row.askLiquidity > 0) {
        const h = Math.max(0.08, (row.askLiquidity / maxLiq) * 3.7);
        const geo = new THREE.BoxGeometry(barWidth, h, 0.72);
        const isWall = row.zoneType === 'ASK_WALL';
        const mesh = new THREE.Mesh(
          geo,
          isWall ? wallMat.clone() : askMat.clone()
        );
        mesh.position.set(x, h / 2, 0.52);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        dataGroup.add(mesh);

        if (isWall) {
          const cap = new THREE.Mesh(
            new THREE.BoxGeometry(barWidth + 0.06, 0.06, 0.78),
            new THREE.MeshBasicMaterial({ color: 0xfde68a })
          );
          cap.position.set(x, h + 0.03, 0.52);
          dataGroup.add(cap);
        }
      }
    });

    // Footprint delta strip in front row
    const fpLevels = footprint?.levels ?? [];
    if (fpLevels.length > 0) {
      const sortedFp = [...fpLevels]
        .sort((a, b) => a.price - b.price)
        .slice(0, 16);
      const maxDelta = Math.max(...sortedFp.map((l) => Math.abs(l.delta)), 1);
      const fpStep =
        sortedFp.length > 1 ? spanWidth / (sortedFp.length - 1) : 1;
      const fpWidth = Math.min(Math.max(fpStep * 0.44, 0.14), 0.36);

      sortedFp.forEach((lvl, i) => {
        const x = -spanWidth / 2 + i * fpStep;
        const h = Math.max(0.06, (Math.abs(lvl.delta) / maxDelta) * 1.95);
        const mat = new THREE.MeshStandardMaterial({
          color: lvl.delta >= 0 ? 0x34d399 : 0xfb7185,
          metalness: 0.55,
          roughness: 0.28,
          emissive: lvl.delta >= 0 ? 0x064e3b : 0x881337,
          emissiveIntensity: 0.38,
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(fpWidth, h, 0.38), mat);
        mesh.position.set(x, h / 2, 1.95);
        dataGroup.add(mesh);
      });
    }

    // Spot price meridian beam + Dual-Timeframe Confluence Beacon Rings
    if (spotPrice && sorted.length >= 2) {
      const minP = sorted[0].midPrice;
      const maxP = sorted[sorted.length - 1].midPrice;
      const t =
        maxP > minP
          ? THREE.MathUtils.clamp((spotPrice - minP) / (maxP - minP), 0, 1)
          : 0.5;
      const spotX = -spanWidth / 2 + t * spanWidth;
      const beacon = getConfluenceVisuals(confluenceStatus);

      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 4.35, 5.1),
        new THREE.MeshBasicMaterial({
          color: beacon.color,
          transparent: true,
          opacity: 0.2,
        })
      );
      beam.position.set(spotX, 2.18, 0.2);
      markerGroup.add(beam);

      // Crown marker torus above spot beam
      const crown = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.045, 14, 36),
        new THREE.MeshStandardMaterial({
          color: beacon.color,
          metalness: 0.9,
          roughness: 0.16,
          emissive: beacon.emissive,
          emissiveIntensity: 0.85,
        })
      );
      crown.rotation.x = Math.PI / 2;
      crown.position.set(spotX, 4.32, 0.2);
      markerGroup.add(crown);

      // 2 Animated Confluence Beacon Rings sweeping along the spot column
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.62 + i * 0.22, 0.022, 10, 48),
          new THREE.MeshBasicMaterial({
            color: beacon.color,
            transparent: true,
            opacity: i === 0 ? 0.72 : 0.42,
          })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(spotX, 2.0 + i * 1.1, 0.2);
        markerGroup.add(ring);
        beaconRingsRef.current.push(ring);
      }
    }

    bidMat.dispose();
    askMat.dispose();
    wallMat.dispose();
    requestRenderRef.current?.();
  }, [mode, heatmap, footprint, spotPrice, symbol, confluenceStatus]);

  const handlePreset = (p: CameraPreset) => {
    setPreset(p);
    controlsStateRef.current.applyPreset?.(p);
  };

  if (webglError) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-white/[0.08] bg-[#11151B] p-8 text-center ${className}`}
      >
        <p className="text-xs text-slate-400">
          3D WebGL view is unavailable on this device. All live 2D market modules remain active.
        </p>
      </div>
    );
  }

  const beaconInfo = getConfluenceVisuals(confluenceStatus);

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-white/[0.1] bg-[#080A0F] shadow-[0_24px_80px_-24px_rgba(0,0,0,0.85)] ${className}`}
    >
      {/* Isolated empty WebGL mount container */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-left minimal label (no backdrop-blur over WebGL, no pulsating dots) */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-0.5 rounded-lg border border-white/[0.1] bg-[#0A0D12]/94 px-3 py-1.5">
        <span className="text-[11px] font-semibold tracking-wide text-white">
          {mode === 'hero'
            ? 'XAUUSD · BTCUSD 3D Terminal'
            : `${symbol} 3D Liquidity & Confluence`}
        </span>
        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
          {mode === 'hero'
            ? 'Drag to orbit · Candlestick telemetry ring'
            : spotPrice
            ? `Spot $${formatAxisPrice(spotPrice, symbol)} · ${beaconInfo.label}`
            : 'Live order-book depth'}
        </span>
      </div>

      {/* Collapsible bottom control dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#0A0D12]/94 px-2 py-1.5">
        {controlsOpen && (
          <>
            {(['perspective', 'top', 'side'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => handlePreset(p)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  preset === p
                    ? 'bg-amber-400 text-neutral-950'
                    : 'text-slate-300 hover:bg-white/[0.08]'
                }`}
              >
                {p}
              </button>
            ))}
            <span className="mx-0.5 h-4 w-px bg-white/[0.12]" />
            <button
              type="button"
              onClick={() => setAutoSpin((v) => !v)}
              title={autoSpin ? 'Pause rotation' : 'Resume rotation'}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-white/[0.08] cursor-pointer"
            >
              {autoSpin ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => controlsStateRef.current.resetView?.()}
              title="Reset camera"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <span className="mx-0.5 h-4 w-px bg-white/[0.12]" />
          </>
        )}
        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          title={controlsOpen ? 'Hide controls' : 'Show controls'}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-white/[0.08] cursor-pointer"
        >
          {controlsOpen ? (
            <EyeOff className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          {!controlsOpen && <span>Controls</span>}
        </button>
      </div>
    </div>
  );
}
