import { Eye, EyeOff, Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { FootprintReport, HeatmapReport, SymbolPair } from '../lib/types.ts';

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
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.30)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createGoldBullionGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gold_bullion';

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe6b44c,
    metalness: 0.96,
    roughness: 0.22,
  });
  const satinGoldMat = new THREE.MeshStandardMaterial({
    color: 0xc99632,
    metalness: 0.92,
    roughness: 0.36,
  });
  const darkInsetMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c12,
    metalness: 0.75,
    roughness: 0.45,
  });

  // Main beveled ingot shape
  const shape = new THREE.Shape();
  shape.moveTo(-1.15, -0.5);
  shape.lineTo(1.15, -0.5);
  shape.lineTo(0.95, 0.5);
  shape.lineTo(-0.95, 0.5);
  shape.closePath();

  const barGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.62,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 4,
  });
  barGeo.center();
  const barMesh = new THREE.Mesh(barGeo, goldMat);
  barMesh.rotation.x = Math.PI / 2;
  barMesh.position.y = 0.39;
  barMesh.castShadow = true;
  barMesh.receiveShadow = true;
  group.add(barMesh);

  // Top recessed plate
  const plateGeo = new THREE.BoxGeometry(1.56, 0.04, 0.66);
  const plateMesh = new THREE.Mesh(plateGeo, satinGoldMat);
  plateMesh.position.y = 0.77;
  group.add(plateMesh);

  // Three crisp assay bars embossed on top
  const ridgeGeo = new THREE.BoxGeometry(0.18, 0.035, 0.42);
  for (let i = -1; i <= 1; i++) {
    const ridge = new THREE.Mesh(ridgeGeo, darkInsetMat);
    ridge.position.set(i * 0.42, 0.79, 0);
    group.add(ridge);
  }

  // Chamfered collar base
  const baseGeo = new THREE.BoxGeometry(2.42, 0.07, 1.18);
  const baseMesh = new THREE.Mesh(baseGeo, satinGoldMat);
  baseMesh.position.y = 0.035;
  group.add(baseMesh);

  return group;
}

function createBitcoinSculpture(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'btc_disc';

  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    metalness: 0.85,
    roughness: 0.28,
  });
  const orangeMetalMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    metalness: 0.9,
    roughness: 0.24,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    metalness: 0.94,
    roughness: 0.2,
  });

  // Outer lathe coin body
  const pts = [
    new THREE.Vector2(0, -0.14),
    new THREE.Vector2(0.84, -0.14),
    new THREE.Vector2(0.92, -0.09),
    new THREE.Vector2(0.94, 0),
    new THREE.Vector2(0.92, 0.09),
    new THREE.Vector2(0.84, 0.14),
    new THREE.Vector2(0, 0.14),
  ];
  const bodyGeo = new THREE.LatheGeometry(pts, 48);
  const bodyMesh = new THREE.Mesh(bodyGeo, obsidianMat);
  bodyMesh.rotation.x = Math.PI / 2;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Inner concentric bevel ring
  const ringGeo = new THREE.TorusGeometry(0.76, 0.032, 16, 64);
  const frontRing = new THREE.Mesh(ringGeo, orangeMetalMat);
  frontRing.position.z = 0.135;
  group.add(frontRing);
  const backRing = new THREE.Mesh(ringGeo, orangeMetalMat);
  backRing.position.z = -0.135;
  group.add(backRing);

  // Stylized geometric diamond emblem on both faces
  const emblemGeo = new THREE.OctahedronGeometry(0.32, 0);
  const frontEmblem = new THREE.Mesh(emblemGeo, rimMat);
  frontEmblem.scale.set(0.85, 1.18, 0.22);
  frontEmblem.position.z = 0.15;
  group.add(frontEmblem);

  const backEmblem = new THREE.Mesh(emblemGeo, rimMat);
  backEmblem.scale.set(0.85, 1.18, 0.22);
  backEmblem.position.z = -0.15;
  group.add(backEmblem);

  // Subtle milled edge accents
  const notchGeo = new THREE.BoxGeometry(0.05, 0.05, 0.26);
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const notch = new THREE.Mesh(notchGeo, rimMat);
    notch.position.set(Math.cos(angle) * 0.935, Math.sin(angle) * 0.935, 0);
    notch.rotation.z = angle;
    group.add(notch);
  }

  group.position.set(0, 1.02, 0);
  return group;
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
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
  className = '',
}: {
  mode: 'hero' | 'liquidity';
  symbol?: SymbolPair;
  heatmap?: HeatmapReport;
  footprint?: FootprintReport;
  spotPrice?: number;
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

  // Ref holding dynamic liquidity data group so data refreshes smoothly without rebuilding renderer
  const dataGroupRef = useRef<THREE.Group | null>(null);
  const spotMarkerRef = useRef<THREE.Group | null>(null);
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
    renderer.toneMappingExposure = mode === 'hero' ? 1.18 : 1.08;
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
    const bgColor = mode === 'hero' ? 0x090b0f : 0x0c1016;
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.Fog(bgColor, mode === 'hero' ? 10 : 14, mode === 'hero' ? 24 : 34);

    // Environment reflections on every device (PMREM + RoomEnvironment)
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
      camera.position.set(4.8, 2.9, 5.4);
    } else {
      camera.position.set(0.2, 6.2, 9.6);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = mode === 'liquidity';
    controls.minDistance = mode === 'hero' ? 3.2 : 4.2;
    controls.maxDistance = mode === 'hero' ? 10.5 : 18;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.target.set(0, mode === 'hero' ? 0.78 : 1.0, 0);
    controls.update();

    // Lighting rig: warm directional key + cool hemisphere + subtle rim
    const hemi = new THREE.HemisphereLight(0x9cb9e8, 0x1c1712, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe7bf, 2.35);
    keyLight.position.set(6, 9, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x5282c8, 0.95);
    rimLight.position.set(-7, 4, -6);
    scene.add(rimLight);

    // Contact shadow grounding
    const shadowTex = createContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(mode === 'hero' ? 7.4 : 13.5, mode === 'hero' ? 7.4 : 10.5),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.005;
    scene.add(shadowPlane);

    // Hero sculpture OR Liquidity terrain container
    const heroPivot = new THREE.Group();
    let orbitRingInner: THREE.Mesh | null = null;
    let orbitRingOuter: THREE.Mesh | null = null;
    let btcMeshGroup: THREE.Group | null = null;
    let goldMeshGroup: THREE.Group | null = null;

    if (mode === 'hero') {
      // Slate pedestal disc
      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(2.75, 2.92, 0.14, 64),
        new THREE.MeshStandardMaterial({
          color: 0x12161f,
          metalness: 0.42,
          roughness: 0.68,
        })
      );
      pedestal.position.y = -0.07;
      pedestal.receiveShadow = true;
      scene.add(pedestal);

      // Pedestal brass rim ring
      const brassRim = new THREE.Mesh(
        new THREE.TorusGeometry(2.78, 0.018, 12, 80),
        new THREE.MeshStandardMaterial({
          color: 0xd4a348,
          metalness: 0.92,
          roughness: 0.28,
        })
      );
      brassRim.rotation.x = Math.PI / 2;
      brassRim.position.y = 0.005;
      scene.add(brassRim);

      // Gold bullion seated on left-front of pedestal
      goldMeshGroup = createGoldBullionGroup();
      goldMeshGroup.position.set(-0.98, 0, 0.56);
      goldMeshGroup.rotation.y = 0.34;
      heroPivot.add(goldMeshGroup);

      // Bitcoin anodized sculpture standing right-back
      btcMeshGroup = createBitcoinSculpture();
      btcMeshGroup.position.set(0.95, 1.06, -0.35);
      btcMeshGroup.rotation.y = -0.38;
      heroPivot.add(btcMeshGroup);

      // Orbiting fine telemetry rings
      orbitRingInner = new THREE.Mesh(
        new THREE.TorusGeometry(2.15, 0.012, 12, 96),
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          metalness: 0.95,
          roughness: 0.22,
          transparent: true,
          opacity: 0.65,
        })
      );
      orbitRingInner.rotation.x = Math.PI / 2.35;
      orbitRingInner.rotation.y = 0.28;
      orbitRingInner.position.y = 0.98;
      heroPivot.add(orbitRingInner);

      orbitRingOuter = new THREE.Mesh(
        new THREE.TorusGeometry(2.58, 0.009, 12, 96),
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          metalness: 0.85,
          roughness: 0.3,
          transparent: true,
          opacity: 0.45,
        })
      );
      orbitRingOuter.rotation.x = Math.PI / 2.05;
      orbitRingOuter.rotation.z = -0.25;
      orbitRingOuter.position.y = 0.86;
      heroPivot.add(orbitRingOuter);

      scene.add(heroPivot);
    } else {
      // Floor slab & non-z-fighting grid for live 3D liquidity depth
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(12.4, 0.16, 7.6),
        new THREE.MeshStandardMaterial({
          color: 0x11161f,
          metalness: 0.35,
          roughness: 0.72,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        })
      );
      floor.position.y = -0.08;
      floor.receiveShadow = true;
      scene.add(floor);

      const grid = new THREE.GridHelper(12, 24, 0x263244, 0x18202c);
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

    // Reusable vector helpers outside loop
    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3(0, mode === 'hero' ? 0.78 : 1.0, 0);
    let transitionActive = false;

    const applyPreset = (p: CameraPreset) => {
      if (mode === 'hero') {
        if (p === 'top') desiredCamPos.set(0, 7.4, 0.8);
        else if (p === 'side') desiredCamPos.set(7.2, 1.5, 0);
        else desiredCamPos.set(4.8, 2.9, 5.4);
      } else {
        if (p === 'top') desiredCamPos.set(0, 12.2, 0.6);
        else if (p === 'side') desiredCamPos.set(11.6, 2.6, 0.4);
        else desiredCamPos.set(0.2, 6.2, 9.6);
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
    let syncTimer: number | null = null;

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

      if (mode === 'hero') {
        if (controlsStateRef.current.autoSpin) {
          heroPivot.rotation.y += dt * 0.22;
          needsRender = true;
        }
        if (btcMeshGroup) {
          btcMeshGroup.position.y = 1.06 + Math.sin(elapsed * 1.4) * 0.07;
          needsRender = true;
        }
        if (orbitRingInner) {
          orbitRingInner.rotation.z += dt * 0.36;
          needsRender = true;
        }
        if (orbitRingOuter) {
          orbitRingOuter.rotation.z -= dt * 0.2;
          needsRender = true;
        }
      } else if (controlsStateRef.current.autoSpin && !transitionActive) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.55;
        needsRender = true;
      } else {
        controls.autoRotate = false;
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
      if (syncTimer) window.clearTimeout(syncTimer);
      resizeObserver.disconnect();
      controls.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      pmrem.dispose();
      disposeScene(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
      dataGroupRef.current = null;
      spotMarkerRef.current = null;
      requestRenderRef.current = null;
    };
  }, [mode]);

  // Dynamically populate real liquidity & footprint 3D geometry whenever data updates
  useEffect(() => {
    if (mode !== 'liquidity') return;
    const dataGroup = dataGroupRef.current;
    const markerGroup = spotMarkerRef.current;
    if (!dataGroup || !markerGroup) return;

    // Clear previous meshes cleanly
    const clearGroup = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const child = grp.children.pop()!;
        if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => m?.dispose());
        }
      }
    };
    clearGroup(dataGroup);
    clearGroup(markerGroup);

    const rows = heatmap?.rows ?? [];
    if (rows.length === 0) return;

    const sorted = [...rows].sort((a, b) => a.midPrice - b.midPrice);
    const maxLiq = Math.max(
      ...sorted.map((r) => Math.max(r.bidLiquidity, r.askLiquidity)),
      1
    );
    const spanWidth = 10.2;
    const step = sorted.length > 1 ? spanWidth / (sorted.length - 1) : 1;
    const barWidth = Math.min(Math.max(step * 0.66, 0.18), 0.56);

    const bidMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      metalness: 0.45,
      roughness: 0.32,
      emissive: 0x064e3b,
      emissiveIntensity: 0.42,
    });
    const askMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      metalness: 0.45,
      roughness: 0.32,
      emissive: 0x881337,
      emissiveIntensity: 0.42,
    });
    const wallGoldMat = new THREE.MeshStandardMaterial({
      color: symbol === 'XAUUSD' ? 0xfbbf24 : 0xf97316,
      metalness: 0.88,
      roughness: 0.22,
      emissive: symbol === 'XAUUSD' ? 0x78350f : 0x7c2d12,
      emissiveIntensity: 0.35,
    });

    sorted.forEach((row, idx) => {
      const x = -spanWidth / 2 + idx * step;

      if (row.bidLiquidity > 0) {
        const h = Math.max(0.08, (row.bidLiquidity / maxLiq) * 3.6);
        const geo = new THREE.BoxGeometry(barWidth, h, 0.72);
        const isWall = row.zoneType === 'BID_WALL';
        const mesh = new THREE.Mesh(geo, isWall ? wallGoldMat.clone() : bidMat.clone());
        mesh.position.set(x, h / 2, -0.52);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        dataGroup.add(mesh);
      }

      if (row.askLiquidity > 0) {
        const h = Math.max(0.08, (row.askLiquidity / maxLiq) * 3.6);
        const geo = new THREE.BoxGeometry(barWidth, h, 0.72);
        const isWall = row.zoneType === 'ASK_WALL';
        const mesh = new THREE.Mesh(geo, isWall ? wallGoldMat.clone() : askMat.clone());
        mesh.position.set(x, h / 2, 0.52);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        dataGroup.add(mesh);
      }
    });

    // Optional real Footprint delta strip in front row
    const fpLevels = footprint?.levels ?? [];
    if (fpLevels.length > 0) {
      const sortedFp = [...fpLevels]
        .sort((a, b) => a.price - b.price)
        .slice(0, 16);
      const maxDelta = Math.max(...sortedFp.map((l) => Math.abs(l.delta)), 1);
      const fpStep = sortedFp.length > 1 ? spanWidth / (sortedFp.length - 1) : 1;
      const fpWidth = Math.min(Math.max(fpStep * 0.44, 0.14), 0.36);

      sortedFp.forEach((lvl, i) => {
        const x = -spanWidth / 2 + i * fpStep;
        const h = Math.max(0.06, (Math.abs(lvl.delta) / maxDelta) * 1.9);
        const mat = new THREE.MeshStandardMaterial({
          color: lvl.delta >= 0 ? 0x34d399 : 0xfb7185,
          metalness: 0.5,
          roughness: 0.3,
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(fpWidth, h, 0.38), mat);
        mesh.position.set(x, h / 2, 1.95);
        dataGroup.add(mesh);
      });
    }

    // Spot price meridian ring marker
    if (spotPrice && sorted.length >= 2) {
      const minP = sorted[0].midPrice;
      const maxP = sorted[sorted.length - 1].midPrice;
      const t = maxP > minP ? THREE.MathUtils.clamp((spotPrice - minP) / (maxP - minP), 0, 1) : 0.5;
      const spotX = -spanWidth / 2 + t * spanWidth;

      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 4.1, 4.9),
        new THREE.MeshBasicMaterial({
          color: symbol === 'XAUUSD' ? 0xfbbf24 : 0xf97316,
          transparent: true,
          opacity: 0.24,
        })
      );
      beam.position.set(spotX, 2.05, 0.2);
      markerGroup.add(beam);

      const cap = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.04, 12, 32),
        new THREE.MeshStandardMaterial({
          color: symbol === 'XAUUSD' ? 0xfbbf24 : 0xf97316,
          metalness: 0.9,
          roughness: 0.18,
          emissive: symbol === 'XAUUSD' ? 0x92400e : 0x9a3412,
          emissiveIntensity: 0.55,
        })
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.set(spotX, 4.1, 0.2);
      markerGroup.add(cap);
    }

    bidMat.dispose();
    askMat.dispose();
    wallGoldMat.dispose();
    requestRenderRef.current?.();
  }, [mode, heatmap, footprint, spotPrice, symbol]);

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

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#0B0E14] ${className}`}
    >
      {/* Isolated empty WebGL mount container */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-left minimal label (no backdrop-blur over WebGL, no pulsating dots) */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-0.5 rounded-lg border border-white/[0.08] bg-[#0B0E14]/92 px-3 py-1.5">
        <span className="text-[11px] font-semibold tracking-wide text-white">
          {mode === 'hero'
            ? 'XAUUSD · BTCUSD 3D'
            : `${symbol} 3D Liquidity & Flow`}
        </span>
        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
          {mode === 'hero'
            ? 'Drag to orbit'
            : spotPrice
            ? `Spot $${formatAxisPrice(spotPrice, symbol)} · Green Bid · Red Ask`
            : 'Live order-book depth'}
        </span>
      </div>

      {/* Collapsible bottom control dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0B0E14]/94 px-2 py-1.5">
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
              {autoSpin ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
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
          {controlsOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {!controlsOpen && <span>Controls</span>}
        </button>
      </div>
    </div>
  );
}
