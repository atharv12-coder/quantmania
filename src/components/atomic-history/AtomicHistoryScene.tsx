import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { AtomicHistorySceneKind } from "../../data/atomicHistoryChapters";

interface AtomicHistorySceneProps {
  kind: AtomicHistorySceneKind;
  isPlaying: boolean;
  triggerKey: number;
}

interface SceneConfig {
  isPlaying: boolean;
  triggerKey: number;
}

const COLORS = {
  blue: 0x38bdf8,
  pink: 0xec4899,
  violet: 0xa78bfa,
  gold: 0xfacc15,
  green: 0x34d399,
  white: 0xf8fafc,
};

function createSphere(
  color: number,
  radius: number,
  position: THREE.Vector3,
  options: { opacity?: number; emissive?: number } = {},
) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 20, 16),
    new THREE.MeshStandardMaterial({
      color,
      emissive: options.emissive ?? color,
      emissiveIntensity: 0.38,
      roughness: 0.28,
      transparent: options.opacity !== undefined,
      opacity: options.opacity ?? 1,
      depthWrite: options.opacity === undefined,
    }),
  );
  mesh.position.copy(position);
  return mesh;
}

function createRing(radius: number, color: number, opacity = 0.62) {
  const points = Array.from({ length: 112 }, (_, index) => {
    const angle = (index / 112) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
  });
  return new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
  );
}

function addElectronOrbits(root: THREE.Group, count = 3) {
  const orbitGroups: THREE.Group[] = [];
  for (let shell = 0; shell < count; shell += 1) {
    const orbit = new THREE.Group();
    orbit.rotation.set(0.55 + shell * 0.45, shell * 0.55, shell * 0.3);
    const radius = 1.15 + shell * 0.48;
    orbit.add(createRing(radius, shell % 2 === 0 ? COLORS.blue : COLORS.violet, 0.4));
    const electronCount = Math.min(2 + shell, 5);
    for (let index = 0; index < electronCount; index += 1) {
      const angle = (index / electronCount) * Math.PI * 2;
      orbit.add(
        createSphere(
          COLORS.blue,
          0.075,
          new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0),
          { emissive: COLORS.blue },
        ),
      );
    }
    root.add(orbit);
    orbitGroups.push(orbit);
  }
  return orbitGroups;
}

function addNucleus(root: THREE.Group, scale = 1) {
  const nucleons = new THREE.Group();
  const count = 12;
  for (let index = 0; index < count; index += 1) {
    const y = 1 - (index / (count - 1)) * 2;
    const circle = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const position = new THREE.Vector3(
      Math.cos(angle) * circle * 0.35 * scale,
      y * 0.35 * scale,
      Math.sin(angle) * circle * 0.35 * scale,
    );
    nucleons.add(
      createSphere(
        index % 2 === 0 ? COLORS.pink : COLORS.violet,
        0.16 * scale,
        position,
      ),
    );
  }
  root.add(nucleons);
  return nucleons;
}

interface HistoryModelParts {
  orbitGroups: THREE.Group[];
  hitFlashes: THREE.Mesh[];
}

function addWave(root: THREE.Group, color = COLORS.blue, radius = 1.25) {
  const points = Array.from({ length: 180 }, (_, index) => {
    const angle = (index / 179) * Math.PI * 2;
    const waveRadius = radius + Math.sin(angle * 10) * 0.09;
    return new THREE.Vector3(
      Math.cos(angle) * waveRadius,
      Math.sin(angle) * waveRadius,
      Math.sin(angle * 5) * 0.11,
    );
  });
  const wave = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 }),
  );
  root.add(wave);
}

function addHistoryModel(root: THREE.Group, kind: AtomicHistorySceneKind): HistoryModelParts {
  if (kind === "solid-sphere") {
    root.add(createSphere(COLORS.gold, 0.92, new THREE.Vector3(0, 0, 0)));
    return { orbitGroups: [], hitFlashes: [] };
  }

  if (kind === "plum-pudding") {
    root.add(createSphere(COLORS.gold, 0.9, new THREE.Vector3(0, 0, 0), { opacity: 0.35 }));
    for (let index = 0; index < 10; index += 1) {
      const angle = index * Math.PI * (3 - Math.sqrt(5));
      const y = 1 - (index / 9) * 2;
      const radius = Math.sqrt(1 - y * y) * 0.65;
      root.add(
        createSphere(
          COLORS.blue,
          0.09,
          new THREE.Vector3(Math.cos(angle) * radius, y * 0.65, Math.sin(angle) * radius),
        ),
      );
    }
    return { orbitGroups: [], hitFlashes: [] };
  }

  const nucleus = addNucleus(root);
  const orbits =
    kind === "gold-foil" ? [] : addElectronOrbits(root, kind === "matter-wave" ? 2 : 3);
  const hitFlashes: THREE.Mesh[] = [];

  switch (kind) {
    case "energy-quanta":
      for (let index = 0; index < 5; index += 1) {
        root.add(createSphere(COLORS.gold, 0.08, new THREE.Vector3(-1.5 + index * 0.24, 1.25, 0)));
      }
      break;
    case "photoelectric": {
      const metal = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 2.4, 2),
        new THREE.MeshStandardMaterial({ color: COLORS.violet, transparent: true, opacity: 0.55 }),
      );
      metal.position.x = -1.3;
      root.add(metal);
      root.add(createRing(0.72, COLORS.gold, 0.78));
      root.add(createSphere(COLORS.gold, 0.09, new THREE.Vector3(0.05, 0.3, 0)));
      break;
    }
    case "gold-foil": {
      const source = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.24, 0.9, 24),
        new THREE.MeshStandardMaterial({
          color: COLORS.violet,
          emissive: COLORS.violet,
          emissiveIntensity: 0.25,
          roughness: 0.3,
        }),
      );
      source.rotation.z = Math.PI / 2;
      source.position.x = -2.48;
      root.add(source);
      root.add(createSphere(COLORS.blue, 0.15, new THREE.Vector3(-1.95, 0, 0)));

      const foil = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 2.9, 1.8),
        new THREE.MeshStandardMaterial({
          color: COLORS.gold,
          emissive: COLORS.gold,
          emissiveIntensity: 0.12,
          transparent: true,
          opacity: 0.34,
          roughness: 0.35,
          side: THREE.DoubleSide,
        }),
      );
      root.add(foil);
      root.add(
        new THREE.Mesh(
          new THREE.TorusGeometry(2.18, 0.045, 10, 112),
          new THREE.MeshStandardMaterial({
            color: COLORS.green,
            emissive: COLORS.green,
            emissiveIntensity: 0.34,
            transparent: true,
            opacity: 0.68,
          }),
        ),
      );
      for (const [start, end] of [
        [new THREE.Vector3(-1.95, 0, 0), new THREE.Vector3(2.15, 0, 0)],
        [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.65, 1.38, 0)],
        [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.55, -1.52, 0)],
      ]) {
        root.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([start, end]),
            new THREE.LineBasicMaterial({
              color: COLORS.blue,
              transparent: true,
              opacity: 0.58,
            }),
          ),
        );
      }
      for (const angle of [-1.15, -0.72, 0.6, 1.08, 2.45]) {
        const position = new THREE.Vector3(
          Math.cos(angle) * 2.18,
          Math.sin(angle) * 2.18,
          0.08,
        );
        const glow = createSphere(COLORS.gold, 0.14, position, { opacity: 0.32 });
        const core = createSphere(COLORS.white, 0.055, position);
        root.add(glow, core);
        hitFlashes.push(glow, core);
      }
      break;
    }
    case "xray":
      for (let index = 0; index < 4; index += 1) {
        const ray = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-1.8, -0.75 + index * 0.5, 0),
            new THREE.Vector3(-0.2, -0.2 + index * 0.14, 0),
          ]),
          new THREE.LineBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.7 }),
        );
        root.add(ray);
      }
      break;
    case "sommerfeld": {
      const ellipse = createRing(1.65, COLORS.gold, 0.75);
      ellipse.scale.set(1, 0.58, 1);
      ellipse.rotation.set(0.8, 0.4, 0.35);
      root.add(ellipse);
      break;
    }
    case "matter-wave":
      addWave(root, COLORS.blue, 1.55);
      break;
    case "pauli":
    case "hund":
      for (let index = 0; index < 4; index += 1) {
        root.add(
          createSphere(
            index % 2 ? COLORS.blue : COLORS.pink,
            0.1,
            new THREE.Vector3(-1.2 + (index % 2) * 0.7, 1.35 + Math.floor(index / 2) * 0.3, 0),
          ),
        );
      }
      break;
    case "quantum-cloud": {
      const positions = new Float32Array(420 * 3);
      for (let index = 0; index < 420; index += 1) {
        const angle = Math.random() * Math.PI * 2;
        const height = Math.acos(2 * Math.random() - 1);
        const radius = 0.7 + Math.random() * 1.5;
        positions[index * 3] = radius * Math.sin(height) * Math.cos(angle);
        positions[index * 3 + 1] = radius * Math.cos(height);
        positions[index * 3 + 2] = radius * Math.sin(height) * Math.sin(angle);
      }
      const cloudGeometry = new THREE.BufferGeometry();
      cloudGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      root.add(
        new THREE.Points(
          cloudGeometry,
          new THREE.PointsMaterial({
            color: COLORS.blue,
            size: 0.045,
            transparent: true,
            opacity: 0.52,
            depthWrite: false,
          }),
        ),
      );
      break;
    }
    case "dirac":
      root.add(createSphere(COLORS.green, 0.18, new THREE.Vector3(1.75, 0.9, 0)));
      root.add(createSphere(COLORS.pink, 0.18, new THREE.Vector3(-1.75, -0.9, 0)));
      break;
    case "qed":
      addWave(root, COLORS.gold, 2.05);
      break;
    case "quarks":
      root.remove(nucleus);
      for (let baryon = 0; baryon < 2; baryon += 1) {
        const centerX = baryon === 0 ? -0.85 : 0.85;
        for (let index = 0; index < 3; index += 1) {
          const angle = (index / 3) * Math.PI * 2;
          root.add(
            createSphere(
              [COLORS.pink, COLORS.blue, COLORS.green][(index + baryon) % 3],
              0.25,
              new THREE.Vector3(centerX + Math.cos(angle) * 0.24, Math.sin(angle) * 0.24, 0),
            ),
          );
        }
        root.add(createRing(0.5, COLORS.violet, 0.6));
      }
      break;
    case "vortex":
      root.remove(nucleus);
      for (let index = 0; index < 3; index += 1) {
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(0.65 + index * 0.18, 0.065, 10, 80),
          new THREE.MeshStandardMaterial({
            color: [COLORS.blue, COLORS.violet, COLORS.green][index],
            emissive: [COLORS.blue, COLORS.violet, COLORS.green][index],
            emissiveIntensity: 0.5,
            transparent: true,
            opacity: 0.82,
          }),
        );
        torus.rotation.set(index * 0.7, index * 0.8, index * 0.45);
        root.add(torus);
      }
      break;
    case "saturnian": {
      const ring = createRing(1.8, COLORS.gold, 0.86);
      ring.rotation.x = 0.62;
      root.add(ring);
      break;
    }
    case "cube": {
      const cube = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.8, 1.8, 1.8)),
        new THREE.LineBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.85 }),
      );
      root.add(cube);
      for (const x of [-0.9, 0.9]) {
        for (const y of [-0.9, 0.9]) {
          for (const z of [-0.9, 0.9]) {
            root.add(createSphere(COLORS.blue, 0.1, new THREE.Vector3(x, y, z)));
          }
        }
      }
      break;
    }
    case "nuclear-electron":
      for (let index = 0; index < 4; index += 1) {
        const angle = (index / 4) * Math.PI * 2;
        root.add(
          createSphere(
            COLORS.blue,
            0.07,
            new THREE.Vector3(Math.cos(angle) * 0.28, Math.sin(angle) * 0.28, (index % 2) * 0.14),
          ),
        );
      }
      root.add(createSphere(COLORS.violet, 0.62, new THREE.Vector3(0, 0, 0), { opacity: 0.11 }));
      break;
    case "bks":
      root.add(createSphere(COLORS.gold, 0.13, new THREE.Vector3(-1.65, 0.25, 0)));
      root.add(createSphere(COLORS.white, 0.13, new THREE.Vector3(0, 0, 0)));
      root.add(createSphere(COLORS.blue, 0.13, new THREE.Vector3(1.6, -0.25, 0)));
      addWave(root, COLORS.violet, 1.55);
      break;
    case "bohr":
    case "nucleons":
      break;
  }
  return { orbitGroups: orbits, hitFlashes };
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((object) => {
    if (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Line ||
      object instanceof THREE.LineSegments ||
      object instanceof THREE.Points
    ) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material.dispose());
    }
  });
}

export function AtomicHistoryScene({
  kind,
  isPlaying,
  triggerKey,
}: AtomicHistorySceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const configRef = useRef<SceneConfig>({ isPlaying, triggerKey });
  const [sceneUnavailable, setSceneUnavailable] = useState(false);
  configRef.current = { isPlaying, triggerKey };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    setSceneUnavailable(false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
    camera.position.set(0, 0, 7.6);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch (error) {
      console.error("Could not initialize the atomic-history 3D preview.", error);
      setSceneUnavailable(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 1.45));
    const keyLight = new THREE.PointLight(0xffffff, 28, 30);
    keyLight.position.set(4, 5, 7);
    scene.add(keyLight);

    const root = new THREE.Group();
    scene.add(root);
    const { orbitGroups, hitFlashes } = addHistoryModel(root, kind);
    if (kind === "gold-foil") root.scale.setScalar(0.78);
    const effect = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 28, 20),
      new THREE.MeshBasicMaterial({
        color: COLORS.blue,
        transparent: true,
        opacity: 0,
        wireframe: true,
        depthWrite: false,
      }),
    );
    effect.visible = false;
    root.add(effect);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minDistance = 3.7;
    controls.maxDistance = 12;

    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    let frameId = 0;
    let previousFrame = performance.now();
    let lastTriggerKey = configRef.current.triggerKey;
    let effectStartedAt = 0;
    const animate = (now: number) => {
      const delta = Math.min((now - previousFrame) / 1000, 0.05);
      previousFrame = now;
      const config = configRef.current;
      if (config.isPlaying) {
        root.rotation.y += delta * 0.22;
        orbitGroups.forEach((orbit, index) => {
          orbit.rotation.z += delta * (index % 2 === 0 ? 0.42 : -0.34);
        });
        hitFlashes.forEach((flash, index) => {
          const pulse = 0.8 + (Math.sin(now * 0.005 + index * 1.7) + 1) * 0.12;
          flash.scale.setScalar(pulse);
        });
        if (config.triggerKey !== lastTriggerKey) {
          lastTriggerKey = config.triggerKey;
          effectStartedAt = now;
          effect.visible = true;
        }
        if (effect.visible) {
          const progress = Math.min((now - effectStartedAt) / 1050, 1);
          effect.scale.setScalar(0.7 + progress * 2.15);
          (effect.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.62;
          if (progress >= 1) effect.visible = false;
        }
      }
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [kind]);

  return (
    <div className="relative min-h-64 overflow-hidden rounded-2xl border border-outline bg-app/60 sm:min-h-80">
      <div
        ref={hostRef}
        className="absolute inset-0"
        role="img"
        aria-label="Interactive 3D atomic history model. Drag to rotate and use the mouse wheel or touch gesture to zoom."
      />
      {sceneUnavailable ? (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">
          The 3D view could not start in this browser. You can still read the lesson and formulas.
        </div>
      ) : null}
      {kind === "gold-foil" ? (
        <div className="pointer-events-none absolute right-3 top-3 rounded-lg bg-app/80 px-3 py-1.5 text-xs font-medium text-muted backdrop-blur">
          Alpha source → gold foil → ZnS screen
        </div>
      ) : null}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-app/80 px-3 py-1 text-xs text-muted backdrop-blur">
        Drag to rotate · scroll or pinch to zoom
      </div>
    </div>
  );
}
